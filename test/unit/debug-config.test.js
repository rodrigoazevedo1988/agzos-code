const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { parseJsonc } = require('../../src/main/debug/jsonc');
const lc = require('../../src/main/debug/launch-config');

test('jsonc: comentários, vírgulas finais e strings com // preservadas', () => {
  const text = `{
    // comentário
    "version": "0.2.0", /* bloco */
    "configurations": [
      { "name": "a // b", "url": "http://x/*y*/", },
    ],
  }`;
  const v = parseJsonc(text);
  assert.equal(v.configurations[0].name, 'a // b');
  assert.equal(v.configurations[0].url, 'http://x/*y*/');
  assert.equal(parseJsonc('  '), null);
  assert.throws(() => parseJsonc('{ "a": }'), /JSON inválido/);
});

test('launch-config: normaliza tipos node/pwa-node/python e aponta problemas', () => {
  const { configurations, error } = lc.parseLaunchFile(`{
    "configurations": [
      { "type": "pwa-node", "request": "launch", "name": "App", "program": "\${workspaceFolder}/app.js", "args": ["--x"], "env": { "A": 1, "B": null } },
      { "type": "node", "request": "attach", "name": "Anexar", "port": 9229 },
      { "type": "node", "request": "attach", "name": "Sem porta" },
      { "type": "chrome", "request": "launch", "name": "Chrome" },
      { "type": "python", "request": "launch", "name": "Py", "program": "main.py" },
      { "type": "node", "request": "launch", "name": "npm", "runtimeExecutable": "npm", "runtimeArgs": ["run-script", "dev"] }
    ]
  }`);
  assert.equal(error, null);
  const [app, attach, noPort, chrome, py, npm] = configurations;
  assert.equal(app.kind, 'node');
  assert.deepEqual(app.args, ['--x']);
  assert.deepEqual(app.env, { A: '1', B: null });
  assert.equal(app.problem, null);
  assert.equal(attach.request, 'attach');
  assert.equal(attach.port, 9229);
  assert.match(noPort.problem, /port/);
  assert.match(chrome.problem, /não é suportado/);
  assert.equal(py.kind, 'python');
  assert.equal(npm.problem, null);
  assert.match(lc.parseLaunchFile('[1]').error, /objeto/);
  assert.match(lc.parseLaunchFile('{ x').error, /JSON inválido/);
});

test('launch-config: variáveis e resolução de caminhos', () => {
  const ctx = { workspaceFolder: '/w', file: '/w/src/a.ts', env: { HOME: '/h' }, platform: 'linux' };
  assert.equal(lc.substitute('${workspaceFolder}/x', ctx), '/w/x');
  assert.equal(lc.substitute('${relativeFile}|${fileBasename}|${fileBasenameNoExtension}|${fileDirname}|${fileExtname}', ctx), 'src/a.ts|a.ts|a|/w/src|.ts');
  assert.equal(lc.substitute('${env:HOME}-${env:NADA}', ctx), '/h-');
  assert.equal(lc.substitute('${desconhecida}', ctx), '${desconhecida}');
  assert.throws(() => lc.substitute('${file}', { workspaceFolder: '/w' }), /nenhum arquivo está ativo/);

  const cfg = lc.normalizeConfig({ type: 'node', request: 'launch', program: 'src/index.js', cwd: '${workspaceFolder}/app' });
  const r = lc.resolveConfig(cfg, ctx);
  assert.equal(r.cwd, '/w/app');
  assert.equal(r.program, '/w/app/src/index.js');
  const r2 = lc.resolveConfig(lc.normalizeConfig({ type: 'node', program: '${file}' }), ctx);
  assert.equal(r2.cwd, '/w');
  assert.equal(r2.program, '/w/src/a.ts');
  assert.throws(() => lc.resolveConfig(lc.normalizeConfig({ type: 'chrome' }), ctx), /não é suportado/);
});

test('launch-config: configuração implícita pelo arquivo ativo', () => {
  assert.equal(lc.defaultConfigForFile('/w/a.mjs').kind, 'node');
  assert.equal(lc.defaultConfigForFile('/w/a.ts').kind, 'node');
  assert.match(lc.defaultConfigForFile('/w/a.ts').name, /TypeScript/);
  assert.equal(lc.defaultConfigForFile('/w/a.py').kind, 'python');
  assert.equal(lc.defaultConfigForFile('/w/a.txt'), null);
  assert.equal(lc.languageOf('x.cts'), 'typescript');
  assert.equal(lc.languageOf('x.jsx'), 'javascript');
});

test('launch-config: TypeScript escolhe tsx, ts-node ou o Node nativo', () => {
  assert.equal(lc.tsRuntimeFor({ hasTsx: true }), 'tsx');
  assert.equal(lc.tsRuntimeFor({ hasTsNode: true }), 'ts-node');
  assert.equal(lc.tsRuntimeFor({ nodeVersion: 'v22.18.0' }), 'native');
  assert.equal(lc.tsRuntimeFor({ nodeVersion: 'v24.1.0' }), 'native');
  assert.equal(lc.tsRuntimeFor({ nodeVersion: 'v23.6.0' }), 'native');
  assert.equal(lc.tsRuntimeFor({ nodeVersion: 'v22.6.0' }), 'native-flag');
  assert.equal(lc.tsRuntimeFor({ nodeVersion: 'v20.11.0' }), null);
});

test('launch-config: comando node com --inspect-brk, TS e npm com bootloader', () => {
  const base = lc.resolveConfig(lc.normalizeConfig({ type: 'node', program: '/w/a.js', args: ['1'], runtimeArgs: ['--trace-warnings'] }), { workspaceFolder: '/w' });
  const dbg = lc.buildNodeCommand(base, { nodePath: '/usr/bin/node' });
  assert.equal(dbg.command, '/usr/bin/node');
  assert.deepEqual(dbg.args, ['--inspect-brk=127.0.0.1:0', '--trace-warnings', '/w/a.js', '1']);
  assert.deepEqual(lc.buildNodeCommand(base, { debug: false }).args, ['--trace-warnings', '/w/a.js', '1']);

  const ts = lc.resolveConfig(lc.normalizeConfig({ type: 'node', program: '/w/a.ts' }), { workspaceFolder: '/w' });
  assert.deepEqual(lc.buildNodeCommand(ts, { tsRuntime: 'tsx' }).args, ['--inspect-brk=127.0.0.1:0', '--import', 'tsx', '/w/a.ts']);
  assert.deepEqual(lc.buildNodeCommand(ts, { tsRuntime: 'native' }).args, ['--inspect-brk=127.0.0.1:0', '/w/a.ts']);
  assert.throws(() => lc.buildNodeCommand(ts, { tsRuntime: null }), /tsx/);

  const npm = lc.resolveConfig(lc.normalizeConfig({ type: 'node', runtimeExecutable: 'npm', runtimeArgs: ['run-script', 'dev'] }), { workspaceFolder: '/w' });
  const built = lc.buildNodeCommand(npm, { bootloaderPath: '/u d/boot.js' });
  assert.equal(built.command, 'npm');
  assert.deepEqual(built.args, ['run-script', 'dev']);
  assert.match(built.env.NODE_OPTIONS, /--require "\/u d\/boot\.js"$/);
  assert.equal(built.usesBootloader, true);
  assert.equal(lc.buildNodeCommand(npm, { debug: false }).env.NODE_OPTIONS, undefined);
});

test('launch-config: comando Python (-u, module, args)', () => {
  const cfg = lc.resolveConfig(lc.normalizeConfig({ type: 'python', program: 'main.py', args: ['a'] }), { workspaceFolder: '/w' });
  assert.deepEqual(lc.buildPythonCommand(cfg, { pythonPath: '/usr/bin/python3' }), {
    command: '/usr/bin/python3', args: ['-u', '/w/main.py', 'a'], env: { PYTHONUNBUFFERED: '1' },
  });
  const mod = lc.resolveConfig(lc.normalizeConfig({ type: 'debugpy', module: 'http.server' }), { workspaceFolder: '/w' });
  assert.deepEqual(lc.buildPythonCommand(mod).args, ['-u', '-m', 'http.server']);
});

test('launch-config: candidatos .agzos antes de .vscode', () => {
  assert.deepEqual(lc.launchFileCandidates('/w', path.posix), ['/w/.agzos/launch.json', '/w/.vscode/launch.json']);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { register } = require('../../src/main/ipc/debug');

function fakeIpc() {
  const handlers = new Map();
  return { handle: (ch, fn) => handlers.set(ch, fn), call: async (ch, sender, ...a) => handlers.get(ch)({ sender }, ...a) };
}

function setup({ root, allowed = [] } = {}) {
  const ipc = fakeIpc();
  const created = [];
  const sent = [];
  const sender = { id: 1, send: (ch, p) => sent.push(p), isDestroyed: () => false, once() {} };
  const guard = {
    isAllowed: (p) => allowed.some((a) => p === a || p.startsWith(a + path.sep)),
    assertAllowed: (p) => p,
  };
  const detector = {
    nodeInfo: async () => ({ installed: true, path: '/usr/bin/node', version: 'v22.20.0' }),
    pythonInfo: async () => ({ installed: true, path: '/usr/bin/python3' }),
    findExecutable: (n) => `/bin/${n}`,
    projectTsTools: () => ({ tsx: false, tsNode: false }),
    detectAll: async () => ({}),
  };
  const createSession = (opts) => {
    const s = { opts, started: false, on() {}, start: async () => { s.started = true; }, stop: async () => {} };
    created.push(s);
    return s;
  };
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-dbgipc-'));
  register(ipc, { guardFor: () => guard, getWindowRoot: () => root, userDataDir, createSession, detector });
  return { ipc, sender, created, sent };
}

test('debug ipc: launch.json exige confiança (e de novo se mudar); arquivo ativo exige guard', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-dbgroot-')));
  fs.mkdirSync(path.join(root, '.vscode'));
  const launchFile = path.join(root, '.vscode', 'launch.json');
  fs.writeFileSync(launchFile, '{ "configurations": [ { "type": "node", "request": "launch", "name": "A", "program": "${workspaceFolder}/a.js", "args": ["x"] } ] }');
  fs.writeFileSync(path.join(root, 'a.js'), '');
  const { ipc, sender, created } = setup({ root, allowed: [root] });

  const cfgs = await ipc.call('debug:configs', sender);
  assert.equal(cfgs.source, 'vscode');
  assert.deepEqual(cfgs.configurations.map((c) => c.name), ['A']);

  const r1 = await ipc.call('debug:start', sender, { configIndex: 0 });
  assert.ok(r1.needsTrust);
  assert.equal(created.length, 0, 'nada executa sem confiança');
  await assert.rejects(ipc.call('debug:trust', sender, { file: '/etc/passwd', sha256: r1.needsTrust.sha256 }), /inválido/);
  await assert.rejects(ipc.call('debug:trust', sender, { file: launchFile, sha256: '0'.repeat(64) }), /mudou/);
  await ipc.call('debug:trust', sender, { file: launchFile, sha256: r1.needsTrust.sha256 });
  const r2 = await ipc.call('debug:start', sender, { configIndex: 0, breakpoints: { [path.join(root, 'a.js')]: [{ id: 'b', line: 1 }] } });
  assert.equal(r2.ok, true);
  assert.equal(created.length, 1);
  assert.deepEqual(created[0].opts.spawnSpec.args, ['--inspect-brk=127.0.0.1:0', path.join(root, 'a.js'), 'x']);
  assert.equal(created[0].opts.breakpoints.get(path.join(root, 'a.js')).length, 1);

  fs.writeFileSync(launchFile, fs.readFileSync(launchFile, 'utf8').replace('"x"', '"y"'));
  const r3 = await ipc.call('debug:start', sender, { configIndex: 0 });
  assert.ok(r3.needsTrust, 'conteúdo mudou → pede confiança de novo');

  // Arquivo ativo fora do guard não é executado
  await assert.rejects(ipc.call('debug:start', sender, { file: '/tmp/fora-da-pasta.js' }), /Abra \(e salve\)/);
  const r4 = await ipc.call('debug:start', sender, { file: path.join(root, 'a.js'), noDebug: true });
  assert.equal(r4.ok, true);
  assert.deepEqual(created.at(-1).opts.spawnSpec.args, [path.join(root, 'a.js')]);
  fs.rmSync(root, { recursive: true, force: true });
});

test('debug ipc: pasta remota recusada; comando inválido recusado; Python executa sem depuração', async () => {
  const remote = setup({ root: 'ssh://host/srv' });
  await assert.rejects(remote.ipc.call('debug:start', remote.sender, {}), /pastas locais/);

  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-dbgroot-')));
  fs.writeFileSync(path.join(root, 'm.py'), 'print(1)');
  const { ipc, sender, created, sent } = setup({ root, allowed: [root] });
  await assert.rejects(ipc.call('debug:command', sender, 'eval'), /inválido/);
  const r = await ipc.call('debug:start', sender, { file: path.join(root, 'm.py') });
  assert.equal(r.ok, true);
  assert.equal(created[0].opts.noDebug, true);
  assert.deepEqual(created[0].opts.spawnSpec.args, ['-u', path.join(root, 'm.py')]);
  assert.ok(sent.some((e) => e.type === 'output' && /debugpy/.test(e.text)));
  fs.rmSync(root, { recursive: true, force: true });
});

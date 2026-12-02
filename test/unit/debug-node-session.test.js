// Sessão de depuração contra um processo Node real (inspector/CDP via ws).
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const ts = require('typescript');

const { createNodeSession } = require('../../src/main/debug/node-session');
const lc = require('../../src/main/debug/launch-config');
const { createDebugStore } = require('../../src/main/debug/store');

const NODE = process.execPath;

function tmp() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-dbg-')));
}

/** Coleta eventos da sessão e espera por um tipo. */
function recorder(session) {
  const events = [];
  const waiters = [];
  for (const type of ['output', 'paused', 'resumed', 'terminated', 'breakpoints', 'state']) {
    session.on(type, (p) => {
      events.push({ type, ...p });
      for (const w of [...waiters]) {
        if (w.type === type && w.pred(p)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(p); }
      }
    });
  }
  return {
    events,
    output: () => events.filter((e) => e.type === 'output').map((e) => e.text).join(''),
    next(type, pred = () => true, ms = 15000) {
      return new Promise((resolve, reject) => {
        const w = { type, pred, resolve };
        waiters.push(w);
        setTimeout(() => reject(new Error(`timeout esperando ${type}\n${JSON.stringify(events.slice(-8))}`)), ms).unref();
      });
    },
  };
}

// Sessões abertas no teste: encerradas mesmo se uma asserção falhar.
const open = [];
afterEach(async () => { while (open.length) await open.pop().stop().catch(() => {}); });
const track = (s) => { open.push(s); return s; };

function launch(file, { breakpoints = {}, noDebug = false, tsRuntime = null, extra = {} } = {}) {
  const cfg = lc.resolveConfig(lc.normalizeConfig({ type: 'node', request: 'launch', program: file, ...extra }), { workspaceFolder: path.dirname(file) });
  const built = lc.buildNodeCommand(cfg, { debug: !noDebug, nodePath: NODE, tsRuntime, bootloaderPath: extra.bootloaderPath });
  return track(createNodeSession({
    id: 't', mode: 'launch', noDebug, tsRuntime: built.tsRuntime,
    spawnSpec: { command: built.command, args: built.args, env: built.env, cwd: cfg.cwd },
    breakpoints: new Map(Object.entries(breakpoints)),
  }));
}

const PROGRAM = `const lista = [1, 2, 3];
const pessoa = { nome: 'Ana', idade: 30 };
function soma(a, b) {
  const total = a + b;
  return total;
}
let acc = 0;
for (const n of lista) {
  acc = soma(acc, n);
}
console.log('resultado', acc, pessoa.nome);
`;

test('sessão Node: breakpoint, variáveis, passos, avaliação, completar e fim', async () => {
  const dir = tmp();
  const file = path.join(dir, 'app.js');
  fs.writeFileSync(file, PROGRAM);
  const s = launch(file, { breakpoints: { [file]: [{ id: 'b1', line: 4, enabled: true }] } });
  const r = recorder(s);
  const paused = r.next('paused');
  await s.start();
  const p = await paused;
  assert.equal(p.reason, 'breakpoint');
  assert.equal(p.frames[0].path, file);
  assert.equal(p.frames[0].line, 4);
  assert.equal(p.frames[0].name, 'soma');
  assert.equal(p.frames[1].line, 9);

  // Variáveis do escopo Local
  const local = p.frames[0].scopes.find((x) => x.type === 'local');
  const vars = await s.getProperties(local.objectId);
  const byName = Object.fromEntries(vars.map((v) => [v.name, v.value]));
  assert.equal(byName.a, '0');
  assert.equal(byName.b, '1');

  // Objeto expansível no frame de cima (escopo do módulo)
  const ev = await s.evaluate('pessoa', { frameId: 1 });
  assert.equal(ev.result.expandable, true);
  assert.match(ev.result.value, /nome: "Ana"/);
  const props = await s.getProperties(ev.result.objectId);
  assert.deepEqual(props.filter((v) => !v.name.startsWith('[[')).map((v) => `${v.name}=${v.value}`), ['nome="Ana"', 'idade=30']);
  assert.equal((await s.evaluate('a + b * 10', { frameId: 0 })).result.value, '10');
  assert.match((await s.evaluate('naoExiste', { frameId: 0 })).error, /naoExiste is not defined/);

  const comp = await s.completions('pessoa.no', { frameId: 1 });
  assert.ok(comp.some((c) => c.label === 'nome' && c.insert === 'me'), JSON.stringify(comp));
  const comp2 = await s.completions('tot', { frameId: 0 });
  assert.ok(comp2.some((c) => c.label === 'total'));

  // Step over → linha 5
  let next = r.next('paused');
  await s.stepOver();
  assert.equal((await next).frames[0].line, 5);
  // Step out → volta ao chamador (o laço, linhas 8–9), fora de soma()
  next = r.next('paused');
  await s.stepOut();
  const out = (await next).frames[0];
  assert.ok([8, 9].includes(out.line), `linha ${out.line}`);
  assert.notEqual(out.name, 'soma');

  // Remove o breakpoint e continua até o fim
  await s.setBreakpoints(file, []);
  const done = r.next('terminated');
  await s.continue();
  await done;
  assert.match(r.output(), /resultado 6 Ana/);
  assert.doesNotMatch(r.output(), /Debugger listening|Debugger attached|Waiting for the debugger/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sessão Node: condição, contagem de acertos e logpoint; desabilitado não pausa', async () => {
  const dir = tmp();
  const file = path.join(dir, 'app.js');
  fs.writeFileSync(file, PROGRAM);
  const s = launch(file, {
    breakpoints: {
      [file]: [
        { id: 'c', line: 4, condition: 'b === 3' },
        { id: 'l', line: 9, logMessage: 'n vale {n}' },
        { id: 'd', line: 11, enabled: false },
      ],
    },
  });
  const r = recorder(s);
  const paused = r.next('paused');
  await s.start();
  const p = await paused;
  assert.equal(p.frames[0].line, 4);
  const b = (await s.evaluate('b', { frameId: 0 })).result.value;
  assert.equal(b, '3');
  const done = r.next('terminated');
  await s.continue();
  await done;
  const out = r.output();
  assert.match(out, /n vale 1\nn vale 2\nn vale 3\n/);
  assert.match(out, /resultado 6 Ana/);

  // Contagem: pausa no 2º acerto
  const s2 = launch(file, { breakpoints: { [file]: [{ id: 'h', line: 4, hitCondition: '== 2' }] } });
  const r2 = recorder(s2);
  const p2 = r2.next('paused');
  await s2.start();
  await p2;
  assert.equal((await s2.evaluate('b', { frameId: 0 })).result.value, '2');
  await s2.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sessão Node: TypeScript compilado com source map (breakpoint no .ts)', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'src'));
  fs.mkdirSync(path.join(dir, 'out'));
  const tsFile = path.join(dir, 'src', 'app.ts');
  const code = 'interface P { x: number }\n\n\nfunction dobro(p: P): number {\n  const r: number = p.x * 2;\n  return r;\n}\nconsole.log("dobro", dobro({ x: 21 }));\n';
  fs.writeFileSync(tsFile, code);
  const out = ts.transpileModule(code, {
    compilerOptions: { sourceMap: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: 'app.ts',
  });
  const map = JSON.parse(out.sourceMapText);
  map.sources = ['../src/app.ts'];
  fs.writeFileSync(path.join(dir, 'out', 'app.js.map'), JSON.stringify(map));
  fs.writeFileSync(path.join(dir, 'out', 'app.js'), out.outputText.replace(/\/\/# sourceMappingURL=.*$/m, '//# sourceMappingURL=app.js.map'));
  const s = launch(path.join(dir, 'out', 'app.js'), { breakpoints: { [tsFile]: [{ id: 't', line: 5 }] } });
  const r = recorder(s);
  const paused = r.next('paused');
  await s.start();
  const p = await paused;
  assert.equal(p.frames[0].path, tsFile);
  assert.equal(p.frames[0].line, 5);
  assert.equal((await s.evaluate('p.x', { frameId: 0 })).result.value, '21');
  const done = r.next('terminated');
  await s.continue();
  await done;
  assert.match(r.output(), /dobro 42/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sessão Node: TypeScript direto no Node (remoção de tipos nativa)', async (t) => {
  const tsRuntime = lc.tsRuntimeFor({ nodeVersion: process.version });
  if (tsRuntime !== 'native') { t.skip(`Node ${process.version} não remove tipos sozinho`); return; }
  const dir = tmp();
  const file = path.join(dir, 'app.ts');
  fs.writeFileSync(file, 'function triplo(n: number): number {\n  const r: number = n * 3;\n  return r;\n}\nconsole.log("triplo", triplo(3));\n');
  const s = launch(file, { tsRuntime, breakpoints: { [file]: [{ id: 'n', line: 2 }] } });
  const r = recorder(s);
  const paused = r.next('paused');
  await s.start();
  const p = await paused;
  assert.equal(p.frames[0].path, file);
  assert.equal(p.frames[0].line, 2);
  const done = r.next('terminated');
  await s.continue();
  await done;
  assert.match(r.output(), /triplo 9/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sessão: executar sem depuração e erro de programa inexistente', async () => {
  const dir = tmp();
  const file = path.join(dir, 'app.js');
  fs.writeFileSync(file, 'console.log("oi"); console.error("ops"); process.exit(3);');
  const s = launch(file, { noDebug: true });
  const r = recorder(s);
  const done = r.next('terminated');
  await s.start();
  assert.equal((await done).code, 3);
  assert.match(r.output(), /oi\n/);
  assert.ok(r.events.some((e) => e.category === 'stderr' && /ops/.test(e.text)));
  assert.match(r.output(), /código 3/);

  const bad = createNodeSession({ id: 'x', noDebug: true, spawnSpec: { command: path.join(dir, 'nao-existe'), args: [], cwd: dir } });
  const rb = recorder(bad);
  const end = rb.next('terminated');
  await bad.start();
  await end;
  assert.match(rb.output(), /programa não encontrado/);
  fs.rmSync(dir, { recursive: true, force: true });
});

function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

test('sessão Node: anexar por porta (attach) e desconectar sem matar o processo', async () => {
  const dir = tmp();
  const file = path.join(dir, 'srv.js');
  fs.writeFileSync(file, 'let n = 0;\nsetInterval(() => {\n  n++;\n}, 50);\n');
  const port = await freePort();
  const child = spawn(NODE, [`--inspect=127.0.0.1:${port}`, file], { stdio: 'ignore' });
  try {
    const s = createNodeSession({ id: 'a', mode: 'attach', attach: { address: '127.0.0.1', port }, breakpoints: new Map([[file, [{ id: 'x', line: 3 }]]]) });
    const r = recorder(s);
    const paused = r.next('paused');
    await s.start();
    const p = await paused;
    assert.equal(p.frames[0].line, 3);
    assert.equal(p.frames[0].path, file);
    await s.stop();
    await new Promise((res) => setTimeout(res, 200));
    assert.equal(child.exitCode, null, 'o processo anexado continua rodando');
  } finally {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sessão Node: script npm com bootloader pausa o node do script, não o npm', async (t) => {
  const npm = require('../../src/main/debug/detect').findExecutable('npm');
  if (!npm) { t.skip('npm não encontrado'); return; }
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { dev: 'node app.js' } }));
  const file = path.join(dir, 'app.js');
  fs.writeFileSync(file, 'const v = 40;\nconst w = v + 2;\nconsole.log("valor", w);\n');
  const store = createDebugStore({ dir: path.join(dir, '.agzos-data') });
  const s = launch(file, {
    breakpoints: { [file]: [{ id: 'n', line: 3 }] },
    extra: { program: '', runtimeExecutable: npm, runtimeArgs: ['run-script', 'dev'], bootloaderPath: store.bootloaderPath() },
  });
  const r = recorder(s);
  const paused = r.next('paused', () => true, 30000);
  await s.start();
  const p = await paused;
  assert.equal(p.frames[0].path, file);
  assert.equal((await s.evaluate('w', { frameId: 0 })).result.value, '42');
  const done = r.next('terminated', () => true, 30000);
  await s.continue();
  await done;
  assert.match(r.output(), /valor 42/);
  fs.rmSync(dir, { recursive: true, force: true });
});

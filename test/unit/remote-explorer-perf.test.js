const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createRemoteManager } = require('../../src/main/remote/manager');
const kh = require('../../src/main/remote/known-hosts');
const { setRemoteManager, setRootsResolver } = require('../../src/main/workspace/provider-for');
const { createWindowGuards } = require('../../src/main/lib/window-guards');
const fsIpc = require('../../src/main/ipc/fs');
const workspaceIpc = require('../../src/main/ipc/workspace');
const { createSshServer, generateKey } = require('../fixtures/ssh-server');

// Explorer remoto sem N+1: o número de requisições SFTP por expansão de pasta e
// por abertura de arquivo não pode crescer com o número de entradas.
const FILES = 300;
const DIRS = 20;
const LINKS = 10;
const userKey = generateKey();
let server;
let root;
let manager;
let rootUri;
let guards;
const sender = { id: 911, once() {}, isDestroyed: () => false };
const handlers = new Map();

before(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-perf-')));
  const big = path.join(root, 'proj', 'big');
  fs.mkdirSync(big, { recursive: true });
  for (let i = 0; i < FILES; i++) fs.writeFileSync(path.join(big, `f${i}.js`), `// ${i}\n`);
  for (let i = 0; i < DIRS; i++) fs.mkdirSync(path.join(big, `d${i}`));
  for (let i = 0; i < LINKS; i++) fs.symlinkSync(`d${i}`, path.join(big, `l${i}`));
  fs.symlinkSync(path.join(root, 'fora'), path.join(root, 'proj', 'link-fora'));
  fs.mkdirSync(path.join(root, 'fora'));
  fs.writeFileSync(path.join(root, 'fora', 'segredo.txt'), 'SEGREDO');
  fs.writeFileSync(path.join(root, 'proj', 'app.js'), 'const a = 1;\n'.repeat(500));
  fs.writeFileSync(path.join(root, 'proj', 'vazio.txt'), '');
  fs.writeFileSync(path.join(root, 'proj', 'img.bin'), Buffer.from([1, 2, 0, 3]));
  const grande = Buffer.alloc(6 * 1024 * 1024, 0x61);
  fs.writeFileSync(path.join(root, 'proj', 'grande.txt'), grande);
  grande[10] = 0;
  fs.writeFileSync(path.join(root, 'proj', 'grande.bin'), grande);
  server = createSshServer({ root, users: { deploy: { publicKeys: [userKey.public] } } });
  await server.listen();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-perf-home-'));
  fs.mkdirSync(path.join(home, '.ssh'));
  fs.writeFileSync(path.join(home, '.ssh', 'known_hosts'), kh.formatEntry('127.0.0.1', server.port, server.hostPublic));
  fs.writeFileSync(path.join(home, '.ssh', 'id_ed25519'), userKey.private, { mode: 0o600 });
  manager = createRemoteManager({ connectionOptions: () => ({ home, env: {}, platform: 'linux', knownHostsFiles: [path.join(home, '.ssh', 'known_hosts')] }) });
  setRemoteManager(manager);
  const { authority } = await manager.connect(sender.id, `deploy@127.0.0.1:${server.port}`);
  rootUri = `ssh://${authority}${root}/proj`;
  guards = createWindowGuards();
  setRootsResolver((id) => guards.guardFor(id).roots());
  fsIpc.register({ handle: (ch, fn) => handlers.set(ch, fn) }, { guardFor: guards.guardFor, shell: {} });
  workspaceIpc.register({ handle: (ch, fn) => handlers.set(ch, fn) }, {
    guardFor: guards.guardFor, getRecentFolders: () => [], addRecentFolder: () => {},
  });
  assert.equal(await call('workspace:open', rootUri), true);
  await call('fs:readDir', rootUri); // aquece a sessão SFTP e o realpath da raiz
});

after(async () => {
  manager.disposeAll();
  setRemoteManager(null);
  setRootsResolver(null);
  await server.close();
});

const call = (ch, ...args) => handlers.get(ch)({ sender }, ...args);

function count(fn) {
  return async () => {
    server.sftpLog.length = 0;
    const result = await fn();
    // CLOSE pode ser enviado sem esperar a resposta: dá tempo de chegar ao log.
    await new Promise((r) => setTimeout(r, 30));
    const ops = {};
    for (const e of server.sftpLog) ops[e.op] = (ops[e.op] || 0) + 1;
    return { result, ops, total: server.sftpLog.length };
  };
}

test('expandir pasta remota: sem stat por entrada (N+1); só os links são resolvidos', async () => {
  const { result, ops, total } = await count(() => call('fs:readDir', `${rootUri}/big`))();
  assert.equal(result.length, FILES + DIRS + LINKS);
  assert.equal(result.find((e) => e.name === 'l3').isDirectory, true);
  assert.equal(result.find((e) => e.name === 'f7.js').isFile, true);
  assert.equal(ops.LSTAT || 0, 0);
  assert.equal(ops.STAT || 0, LINKS, 'um STAT por link (tipo do alvo), nenhum por arquivo comum');
  assert.ok((ops.REALPATH || 0) <= 1, `REALPATH: ${ops.REALPATH}`);
  assert.ok(total <= 5 + LINKS, `requisições: ${total} ${JSON.stringify(ops)}`);
});

test('abrir arquivo remoto: uma leitura só (sem stat + sniff + readFile separados)', async () => {
  const { result, ops, total } = await count(() => call('fs:readFile', `${rootUri}/app.js`, { detectBinary: true }))();
  assert.equal(result.binary, false);
  assert.equal(result.content, 'const a = 1;\n'.repeat(500));
  assert.equal(result.size, 'const a = 1;\n'.length * 500);
  assert.ok(result.mtime > 0);
  assert.equal(ops.OPEN, 1);
  assert.equal(ops.STAT || 0, 0);
  assert.ok((ops.REALPATH || 0) <= 1);
  assert.ok(total <= 5, `requisições: ${total} ${JSON.stringify(ops)}`);
});

test('abrir arquivo remoto: binário, vazio, grande e link para fora continuam corretos', async () => {
  assert.equal((await call('fs:readFile', `${rootUri}/img.bin`, { detectBinary: true })).binary, true);
  const vazio = await call('fs:readFile', `${rootUri}/vazio.txt`, { detectBinary: true });
  assert.equal(vazio.content, '');
  assert.equal(vazio.binary, false);
  assert.equal((await call('fs:readFile', `${rootUri}/vazio.txt`)).content, '');
  await assert.rejects(call('fs:readFile', `${rootUri}/grande.txt`, { detectBinary: true }), /muito grande/);
  await assert.rejects(call('fs:readFile', `${rootUri}/grande.txt`), /muito grande/);
  const gb = await call('fs:readFile', `${rootUri}/grande.bin`, { detectBinary: true });
  assert.equal(gb.binary, true);
  assert.equal(gb.size, 6 * 1024 * 1024);
  await assert.rejects(call('fs:readFile', `${rootUri}/link-fora/segredo.txt`), /Acesso negado/);
  await assert.rejects(call('fs:readDir', `${rootUri}/link-fora`), /Acesso negado/);
  await assert.rejects(call('fs:readFile', `${rootUri}/nao-existe.txt`), (err) => err.code === 'ENOENT');
  await assert.rejects(call('fs:readFile', `${rootUri}/big`), /pasta|EISDIR|diret/i);
});

test('com latência, links da pasta são resolvidos em paralelo (não em série)', async () => {
  server.setLatency(60);
  try {
    server.sftpLog.length = 0;
    const list = await call('fs:readDir', `${rootUri}/big`);
    assert.equal(list.length, FILES + DIRS + LINKS);
    // Em série, cada STAT só sairia depois da resposta do anterior (≥ 60 ms entre eles).
    const stats = server.sftpLog.filter((e) => e.op === 'STAT');
    assert.equal(stats.length, LINKS);
    assert.ok(stats[7].t - stats[0].t < 40, `STATs espaçados: ${stats.map((e) => e.t - stats[0].t)}`);
    // A contenção (REALPATH) sai junto com o OPENDIR, sem esperar um pelo outro.
    const rp = server.sftpLog.find((e) => e.op === 'REALPATH');
    const od = server.sftpLog.find((e) => e.op === 'OPENDIR');
    assert.ok(Math.abs(rp.t - od.t) < 40, `REALPATH/OPENDIR: ${rp.t - od.t}`);
  } finally {
    server.setLatency(0);
  }
});

test('conexão SSH liga TCP_NODELAY: sem o binding nativo do ssh2 (Electron), Nagle + ACK atrasado somam ~40 ms por requisição', async () => {
  const { Client } = require('ssh2');
  const { resolveTarget, openConnection } = require('../../src/main/remote/connection');
  const calls = [];
  class SpyClient extends Client {
    setNoDelay(v) { calls.push(v); return super.setNoDelay(v); }
  }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-perf-nd-'));
  fs.mkdirSync(path.join(home, '.ssh'), { mode: 0o700 });
  fs.writeFileSync(path.join(home, '.ssh', 'known_hosts'), kh.formatEntry('127.0.0.1', server.port, server.hostPublic));
  fs.writeFileSync(path.join(home, '.ssh', 'id_ed25519'), userKey.private, { mode: 0o600 });
  const { client } = await openConnection(resolveTarget(`deploy@127.0.0.1:${server.port}`), {
    home, env: {}, platform: 'linux', knownHostsFiles: [path.join(home, '.ssh', 'known_hosts')], ClientImpl: SpyClient,
  });
  try {
    assert.ok(calls.length >= 1 && calls.every((v) => v === true), `setNoDelay: ${JSON.stringify(calls)}`);
  } finally {
    client.end();
  }
});

test('fs:readDir lê files.exclude uma vez por chamada (não uma por entrada), local e remoto', async () => {
  let reads = 0;
  const getFilesExclude = () => { reads++; return ['f1.js']; };
  const remote = new Map();
  fsIpc.register({ handle: (ch, fn) => remote.set(ch, fn) }, { guardFor: guards.guardFor, shell: {}, getFilesExclude });
  const list = await remote.get('fs:readDir')({ sender }, `${rootUri}/big`);
  assert.equal(list.length, FILES + DIRS + LINKS - 1);
  assert.equal(reads, 1);

  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-perf-local-')));
  for (let i = 0; i < 50; i++) fs.writeFileSync(path.join(dir, `f${i}.js`), '');
  const g = createWindowGuards();
  g.guardFor(sender).allow(dir);
  const local = new Map();
  fsIpc.register({ handle: (ch, fn) => local.set(ch, fn) }, { guardFor: g.guardFor, shell: {}, getFilesExclude });
  reads = 0;
  assert.equal((await local.get('fs:readDir')({ sender }, dir)).length, 49);
  assert.equal(reads, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

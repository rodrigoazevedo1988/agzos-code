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
  fs.writeFileSync(path.join(root, 'proj', 'medio.js'), '// arquivo de 1,2 MB do projeto remoto\n'.repeat(32000));
  fs.writeFileSync(path.join(root, 'proj', 'relido.js'), 'const relido = 1;\n');
  fs.writeFileSync(path.join(root, 'proj', 'mudou.js'), 'const v = 1;\n');
  fs.mkdirSync(path.join(root, 'proj', 'sub'));
  fs.writeFileSync(path.join(root, 'proj', 'sub', 'solto.js'), 'const solto = 1;\n'.repeat(100));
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

// ---- 1.2.6: abrir arquivo remoto (idas ao host por abertura)
/** Agrupa as requisições do log em idas: pedidos com menos de latência/2 entre si saem juntos. */
function roundTrips(log, latency) {
  let trips = 0;
  let last = -Infinity;
  for (const e of log) {
    if (e.op === 'CLOSE') continue; // fechar não é esperado
    if (e.t - last > latency / 2) trips++;
    last = e.t;
  }
  return trips;
}

async function timedOpen(uri, latency) {
  server.setLatency(latency);
  try {
    server.sftpLog.length = 0;
    const t = Date.now();
    const result = await call('fs:readFile', uri, { detectBinary: true });
    const ms = Date.now() - t;
    await new Promise((r) => setTimeout(r, latency + 30));
    return { result, ms, log: [...server.sftpLog], trips: roundTrips(server.sftpLog, latency) };
  } finally {
    server.setLatency(0);
  }
}

test('abrir arquivo listado no Explorer: 2 idas (OPEN; FSTAT + READ juntos), sem REALPATH', async () => {
  const LAT = 80;
  const { result, ms, log, trips } = await timedOpen(`${rootUri}/relido.js`, LAT);
  assert.equal(result.content, 'const relido = 1;\n');
  const ops = log.map((e) => e.op);
  assert.ok(!ops.includes('REALPATH') && !ops.includes('STAT'), `ops: ${ops}`);
  assert.equal(ops.filter((o) => o === 'READ').length, 1, `um READ só (o EOF vem na mesma ida): ${ops}`);
  assert.equal(trips, 2, `idas: ${trips} ${ops}`);
  assert.ok(ms < LAT * 3 + 60, `levou ${ms} ms`);
});

test('abrir arquivo fora da listagem: contenção + STAT juntos, depois OPEN e READ (3 idas)', async () => {
  const LAT = 80;
  const { result, log, trips } = await timedOpen(`${rootUri}/sub/solto.js`, LAT);
  assert.equal(result.content, 'const solto = 1;\n'.repeat(100));
  assert.equal(trips, 3, `idas: ${trips} ${log.map((e) => e.op)}`);
  // Link para fora continua negado (a contenção não foi pulada).
  await assert.rejects(call('fs:readFile', `${rootUri}/link-fora/segredo.txt`), /Acesso negado/);
});

test('abrir arquivo de 1,2 MB: os READ saem em paralelo (não um por ida)', async () => {
  const LAT = 80;
  const { result, ms, log, trips } = await timedOpen(`${rootUri}/medio.js`, LAT);
  assert.equal(result.content.length, '// arquivo de 1,2 MB do projeto remoto\n'.length * 32000);
  assert.equal(result.content, fs.readFileSync(path.join(root, 'proj', 'medio.js'), 'utf8'));
  const reads = log.filter((e) => e.op === 'READ').length;
  assert.ok(reads > 10, `READs: ${reads}`);
  // Antes (1.2.5): ~38 idas em série (≈3,3 s com 80 ms). Agora: OPEN + READs.
  assert.ok(trips <= 3, `idas: ${trips}`);
  assert.ok(ms < LAT * 6 + 200, `levou ${ms} ms`);
});

test('reler logo depois de abrir (Vassoura, histórico) não vai ao host; stat com mtime novo descarta o cache', async () => {
  const file = path.join(root, 'proj', 'mudou.js');
  const uri = `${rootUri}/mudou.js`;
  assert.equal((await call('fs:readFile', uri)).content, 'const v = 1;\n');
  server.sftpLog.length = 0;
  assert.equal((await call('fs:readFile', uri)).content, 'const v = 1;\n');
  assert.equal(server.sftpLog.filter((e) => e.op === 'OPEN').length, 0, 'segunda leitura veio do cache');
  // Mudou no host: o poll (fs:stat) vê o mtime novo e a próxima leitura é do host.
  fs.writeFileSync(file, 'const v = 22;\n');
  const future = new Date(Date.now() + 60_000);
  fs.utimesSync(file, future, future);
  await call('fs:stat', uri);
  assert.equal((await call('fs:readFile', uri)).content, 'const v = 22;\n');
  // Gravar pelo editor também descarta.
  await call('fs:writeFile', uri, 'const v = 3;\n');
  assert.equal((await call('fs:readFile', uri)).content, 'const v = 3;\n');
});

test('listagem velha: arquivo que cresceu ou encolheu depois de listado é lido inteiro e certo', async () => {
  const dir = path.join(root, 'proj', 'velha');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'cresce.txt'), 'pouco\n');
  fs.writeFileSync(path.join(dir, 'encolhe.txt'), 'x'.repeat(200_000));
  fs.writeFileSync(path.join(dir, 'enorme.txt'), 'y'.repeat(6 * 1024 * 1024));
  await call('fs:readDir', `${rootUri}/velha`); // tamanhos antigos ficam na listagem
  const grande = 'z'.repeat(300_000);
  fs.writeFileSync(path.join(dir, 'cresce.txt'), grande);
  fs.writeFileSync(path.join(dir, 'encolhe.txt'), 'curto\n');
  fs.writeFileSync(path.join(dir, 'enorme.txt'), 'agora cabe\n');
  const c = await call('fs:readFile', `${rootUri}/velha/cresce.txt`, { detectBinary: true });
  assert.equal(c.content, grande);
  assert.equal(c.size, grande.length);
  assert.equal((await call('fs:readFile', `${rootUri}/velha/encolhe.txt`)).content, 'curto\n');
  assert.equal((await call('fs:readFile', `${rootUri}/velha/enorme.txt`, { detectBinary: true })).content, 'agora cabe\n');
});

test('pré-leitura (mouse no Explorer): só arquivo listado e pequeno; o clique usa o que já veio', async () => {
  const dir = path.join(root, 'proj', 'pre');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'p.js'), 'const pre = 1;\n');
  fs.writeFileSync(path.join(dir, 'g.js'), 'g'.repeat(600 * 1024));
  // Antes de listar: nada (não sabe se é arquivo comum).
  assert.equal(await call('fs:prefetch', `${rootUri}/pre/p.js`), false);
  await call('fs:readDir', `${rootUri}/pre`);
  assert.equal(await call('fs:prefetch', `${rootUri}/pre/g.js`), false, 'grande demais para pré-ler');
  assert.equal(await call('fs:prefetch', `${rootUri}/pre/p.js`), true);
  // Fora do guard / local: nunca lança.
  assert.equal(await call('fs:prefetch', '/etc/passwd'), false);
  assert.equal(await call('fs:prefetch', `${rootUri}/../fora/segredo.txt`), false);
  server.sftpLog.length = 0;
  assert.equal((await call('fs:readFile', `${rootUri}/pre/p.js`, { detectBinary: true })).content, 'const pre = 1;\n');
  assert.equal(server.sftpLog.filter((e) => e.op === 'OPEN').length, 0);
  // Clique durante a pré-leitura: espera a mesma leitura (um OPEN só).
  fs.writeFileSync(path.join(dir, 'q.js'), 'const q = 1;\n');
  await call('fs:readDir', `${rootUri}/pre`);
  server.sftpLog.length = 0;
  server.setLatency(40);
  try {
    const pre = call('fs:prefetch', `${rootUri}/pre/q.js`);
    await new Promise((r) => setTimeout(r, 10));
    const read = await call('fs:readFile', `${rootUri}/pre/q.js`);
    await pre;
    assert.equal(read.content, 'const q = 1;\n');
    assert.equal(server.sftpLog.filter((e) => e.op === 'OPEN').length, 1);
  } finally {
    server.setLatency(0);
  }
});

test('salvar arquivo de 1,2 MB: os WRITE saem em paralelo (não um por ida); conteúdo e truncamento certos', async () => {
  const LAT = 80;
  const file = path.join(root, 'proj', 'salvo.js');
  fs.writeFileSync(file, 'x'.repeat(2 * 1024 * 1024)); // maior que o novo: open 'w' tem de truncar
  const text = '// gravado pelo editor remoto\n'.repeat(42000); // ~1,2 MB
  server.setLatency(LAT);
  try {
    server.sftpLog.length = 0;
    const t = Date.now();
    assert.equal(await call('fs:writeFile', `${rootUri}/salvo.js`, text), true);
    const ms = Date.now() - t;
    const log = [...server.sftpLog];
    const writes = log.filter((e) => e.op === 'WRITE').length;
    assert.ok(writes > 10, `WRITEs: ${writes}`);
    // Antes: ~40 idas em série (≈3,4 s com 80 ms). Agora: REALPATH, OPEN, WRITEs, CLOSE.
    let trips = 0;
    let last = -Infinity;
    for (const e of log) { if (e.t - last > LAT / 2) trips++; last = e.t; }
    assert.ok(trips <= 4, `idas: ${trips}`);
    assert.ok(ms < LAT * 8 + 300, `levou ${ms} ms`);
  } finally {
    server.setLatency(0);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  assert.equal((await call('fs:readFile', `${rootUri}/salvo.js`)).content, text);
  await call('fs:writeFile', `${rootUri}/salvo.js`, '');
  assert.equal(fs.readFileSync(file, 'utf8'), '');
  await assert.rejects(call('fs:writeFile', `${rootUri}/link-fora/segredo.txt`, 'x'), /Acesso negado/);
  assert.equal(fs.readFileSync(path.join(root, 'fora', 'segredo.txt'), 'utf8'), 'SEGREDO');
});

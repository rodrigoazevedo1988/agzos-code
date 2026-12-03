const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const { createLimiter, createCoalescer, createTtlCache } = require('../../src/main/git/throttle');
const { buildEnv, REMOTE_GIT_ENV } = require('../../src/main/git/run');
const { getPanelStatus, invalidateStatusCache } = require('../../src/main/git/status');
const { watchGitDir } = require('../../src/main/ipc/git');

const loadScheduler = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/git-refresh.js')).href);
const tick = () => new Promise((r) => setImmediate(r));
function deferred() {
  let resolve; let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/* ---------------- main: limitador, coalescedor, cache ---------------- */

test('createLimiter: nunca passa do máximo e respeita a ordem', async () => {
  const run = createLimiter(2);
  let active = 0; let peak = 0;
  const order = [];
  const gates = Array.from({ length: 5 }, () => deferred());
  const all = gates.map((g, i) => run(async () => {
    active += 1; peak = Math.max(peak, active); order.push(i);
    await g.promise;
    active -= 1;
    return i;
  }));
  await tick();
  assert.equal(run.stats().active, 2);
  assert.equal(run.stats().waiting, 3);
  gates.forEach((g) => g.resolve());
  assert.deepEqual(await Promise.all(all), [0, 1, 2, 3, 4]);
  assert.equal(peak, 2);
  assert.deepEqual(order, [0, 1, 2, 3, 4]);
});

test('createLimiter: erro de uma tarefa libera a vaga', async () => {
  const run = createLimiter(1);
  await assert.rejects(run(() => { throw new Error('x'); }), /x/);
  assert.equal(await run(() => 7), 7);
});

test('createCoalescer: rajada vira 1 em voo + 1 pendente', async () => {
  const run = createCoalescer();
  let calls = 0;
  const gates = [];
  const fn = () => { calls += 1; const d = deferred(); gates.push(d); return d.promise; };
  const a = run('k', fn);
  const b = run('k', fn);
  const c = run('k', fn);
  const d = run('k', fn);
  assert.equal(calls, 1);
  assert.equal(b, c);
  assert.equal(c, d);
  gates[0].resolve('primeiro');
  assert.equal(await a, 'primeiro');
  await tick();
  assert.equal(calls, 2);
  gates[1].resolve('segundo');
  assert.deepEqual(await Promise.all([b, c, d]), ['segundo', 'segundo', 'segundo']);
  // Chaves diferentes não se misturam; depois de terminar, nova chamada roda de novo.
  const e = run('outra', () => 'x');
  assert.equal(await e, 'x');
  assert.equal(await run('k', () => 'terceiro'), 'terceiro');
});

test('createCoalescer: falha da execução em voo não impede a pendente', async () => {
  const run = createCoalescer();
  const g = deferred();
  const a = run('k', () => g.promise);
  const b = run('k', () => 'ok');
  g.reject(new Error('falhou'));
  await assert.rejects(a, /falhou/);
  assert.equal(await b, 'ok');
});

test('createTtlCache: expira pelo relógio', () => {
  let t = 0;
  const c = createTtlCache(100, () => t);
  c.set('a', 1);
  assert.equal(c.get('a'), 1);
  t = 101;
  assert.equal(c.get('a'), undefined);
  c.set('b', null);
  assert.equal(c.get('b'), null); // null é valor válido (pasta sem repositório)
});

test('buildEnv/REMOTE_GIT_ENV: GIT_OPTIONAL_LOCKS=0 (leituras não pegam index.lock)', () => {
  assert.equal(buildEnv({ baseEnv: {} }).GIT_OPTIONAL_LOCKS, '0');
  assert.equal(REMOTE_GIT_ENV.GIT_OPTIONAL_LOCKS, '0');
});

/* ---------------- getPanelStatus com git real ---------------- */

function makeRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-gitperf-')));
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const g = (...a) => execFileSync('git', a, { cwd: dir, env, encoding: 'utf8' });
  g('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), '1\n');
  g('add', '-A');
  g('commit', '-qm', 'c1');
  return { dir, g };
}

test('getPanelStatus: rajada concorrente → 1 status em voo + 1 pendente; caches de raiz e remotes', async () => {
  const { dir } = makeRepo();
  invalidateStatusCache();
  const wrapper = path.join(dir, '..', `gitwrap-${process.pid}-${Date.now()}.sh`);
  const logFile = `${wrapper}.log`;
  // gitPath que registra cada chamada (conta processos sem mexer no runner).
  fs.writeFileSync(wrapper, `#!/bin/sh\necho "$*" >> "${logFile}"\nexec git "$@"\n`, { mode: 0o755 });
  try {
    const opts = { gitPath: wrapper };
    const first = await getPanelStatus(dir, { ...opts, fresh: true });
    assert.equal(first.branch, 'main');
    assert.equal(first.files, undefined); // sem lista duplicada no IPC
    fs.writeFileSync(logFile, '');
    fs.writeFileSync(path.join(dir, 'a.txt'), '2\n');
    const burst = await Promise.all(Array.from({ length: 10 }, () => getPanelStatus(dir, opts)));
    for (const st of burst.slice(1)) assert.equal(st.changes.length, 1);
    const lines = fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean);
    const status = lines.filter((l) => / status /.test(` ${l} `)).length;
    assert.ok(status <= 2, `esperava ≤2 git status, veio ${status}`);
    assert.equal(lines.filter((l) => l.startsWith('rev-parse')).length, 0, 'raiz vem do cache');
    assert.equal(lines.filter((l) => l.startsWith('remote')).length, 0, 'remotes vêm do cache');
    // fresh ignora os caches
    fs.writeFileSync(logFile, '');
    await getPanelStatus(dir, { ...opts, fresh: true });
    const fresh = fs.readFileSync(logFile, 'utf8');
    assert.match(fresh, /rev-parse/);
    assert.match(fresh, /remote -v/);
  } finally {
    fs.rmSync(wrapper, { force: true });
    fs.rmSync(logFile, { force: true });
  }
});

test('getPanelStatus: repositório apagado com raiz em cache → refaz e devolve notRepo', async () => {
  const { dir } = makeRepo();
  invalidateStatusCache();
  const st = await getPanelStatus(dir, { fresh: true });
  assert.equal(st.notRepo, undefined);
  fs.rmSync(path.join(dir, '.git'), { recursive: true, force: true });
  const again = await getPanelStatus(dir);
  assert.equal(again.notRepo, true);
});

test('watchGitDir: commit no terminal avisa 1 vez (debounce); .lock é ignorado', async () => {
  const { dir, g } = makeRepo();
  let n = 0;
  const w = await watchGitDir(dir, () => { n += 1; }, { debounceMs: 80 });
  assert.ok(w);
  try {
    fs.writeFileSync(path.join(dir, '.git', 'index.lock.tmp-ignorado.lock'), '');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(n, 0);
    fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n');
    g('add', '-A');
    g('commit', '-qm', 'c2');
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(n, 1);
  } finally {
    w.close();
  }
  assert.equal(await watchGitDir(os.tmpdir(), () => {}), null);
});

/* ---------------- renderer: agendador do refresh ---------------- */

function fakeTimers() {
  let t = 0;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => t,
    setTimer: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: t + ms }); return id; },
    clearTimer: (id) => timers.delete(id),
    pending: () => [...timers.values()].map((x) => x.at - t).sort((a, b) => a - b),
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at).find(([, x]) => x.at <= end);
        if (!next) break;
        timers.delete(next[0]);
        t = next[1].at;
        await next[1].fn();
        await tick();
      }
      t = Math.max(t, end);
    },
    set: (v) => { t = v; },
  };
}

test('scheduler.runNow: chamadas em rajada se fundem (opções com OU, poll com E)', async () => {
  const { createRefreshScheduler } = await loadScheduler();
  const seen = [];
  const gates = [];
  const s = createRefreshScheduler({ run: (o) => { seen.push(o); const d = deferred(); gates.push(d); return d.promise; } });
  const a = s.runNow({ poll: true });
  const b = s.runNow({});
  const c = s.runNow({ log: true });
  assert.equal(b, c);
  assert.equal(seen.length, 1);
  gates[0].resolve(false);
  await a;
  await tick();
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[1], { log: true, poll: false });
  gates[1].resolve(true);
  await c;
});

test('scheduler.request: debounce — 10 eventos seguidos viram 1 refresh', async () => {
  const { createRefreshScheduler } = await loadScheduler();
  const ft = fakeTimers();
  let runs = 0;
  const s = createRefreshScheduler({ run: async () => { runs += 1; return true; }, debounceMs: 300, ...ft });
  for (let i = 0; i < 10; i++) { s.request(); await ft.advance(50); }
  assert.equal(runs, 0);
  await ft.advance(300);
  assert.equal(runs, 1);
});

test('scheduler polling: só com janela ativa, backoff sem mudanças, volta ao base com wake', async () => {
  const { createRefreshScheduler } = await loadScheduler();
  const ft = fakeTimers();
  let active = true;
  let runs = 0;
  const s = createRefreshScheduler({
    run: async () => { runs += 1; return false; },
    isActive: () => active,
    baseMs: () => 1000,
    maxMs: () => 4000,
    ...ft,
  });
  s.start();
  assert.deepEqual(ft.pending(), [1000]);
  await ft.advance(1000);
  assert.equal(runs, 1);
  assert.deepEqual(ft.pending(), [1600]); // backoff ×1.6
  await ft.advance(1600);
  await ft.advance(2560);
  assert.deepEqual(ft.pending(), [4000]); // teto
  // Janela sem foco: o timer dispara mas não roda git.
  active = false;
  const before = runs;
  await ft.advance(20000);
  assert.equal(runs, before);
  active = true;
  s.wake();
  assert.deepEqual(ft.pending(), [1000]);
  s.stop();
  assert.deepEqual(ft.pending(), []);
});

test('scheduler polling: repositório lento estica o intervalo (8× a duração do refresh)', async () => {
  const { createRefreshScheduler, nextPollDelay } = await loadScheduler();
  assert.equal(nextPollDelay({ base: 5000, max: 30000, lastDurationMs: 2000 }), 16000);
  assert.equal(nextPollDelay({ base: 5000, max: 30000, lastDurationMs: 10000 }), 30000);
  const ft = fakeTimers();
  const s = createRefreshScheduler({
    run: async () => { ft.set(ft.now() + 1500); return true; },
    baseMs: () => 1000,
    maxMs: () => 60000,
    ...ft,
  });
  s.start();
  await ft.advance(1000);
  assert.deepEqual(ft.pending(), [12000]);
  s.stop();
});

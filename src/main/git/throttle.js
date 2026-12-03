/**
 * Controle de carga do git em repositórios grandes (1.2.6). Sem dependência do Electron.
 *
 *   createLimiter(max) → run(fn): no máximo `max` funções rodando ao mesmo tempo;
 *     as outras esperam numa fila FIFO. Evita dezenas de `git` simultâneos
 *     (e, em pasta SSH, canais exec disputando a conexão com a leitura de arquivos).
 *
 *   createCoalescer() → run(key, fn): "uma em voo + uma pendente" por chave.
 *     - Nada em voo: roda fn.
 *     - Em voo e sem pendente: agenda UMA nova execução para quando a atual
 *       terminar (o pedido chegou depois do início, então o resultado em voo
 *       pode estar velho) e devolve a promessa dela.
 *     - Em voo e já com pendente: devolve a promessa pendente (rajada → 1 execução).
 *
 *   createTtlCache(ttlMs, now) → { get(key), set(key, value), delete(key), clear() }
 */

function createLimiter(max = 4) {
  let active = 0;
  const waiting = [];
  const next = () => {
    if (active >= max || !waiting.length) return;
    active += 1;
    const { fn, resolve, reject } = waiting.shift();
    let p;
    try { p = Promise.resolve(fn()); } catch (e) { p = Promise.reject(e); }
    p.then(resolve, reject).finally(() => { active -= 1; next(); });
  };
  const run = (fn) => new Promise((resolve, reject) => {
    waiting.push({ fn, resolve, reject });
    next();
  });
  run.stats = () => ({ active, waiting: waiting.length, max });
  return run;
}

function createCoalescer() {
  const slots = new Map(); // key → { inflight, pending }
  return function run(key, fn) {
    let slot = slots.get(key);
    if (!slot) { slot = { inflight: null, pending: null }; slots.set(key, slot); }
    if (!slot.inflight) return start(key, slot, fn);
    if (!slot.pending) {
      const after = slot.inflight.then(() => {}, () => {});
      slot.pending = after.then(() => {
        slot.pending = null;
        return start(key, slot, fn);
      });
    }
    return slot.pending;
  };

  function start(key, slot, fn) {
    let p;
    try { p = Promise.resolve(fn()); } catch (e) { p = Promise.reject(e); }
    slot.inflight = p;
    const done = () => {
      if (slot.inflight === p) slot.inflight = null;
      if (!slot.inflight && !slot.pending && slots.get(key) === slot) slots.delete(key);
    };
    p.then(done, done);
    return p;
  }
}

function createTtlCache(ttlMs, now = Date.now) {
  const map = new Map();
  return {
    get(key) {
      const e = map.get(key);
      if (!e) return undefined;
      if (now() - e.at > ttlMs) { map.delete(key); return undefined; }
      return e.value;
    },
    set(key, value) { map.set(key, { value, at: now() }); return value; },
    delete(key) { map.delete(key); },
    clear() { map.clear(); },
  };
}

module.exports = { createLimiter, createCoalescer, createTtlCache };

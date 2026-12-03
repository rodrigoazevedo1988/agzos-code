/**
 * Agendador do refresh do painel Git (1.2.6) — lógica pura, sem DOM, testável em Node.
 *
 *   createRefreshScheduler({ run, isActive, baseMs, maxMs, debounceMs, … })
 *
 *   run(opts) → Promise<boolean>   faz o refresh; devolve true se algo mudou.
 *   isActive() → boolean            janela visível e focada, sem diálogo/operação.
 *   baseMs() / maxMs() → number     intervalo do polling (pode depender do painel/SSH).
 *
 * Regras:
 * - runNow(opts): "uma em voo + uma pendente". Pedidos durante uma execução se
 *   fundem numa única execução seguinte (opções com OU: log/fresh).
 * - request(opts): debounce (salvar 10 arquivos seguidos → 1 refresh).
 * - Polling por setTimeout (nunca setInterval): só roda com isActive(); sem mudança,
 *   o intervalo cresce ×1.6 até maxMs; com mudança ou evento (wake), volta ao base.
 *   Repositório lento: o intervalo nunca é menor que slowFactor × a duração do último
 *   refresh (status de 2 s → no mínimo 16 s entre polls).
 */

export function mergeOpts(a, b) {
  if (!a) return { ...(b || {}) };
  if (!b) return { ...a };
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = !!(out[k] || v);
  // `poll` marca refresh automático: fundido com um pedido do usuário, deixa de ser.
  out.poll = !!(a.poll && b.poll);
  return out;
}

export function nextPollDelay({ base, max, idleStreak = 0, lastDurationMs = 0, slowFactor = 8 }) {
  const grown = Math.min(max, base * 1.6 ** Math.max(0, idleStreak));
  return Math.round(Math.min(Math.max(grown, lastDurationMs * slowFactor), Math.max(max, base)));
}

export function createRefreshScheduler({
  run,
  isActive = () => true,
  baseMs = () => 5000,
  maxMs = () => 30000,
  debounceMs = 400,
  slowFactor = 8,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (t) => clearTimeout(t),
} = {}) {
  let inflight = null;
  let pendingOpts = null;
  let pendingPromise = null;
  let debounceTimer = null;
  let debounceOpts = null;
  let pollTimer = null;
  let polling = false;
  let idleStreak = 0;
  let lastDurationMs = 0;
  let runs = 0;

  async function execute(opts) {
    const t0 = now();
    let changed = false;
    try {
      changed = !!(await run(opts || {}));
    } catch (e) {
      // O refresh já trata os próprios erros; aqui só não deixamos a fila travar.
      changed = false;
      if (typeof console !== 'undefined') console.error('[git] refresh falhou', e);
    } finally {
      runs += 1;
      lastDurationMs = Math.max(0, now() - t0);
    }
    if (changed || !opts?.poll) idleStreak = 0;
    else idleStreak += 1;
    return changed;
  }

  function runNow(opts = {}) {
    if (!inflight) {
      inflight = execute(opts).finally(() => { inflight = null; });
      return inflight;
    }
    pendingOpts = mergeOpts(pendingOpts, opts);
    if (!pendingPromise) {
      pendingPromise = inflight.then(() => {
        const o = pendingOpts;
        pendingOpts = null;
        pendingPromise = null;
        return runNow(o);
      });
    }
    return pendingPromise;
  }

  function request(opts = {}) {
    debounceOpts = mergeOpts(debounceOpts, opts);
    if (debounceTimer) clearTimer(debounceTimer);
    debounceTimer = setTimer(() => {
      debounceTimer = null;
      const o = debounceOpts;
      debounceOpts = null;
      runNow(o);
    }, debounceMs);
  }

  function schedule() {
    if (!polling) return;
    if (pollTimer) clearTimer(pollTimer);
    const delay = nextPollDelay({ base: baseMs(), max: maxMs(), idleStreak, lastDurationMs, slowFactor });
    pollTimer = setTimer(tick, delay);
  }

  async function tick() {
    pollTimer = null;
    if (!polling) return;
    if (isActive()) await runNow({ poll: true });
    schedule();
  }

  return {
    runNow,
    request,
    /** Evento do usuário (foco, salvar, .git mudou): volta o polling ao intervalo base. */
    wake() { idleStreak = 0; schedule(); },
    start() { polling = true; schedule(); },
    stop() {
      polling = false;
      if (pollTimer) clearTimer(pollTimer);
      pollTimer = null;
    },
    stats: () => ({ runs, idleStreak, lastDurationMs, inflight: !!inflight, pending: !!pendingPromise, polling }),
  };
}

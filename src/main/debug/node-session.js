'use strict';

/**
 * Sessão de depuração Node.js (inspector/CDP) ou execução sem depuração.
 *
 *   const s = createNodeSession({ id, mode: 'launch'|'attach', noDebug, spawnSpec, attach, ... })
 *   s.on('output'|'paused'|'resumed'|'breakpoints'|'terminated'|'state', cb)
 *   await s.start(); s.setBreakpoints(file, bps); s.continue(); s.stepOver(); …; s.stop()
 *
 * Linhas para o renderer são 1-based; internamente o protocolo usa 0-based.
 * Breakpoints: por URL do script (file:// ou caminho) e, para fontes com source map
 * (TypeScript via tsx/ts-node, JS compilado), pela posição gerada no script mapeado.
 * O "instrumentation breakpoint" pausa antes de cada script com source map executar,
 * para registrar os pontos a tempo; a pausa não aparece para o usuário.
 */

const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { connectCdp: defaultConnect, listTargets: defaultListTargets } = require('./cdp');
const { startProcess: defaultStartProcess } = require('./process-runner');
const { loadSourceMap, toPath } = require('./sourcemap');
const { urlRegexFor, conditionFor } = require('./breakpoints');
const { toVariable, scopeLabel } = require('./remote-object');
const { languageOf } = require('./launch-config');

const WS_RE = /Debugger listening on (ws:\/\/\S+)/;
const MAX_PROPS = 1000;

const samePath = (a, b) => (process.platform === 'win32' ? String(a).toLowerCase() === String(b).toLowerCase() : a === b);

function createNodeSession({
  id,
  mode = 'launch',
  noDebug = false,
  spawnSpec = null,
  attach = null, // { address, port }
  tsRuntime = null,
  stopOnEntry = false,
  breakpoints = new Map(), // file → [bp]
  exceptionMode = 'none', // none | uncaught | all
  connect = defaultConnect,
  listTargets = defaultListTargets,
  startProcess = defaultStartProcess,
  readFile = (p) => fs.promises.readFile(p, 'utf8'),
  attachTimeoutMs = 10000,
} = {}) {
  const events = new EventEmitter();
  let proc = null;
  let cdp = null;
  let state = 'starting'; // starting | running | paused | terminated
  let terminated = false;
  let firstPause = true;
  let pauseRequested = false; // Pausar pedido antes da pausa de entrada: não retoma sozinho
  let pausedFrames = []; // [{ callFrameId, … }]
  const scripts = new Map(); // scriptId → { url, path, sourceMapURL, map: Promise|null }
  const bpTable = new Map(breakpoints); // file → [bp]
  const cdpIds = new Map(); // file → [{ bpId, cdpId, via: 'url'|'map', scriptUrl? }]
  const verified = new Map(); // bp.id → line (1-based) ou null
  let wsUrlResolve = null;
  const wsUrlPromise = new Promise((r) => { wsUrlResolve = r; });

  const emit = (name, payload) => events.emit(name, payload);
  const output = (category, text) => emit('output', { category, text });
  const setState = (s) => { state = s; emit('state', { state: s }); };

  /* ----------------------------------------------------------------------- */
  /*  Processo                                                                */
  /* ----------------------------------------------------------------------- */
  function spawnProgram() {
    proc = startProcess(spawnSpec, {
      filterStderr: !noDebug,
      onStderrLine: (line) => {
        const m = WS_RE.exec(line);
        if (m && wsUrlResolve) { const r = wsUrlResolve; wsUrlResolve = null; r(m[1]); }
      },
      onOutput: ({ category, text }) => output(category, text),
      onExit: ({ code, signal, error }) => {
        if (error) {
          const msg = error.code === 'ENOENT'
            ? `Não foi possível iniciar "${spawnSpec.command}": programa não encontrado. Verifique se está instalado e no PATH (Executar › Instalar Depuradores Adicionais…).`
            : `Falha ao iniciar o processo: ${error.message}`;
          output('error', `${msg}\n`);
        } else {
          output('info', `\nProcesso encerrado${code !== null && code !== undefined ? ` com código ${code}` : signal ? ` (${signal})` : ''}.\n`);
        }
        if (wsUrlResolve) { const r = wsUrlResolve; wsUrlResolve = null; r(null); }
        finish({ code, signal });
      },
    });
  }

  function finish(info = {}) {
    if (terminated) return;
    terminated = true;
    pausedFrames = [];
    try { cdp?.close(); } catch { /* ignora */ }
    state = 'terminated';
    emit('terminated', { code: info.code ?? null });
  }

  /* ----------------------------------------------------------------------- */
  /*  Inspector                                                               */
  /* ----------------------------------------------------------------------- */
  async function resolveWsUrl() {
    if (mode === 'attach') {
      const deadline = Date.now() + attachTimeoutMs;
      let lastErr = null;
      while (Date.now() < deadline && !terminated) {
        try {
          const targets = await listTargets(attach.address || '127.0.0.1', attach.port);
          const t = (targets || []).find((x) => x.webSocketDebuggerUrl);
          if (t) return t.webSocketDebuggerUrl;
        } catch (e) { lastErr = e; }
        await new Promise((r) => setTimeout(r, 300));
      }
      throw new Error(`Nenhum processo Node com inspector em ${attach.address || '127.0.0.1'}:${attach.port}${lastErr ? ` (${lastErr.message})` : ''}. Inicie-o com --inspect=${attach.port}.`);
    }
    const timer = new Promise((r) => setTimeout(() => r('timeout'), 20000));
    const url = await Promise.race([wsUrlPromise, timer]);
    if (url === 'timeout') throw new Error('O processo não abriu o inspector do Node a tempo.');
    return url;
  }

  async function connectInspector() {
    const url = await resolveWsUrl();
    if (!url || terminated) return;
    cdp = await connect(url);
    cdp.onClose(() => {
      if (mode === 'attach') {
        output('info', '\nDesconectado do processo.\n');
        finish({});
      }
    });
    cdp.on('Debugger.scriptParsed', onScriptParsed);
    cdp.on('Debugger.paused', (p) => { onPaused(p).catch((e) => output('error', `Erro ao pausar: ${e.message}\n`)); });
    cdp.on('Debugger.resumed', () => {
      if (terminated) return;
      pausedFrames = [];
      setState('running');
      emit('resumed', {});
    });
    cdp.on('Debugger.breakpointResolved', ({ breakpointId, location }) => onResolved(breakpointId, location));
    cdp.on('Runtime.executionContextDestroyed', () => {
      // Fim do programa com o depurador ligado: o Node espera desconectar para sair.
      if (mode === 'launch') cdp.close();
    });
    if (mode === 'attach') {
      cdp.on('Runtime.consoleAPICalled', ({ type, args }) => {
        const text = (args || []).map((a) => (a.type === 'string' ? a.value : toVariable('', a).value)).join(' ');
        output(type === 'error' || type === 'warning' ? 'stderr' : 'stdout', `${text}\n`);
      });
    }
    cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
      if (mode !== 'attach') return;
      const d = exceptionDetails || {};
      output('stderr', `${d.exception?.description || d.text || 'Exceção'}\n`);
    });

    await cdp.send('Runtime.enable');
    await cdp.send('Debugger.enable', { maxScriptsCacheSize: 100_000_000 });
    await cdp.send('Debugger.setPauseOnExceptions', { state: exceptionMode });
    await cdp.send('Debugger.setInstrumentationBreakpoint', { instrumentation: 'beforeScriptWithSourceMapExecution' }).catch(() => {});
    for (const file of bpTable.keys()) await applyBreakpoints(file);
    await cdp.send('Runtime.runIfWaitingForDebugger');
    if (state === 'starting') setState('running');
  }

  function onScriptParsed(p) {
    if (!p.url || p.url.startsWith('node:')) return;
    const entry = { url: p.url, path: toPath(p.url), sourceMapURL: p.sourceMapURL || '', map: null, mapped: false };
    scripts.set(p.scriptId, entry);
  }

  function mapFor(scriptId) {
    const s = scripts.get(scriptId);
    if (!s || !s.sourceMapURL) return Promise.resolve(null);
    if (!s.map) {
      s.map = loadSourceMap(s.url, s.sourceMapURL, { readFile }).catch(() => null);
    }
    return s.map;
  }

  /** Breakpoints das fontes originais deste script (via source map). */
  async function applyMappedFor(scriptId) {
    const s = scripts.get(scriptId);
    const map = await mapFor(scriptId);
    if (!s || !map) return;
    for (const file of bpTable.keys()) {
      if (!map.sources.some((src) => samePath(src, file))) continue;
      await applyBreakpoints(file);
    }
  }

  function directAllowed(file) {
    if (languageOf(file) !== 'typescript') return true;
    // Node remove os tipos sem mudar posições: a URL do .ts aponta para as mesmas linhas.
    return tsRuntime === 'native' || tsRuntime === 'native-flag';
  }

  async function applyBreakpoints(file) {
    if (!cdp || cdp.closed) return;
    const old = cdpIds.get(file) || [];
    cdpIds.set(file, []);
    for (const o of old) await cdp.send('Debugger.removeBreakpoint', { breakpointId: o.cdpId }).catch(() => {});
    const list = (bpTable.get(file) || []).filter((b) => b.enabled !== false);
    const ids = [];
    for (const bp of list) {
      verified.set(bp.id, null);
      const condition = conditionFor(bp);
      if (directAllowed(file)) {
        try {
          const r = await cdp.send('Debugger.setBreakpointByUrl', {
            urlRegex: urlRegexFor(file), lineNumber: bp.line - 1, columnNumber: 0, condition,
          });
          ids.push({ bpId: bp.id, cdpId: r.breakpointId, via: 'url' });
          if (r.locations?.length) verified.set(bp.id, r.locations[0].lineNumber + 1);
        } catch (e) {
          if (!/already exists/i.test(e.message)) output('error', `Ponto de interrupção inválido em ${path.basename(file)}:${bp.line}: ${e.message}\n`);
        }
      }
      for (const [scriptId, s] of scripts) {
        if (!s.sourceMapURL) continue;
        const map = await mapFor(scriptId);
        if (!map || !map.sources.some((src) => samePath(src, file))) continue;
        const gen = map.generatedFor(file, bp.line - 1);
        for (const g of gen) {
          try {
            const r = await cdp.send('Debugger.setBreakpointByUrl', { url: s.url, lineNumber: g.line, columnNumber: g.column, condition });
            ids.push({ bpId: bp.id, cdpId: r.breakpointId, via: 'map', scriptUrl: s.url });
            if (r.locations?.length) verified.set(bp.id, bp.line);
          } catch (e) {
            if (!/already exists/i.test(e.message)) output('error', `Ponto de interrupção (source map) inválido: ${e.message}\n`);
          }
        }
      }
    }
    cdpIds.set(file, ids);
    emitBreakpoints();
  }

  function onResolved(cdpId, location) {
    for (const ids of cdpIds.values()) {
      const hit = ids.find((x) => x.cdpId === cdpId);
      if (!hit) continue;
      if (hit.via === 'url') verified.set(hit.bpId, location.lineNumber + 1);
      else if (!verified.get(hit.bpId)) verified.set(hit.bpId, true);
      emitBreakpoints();
      return;
    }
  }

  function emitBreakpoints() {
    const out = {};
    for (const [file, list] of bpTable) {
      out[file] = list.map((b) => ({ id: b.id, verified: b.enabled !== false && !!verified.get(b.id) }));
    }
    emit('breakpoints', out);
  }

  /** Converte um frame do V8 em posição de fonte (com source map quando há). */
  async function frameLocation(scriptId, lineNumber, columnNumber) {
    const s = scripts.get(scriptId);
    if (!s) return { path: null, line: lineNumber + 1, column: columnNumber + 1, internal: true };
    const map = await mapFor(scriptId);
    if (map) {
      const o = map.originalFor(lineNumber, columnNumber);
      if (o && o.source && path.isAbsolute(o.source)) return { path: o.source, line: o.line + 1, column: o.column + 1, internal: false };
    }
    const internal = !s.path || !path.isAbsolute(s.path);
    return { path: internal ? null : s.path, line: lineNumber + 1, column: columnNumber + 1, internal, url: s.url };
  }

  async function onPaused(p) {
    // Scripts com source map já carregados (ex.: o script de entrada, parado no
    // "Break on start"): registra os pontos das fontes originais antes de seguir.
    for (const [scriptId, s] of scripts) {
      if (s.sourceMapURL && !s.mapped) { s.mapped = true; await applyMappedFor(scriptId); }
    }
    if (p.reason === 'instrumentation') {
      await cdp.send('Debugger.resume').catch(() => {});
      return;
    }
    if (firstPause && (p.reason === 'Break on start' || p.reason === 'break-on-start')) {
      firstPause = false;
      if (!stopOnEntry && !pauseRequested) {
        await cdp.send('Debugger.resume').catch(() => {});
        return;
      }
    }
    firstPause = false;
    const explicitPause = pauseRequested && p.reason === 'other' && !(p.hitBreakpoints && p.hitBreakpoints.length);
    pauseRequested = false;
    pausedFrames = p.callFrames || [];
    const frames = [];
    for (let i = 0; i < pausedFrames.length; i++) {
      const f = pausedFrames[i];
      const loc = await frameLocation(f.location.scriptId, f.location.lineNumber, f.location.columnNumber || 0);
      frames.push({
        id: i,
        name: f.functionName || '(anônima)',
        ...loc,
        scopes: (f.scopeChain || []).map((s) => ({
          label: scopeLabel(s), type: s.type, objectId: s.object?.objectId || null, expensive: s.type === 'global',
        })),
      });
    }
    const reason = explicitPause ? 'pause' : p.reason === 'exception' || p.reason === 'promiseRejection' ? 'exception'
      : (p.hitBreakpoints && p.hitBreakpoints.length) ? 'breakpoint'
        : p.reason === 'Break on start' ? 'entry' : p.reason === 'other' ? 'step' : p.reason;
    const exception = reason === 'exception' && p.data ? toVariable('exceção', p.data).value : null;
    setState('paused');
    emit('paused', { reason, frames, exception, description: p.data?.description || null });
  }

  /* ----------------------------------------------------------------------- */
  /*  API                                                                     */
  /* ----------------------------------------------------------------------- */
  const requireCdp = () => {
    if (!cdp || cdp.closed) throw new Error('A sessão não está conectada ao depurador.');
    return cdp;
  };

  async function getProperties(objectId) {
    const r = await requireCdp().send('Runtime.getProperties', { objectId, ownProperties: true, generatePreview: true });
    const vars = [];
    for (const p of r.result || []) {
      if (vars.length >= MAX_PROPS) break;
      if (p.value) vars.push(toVariable(p.name, p.value));
      else if (p.get || p.set) vars.push({ name: p.name, value: '(…)', type: 'accessor', objectId: null, expandable: false });
    }
    for (const p of r.internalProperties || []) {
      if (p.value) vars.push(toVariable(p.name, p.value));
    }
    return vars;
  }

  async function evaluate(expression, { frameId = null, context = 'repl' } = {}) {
    const c = requireCdp();
    const expr = String(expression ?? '');
    const frame = frameId !== null && frameId !== undefined ? pausedFrames[frameId] : null;
    const common = { expression: expr, generatePreview: true, objectGroup: context, silent: context !== 'repl', includeCommandLineAPI: true };
    const r = frame
      ? await c.send('Debugger.evaluateOnCallFrame', { ...common, callFrameId: frame.callFrameId })
      : await c.send('Runtime.evaluate', { ...common, replMode: true, awaitPromise: false });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      const msg = d.exception?.description?.split('\n')[0] || d.text || 'Erro';
      return { error: msg };
    }
    return { result: toVariable('', r.result) };
  }

  async function completions(text, { frameId = null } = {}) {
    const c = requireCdp();
    const m = /([\w$]+(?:\s*\.\s*[\w$]+)*)\s*(\.)?\s*([\w$]*)$/.exec(String(text || ''));
    if (!m) return [];
    const before = m[1] || '';
    const frame = frameId !== null && frameId !== undefined ? pausedFrames[frameId] : null;
    let objectExpr;
    let prefix;
    if (m[2]) { objectExpr = before; prefix = m[3] || ''; } else {
      const dot = before.lastIndexOf('.');
      if (dot >= 0) { objectExpr = before.slice(0, dot).trim(); prefix = before.slice(dot + 1).trim(); } else { objectExpr = null; prefix = before; }
    }
    const names = new Set();
    const collect = async (expr) => {
      const code = `(() => { const out = []; let o = (${expr}); let d = 0; while (o !== null && o !== undefined && d < 6) { try { out.push(...Object.getOwnPropertyNames(o)); } catch {} o = Object.getPrototypeOf(Object(o)); d++; } return out; })()`;
      const params = { expression: code, returnByValue: true, throwOnSideEffect: true, silent: true };
      const r = frame
        ? await c.send('Debugger.evaluateOnCallFrame', { ...params, callFrameId: frame.callFrameId }).catch(() => null)
        : await c.send('Runtime.evaluate', params).catch(() => null);
      if (r && !r.exceptionDetails && Array.isArray(r.result?.value)) for (const n of r.result.value) names.add(n);
    };
    if (objectExpr) await collect(objectExpr);
    else {
      if (frame) {
        for (const s of frame.scopeChain || []) {
          if (s.type === 'global' || !s.object?.objectId) continue;
          const r = await c.send('Runtime.getProperties', { objectId: s.object.objectId, ownProperties: true }).catch(() => null);
          for (const p of r?.result || []) names.add(p.name);
        }
      }
      await collect('globalThis');
    }
    return [...names]
      .filter((n) => /^[\w$]+$/.test(n) && n.startsWith(prefix) && n !== 'constructor')
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 100)
      .map((n) => ({ label: n, insert: n.slice(prefix.length) }));
  }

  const api = {
    id,
    get state() { return state; },
    get mode() { return mode; },
    get noDebug() { return noDebug; },
    get pid() { return proc?.pid ?? null; },
    on(name, cb) { events.on(name, cb); return () => events.off(name, cb); },

    async start() {
      try {
        if (mode === 'launch') {
          spawnProgram();
          if (noDebug) { setState('running'); return; }
        }
        await connectInspector();
        if (mode === 'attach') output('info', `Anexado a ${attach.address || '127.0.0.1'}:${attach.port}.\n`);
      } catch (e) {
        output('error', `${e.message}\n`);
        await api.stop();
        finish({});
        throw e;
      }
    },

    async setBreakpoints(file, list) {
      bpTable.set(file, Array.isArray(list) ? list : []);
      if (!list || !list.length) bpTable.delete(file);
      if (cdp && !cdp.closed) {
        if (!bpTable.has(file)) {
          const old = cdpIds.get(file) || [];
          cdpIds.delete(file);
          for (const o of old) await cdp.send('Debugger.removeBreakpoint', { breakpointId: o.cdpId }).catch(() => {});
          emitBreakpoints();
        } else await applyBreakpoints(file);
      }
    },

    async setExceptionMode(m) {
      exceptionMode = ['none', 'uncaught', 'all'].includes(m) ? m : 'none';
      if (cdp && !cdp.closed) await cdp.send('Debugger.setPauseOnExceptions', { state: exceptionMode });
    },

    continue: () => requireCdp().send('Debugger.resume'),
    pause: () => { pauseRequested = true; return requireCdp().send('Debugger.pause'); },
    stepOver: () => requireCdp().send('Debugger.stepOver'),
    stepInto: () => requireCdp().send('Debugger.stepInto', { breakOnAsyncCall: true }),
    stepOut: () => requireCdp().send('Debugger.stepOut'),
    getProperties,
    evaluate,
    completions,

    async stop() {
      if (terminated) return;
      if (mode === 'attach') {
        try { await cdp?.send('Debugger.disable'); } catch { /* ignora */ }
        cdp?.close();
        finish({});
        return;
      }
      try { cdp?.close(); } catch { /* ignora */ }
      if (proc) {
        proc.kill();
        await Promise.race([proc.exited, new Promise((r) => setTimeout(r, 4000))]);
      }
      finish({});
    },
  };
  return api;
}

module.exports = { createNodeSession };

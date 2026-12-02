'use strict';

/**
 * Processo do programa depurado/executado: spawn sem shell, saída em linhas para o
 * Console de Depuração e encerramento da árvore de processos (npm → node).
 *
 *   const run = startProcess({ command, args, cwd, env }, { onOutput, onExit, filterStderr })
 *   run.pid · run.kill() · run.exited (Promise<{ code, signal }>)
 */

const { spawn: nodeSpawn, execFile } = require('node:child_process');

/** Linhas que o inspector do Node imprime no stderr (não são do programa). */
const INSPECTOR_NOISE = [
  /^Debugger listening on ws:\/\//,
  /^For help, see: https:\/\/nodejs\.org/,
  /^Debugger attached\.$/,
  /^Waiting for the debugger to disconnect\.\.\.$/,
  /^Debugger ending on ws:\/\//,
];

const isInspectorNoise = (line) => INSPECTOR_NOISE.some((re) => re.test(line.replace(/\r$/, '')));

/**
 * Divide um fluxo em linhas; trecho sem \n é entregue depois de `flushMs` (prompts,
 * process.stdout.write sem quebra). onLine(textoComQuebra).
 */
function createLineSplitter(onLine, { flushMs = 60 } = {}) {
  let buf = '';
  let timer = null;
  const flush = () => {
    timer = null;
    if (buf) { const b = buf; buf = ''; onLine(b); }
  };
  return {
    push(chunk) {
      buf += String(chunk);
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i + 1);
        buf = buf.slice(i + 1);
        onLine(line);
      }
      if (timer) clearTimeout(timer);
      timer = buf ? setTimeout(flush, flushMs) : null;
    },
    end() {
      if (timer) clearTimeout(timer);
      flush();
    },
  };
}

/** Mata o processo e os filhos (grupo no POSIX; taskkill /T no Windows). */
function killTree(child, { platform = process.platform, signal = 'SIGTERM' } = {}) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  if (platform === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    try { child.kill(signal); } catch { /* já saiu */ }
  }
}

function startProcess(spec, {
  onOutput = () => {}, onExit = () => {}, onStderrLine = null, filterStderr = false,
  spawn = nodeSpawn, platform = process.platform,
} = {}) {
  const { command, args = [], cwd, env } = spec;
  const fullEnv = { ...process.env };
  delete fullEnv.ELECTRON_RUN_AS_NODE;
  delete fullEnv.NODE_OPTIONS;
  for (const [k, v] of Object.entries(env || {})) {
    if (v === null || v === undefined) delete fullEnv[k];
    else fullEnv[k] = String(v);
  }
  if (env && typeof env.NODE_OPTIONS === 'string') fullEnv.NODE_OPTIONS = env.NODE_OPTIONS;
  // Cores no Console de Depuração (o console não interpreta ANSI): desliga.
  fullEnv.NO_COLOR = fullEnv.NO_COLOR ?? '1';
  fullEnv.FORCE_COLOR = '0';

  let child;
  let exitedResolve;
  const exited = new Promise((r) => { exitedResolve = r; });
  try {
    child = spawn(command, args, {
      cwd: cwd || undefined,
      env: fullEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: platform !== 'win32',
      // npm/yarn no Windows são .cmd: precisam do shell.
      shell: platform === 'win32' && /\.(cmd|bat)$/i.test(command),
    });
  } catch (e) {
    queueMicrotask(() => { onExit({ code: null, signal: null, error: e }); exitedResolve({ code: null, error: e }); });
    return { pid: null, kill() {}, exited, child: null };
  }

  const out = createLineSplitter((t) => onOutput({ category: 'stdout', text: t }));
  const err = createLineSplitter((t) => {
    if (onStderrLine) onStderrLine(t);
    if (filterStderr && isInspectorNoise(t.replace(/\n$/, ''))) return;
    onOutput({ category: 'stderr', text: t });
  });
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', (d) => out.push(d));
  child.stderr?.on('data', (d) => err.push(d));

  let done = false;
  const finish = (info) => {
    if (done) return;
    done = true;
    out.end();
    err.end();
    onExit(info);
    exitedResolve(info);
  };
  child.on('error', (e) => finish({ code: null, signal: null, error: e }));
  child.on('close', (code, signal) => finish({ code, signal }));

  let killTimer = null;
  return {
    pid: child.pid,
    child,
    exited,
    kill() {
      killTree(child, { platform });
      if (!killTimer) {
        killTimer = setTimeout(() => killTree(child, { platform, signal: 'SIGKILL' }), 2500);
        killTimer.unref?.();
        exited.then(() => clearTimeout(killTimer));
      }
    },
  };
}

module.exports = { startProcess, createLineSplitter, isInspectorNoise, killTree };

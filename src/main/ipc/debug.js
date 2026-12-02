'use strict';

/**
 * IPC do depurador (window.agzos.debug) — Executar e Depurar.
 *
 * Canais (invoke):
 *   debug:configs()                         → { root, file, source, configurations, error }
 *   debug:start({ configIndex?, file?, noDebug?, breakpoints?, exceptionMode? })
 *       → { ok, sessionId, name } | { needsTrust: { file, sha256, preview } }
 *   debug:trust({ file, sha256 })           → confia no launch.json da pasta da janela
 *   debug:stop() · debug:command(cmd)       → continue | pause | stepOver | stepInto | stepOut
 *   debug:setBreakpoints(file, list) · debug:setExceptionMode(mode)
 *   debug:variables(objectId) · debug:evaluate(expr, { frameId, context }) · debug:completions(text, { frameId })
 *   debug:detect() → runtimes instalados · debug:loadBreakpoints() · debug:saveBreakpoints(list)
 * Evento main → renderer: 'debug:event' { sessionId, type, ... } (output, paused, resumed,
 *   state, breakpoints, terminated).
 *
 * Segurança: só inicia por pedido do renderer (ação do usuário). A configuração vem do
 * launch.json da pasta aberta NA JANELA (getWindowRoot) e só executa depois que o usuário
 * confia naquele arquivo (raiz + caminho + sha256; mudou → pergunta de novo). Sem
 * configuração, executa o arquivo ativo, que precisa estar liberado no guard da janela.
 * O inspector escuta só em 127.0.0.1 com porta aleatória.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { guardResolver } = require('../lib/window-guards');
const {
  parseLaunchFile, launchFileCandidates, resolveConfig, defaultConfigForFile, buildNodeCommand, buildPythonCommand,
  tsRuntimeFor, languageOf,
} = require('../debug/launch-config');
const { createNodeSession } = require('../debug/node-session');
const { createDebugStore } = require('../debug/store');
const detect = require('../debug/detect');

const COMMANDS = new Set(['continue', 'pause', 'stepOver', 'stepInto', 'stepOut']);
const isRemoteRoot = (root) => typeof root === 'string' && /^[a-z][a-z0-9+.-]*:\/\//i.test(root);

function register(ipcMain, {
  guard, guardFor, getWindowRoot, userDataDir, createSession = createNodeSession, detector = detect,
} = {}) {
  const guardOf = guardResolver({ guard, guardFor });
  const store = createDebugStore({ dir: path.join(userDataDir || os.tmpdir(), 'debug') });
  const sessions = new Map(); // webContents.id → { session, sender }
  let seq = 0;

  const rootOf = (sender) => {
    const r = typeof getWindowRoot === 'function' ? getWindowRoot(sender) : null;
    return typeof r === 'string' && r ? r : null;
  };

  function send(sender, payload) {
    try { if (!sender.isDestroyed?.()) sender.send('debug:event', payload); } catch { /* janela fechando */ }
  }

  /** launch.json da raiz: primeiro .agzos, depois .vscode. */
  function readLaunch(root) {
    if (!root || isRemoteRoot(root)) return { file: null, text: null, source: null };
    for (const file of launchFileCandidates(root)) {
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
      return { file, text, source: file.includes(`${path.sep}.vscode${path.sep}`) ? 'vscode' : 'agzos' };
    }
    return { file: null, text: null, source: null };
  }

  function current(sender) {
    const e = sessions.get(sender.id);
    if (!e) throw new Error('Nenhuma sessão de depuração ativa.');
    return e.session;
  }

  async function stopFor(id) {
    const e = sessions.get(id);
    if (!e) return;
    sessions.delete(id);
    await e.session.stop().catch(() => {});
  }

  ipcMain.handle('debug:configs', (event) => {
    const root = rootOf(event.sender);
    const { file, text, source } = readLaunch(root);
    if (!file) return { root, file: null, source: null, configurations: [], error: null };
    const { configurations, error } = parseLaunchFile(text);
    return {
      root, file, source, error,
      configurations: configurations.map((c, index) => ({
        index, name: c.name, type: c.type, kind: c.kind, request: c.request, problem: c.problem,
      })),
    };
  });

  ipcMain.handle('debug:trust', (event, payload = {}) => {
    const root = rootOf(event.sender);
    if (!root) throw new Error('Abra uma pasta primeiro.');
    const { file, text } = readLaunch(root);
    if (!file || file !== payload.file) throw new Error('Arquivo de configuração inválido.');
    const hash = store.sha256(text);
    if (hash !== payload.sha256) throw new Error('O launch.json mudou; revise de novo.');
    store.trust(root, file, hash);
    return { ok: true };
  });

  ipcMain.handle('debug:start', async (event, req = {}) => {
    const sender = event.sender;
    const root = rootOf(sender);
    if (isRemoteRoot(root)) throw new Error('A depuração funciona só em pastas locais (não em pastas remotas SSH).');
    const g = guardOf(sender);
    let activeFile = typeof req.file === 'string' && req.file && !req.file.includes('\0') && path.isAbsolute(req.file) && g.isAllowed(req.file) ? req.file : '';
    if (activeFile) activeFile = g.assertAllowed(activeFile);

    let cfg;
    if (Number.isInteger(req.configIndex) && req.configIndex >= 0) {
      const { file, text } = readLaunch(root);
      if (!file) throw new Error('Nenhum launch.json encontrado na pasta aberta.');
      const hash = store.sha256(text);
      if (!store.isTrusted(root, file, hash)) {
        return { needsTrust: { file, sha256: hash, preview: text.slice(0, 6000), relPath: path.relative(root, file) } };
      }
      const { configurations, error } = parseLaunchFile(text);
      if (error) throw new Error(`launch.json: ${error}`);
      cfg = configurations[req.configIndex];
      if (!cfg) throw new Error('Configuração não encontrada no launch.json.');
    } else {
      if (!activeFile) throw new Error('Abra (e salve) um arquivo para executar ou depurar.');
      cfg = defaultConfigForFile(activeFile);
      if (!cfg) throw new Error('Não sei depurar este tipo de arquivo. Suportados: JavaScript, TypeScript (Node.js) e Python (executar).');
    }

    const resolved = resolveConfig(cfg, {
      workspaceFolder: root || '', file: activeFile, env: process.env, userHome: os.homedir(), platform: process.platform,
    });
    let noDebug = !!req.noDebug;
    const notes = [];
    let spawnSpec = null;
    let tsRuntime = null;

    if (resolved.kind === 'python') {
      if (!noDebug) notes.push('A depuração de Python (debugpy) ainda não está integrada: executando sem depuração. Veja Executar › Instalar Depuradores Adicionais…');
      noDebug = true;
      const py = await detector.pythonInfo();
      if (!py.installed && !resolved.runtimeExecutable) throw new Error('Python não encontrado. Veja Executar › Instalar Depuradores Adicionais…');
      const built = buildPythonCommand(resolved, { pythonPath: py.path || 'python3' });
      spawnSpec = { ...built, cwd: resolved.cwd };
    } else if (resolved.request === 'launch') {
      const node = await detector.nodeInfo();
      const runtime = resolved.runtimeExecutable;
      let command = runtime;
      if (!runtime) {
        if (!node.installed) throw new Error('Node.js não encontrado no PATH. Veja Executar › Instalar Depuradores Adicionais…');
      } else if (!path.isAbsolute(runtime)) {
        command = detector.findExecutable(runtime) || runtime;
      }
      if (languageOf(resolved.program) === 'typescript') {
        const tools = detector.projectTsTools(root || resolved.cwd);
        tsRuntime = tsRuntimeFor({ hasTsx: tools.tsx, hasTsNode: tools.tsNode, nodeVersion: node.version });
      }
      const built = buildNodeCommand({ ...resolved, runtimeExecutable: command }, {
        debug: !noDebug, nodePath: node.path || 'node', bootloaderPath: noDebug ? '' : store.bootloaderPath(), tsRuntime,
      });
      tsRuntime = built.tsRuntime;
      spawnSpec = { command: built.command, args: built.args, env: built.env, cwd: resolved.cwd };
      if (resolved.console !== 'internalConsole') notes.push(`"console": "${resolved.console}" ainda não é suportado; a saída vai para o Console de Depuração.`);
    } else if (noDebug) {
      throw new Error('"Executar Sem Depuração" não se aplica a configurações de anexar (attach).');
    }

    if (resolved.cwd && !isRemoteRoot(resolved.cwd)) {
      try {
        if (!fs.statSync(resolved.cwd).isDirectory()) throw new Error();
      } catch {
        throw new Error(`Pasta de trabalho (cwd) não existe: ${resolved.cwd}`);
      }
    }

    await stopFor(sender.id);
    const sessionId = `dbg-${Date.now().toString(36)}-${++seq}`;
    const bpMap = new Map();
    for (const [file, list] of Object.entries(req.breakpoints && typeof req.breakpoints === 'object' ? req.breakpoints : {})) {
      if (typeof file === 'string' && path.isAbsolute(file) && Array.isArray(list)) bpMap.set(file, list.filter((b) => b && Number.isInteger(b.line)));
    }
    const session = createSession({
      id: sessionId,
      mode: resolved.request,
      noDebug,
      spawnSpec,
      attach: resolved.request === 'attach' ? { address: resolved.address, port: resolved.port } : null,
      tsRuntime,
      stopOnEntry: resolved.stopOnEntry,
      breakpoints: bpMap,
      exceptionMode: req.exceptionMode,
    });
    sessions.set(sender.id, { session, sender });
    const forward = (type) => (payload) => send(sender, { sessionId, type, ...payload });
    for (const type of ['output', 'paused', 'resumed', 'state', 'breakpoints']) session.on(type, forward(type));
    session.on('terminated', (payload) => {
      if (sessions.get(sender.id)?.session === session) sessions.delete(sender.id);
      send(sender, { sessionId, type: 'terminated', ...payload });
    });
    if (typeof sender.once === 'function' && !sender.__agzosDebugHook) {
      sender.__agzosDebugHook = true;
      sender.once('destroyed', () => { stopFor(sender.id); });
    }
    send(sender, { sessionId, type: 'started', name: resolved.name, noDebug, kind: resolved.kind, request: resolved.request });
    const cmdLine = spawnSpec ? `${[spawnSpec.command, ...spawnSpec.args].map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}\n` : '';
    if (cmdLine) send(sender, { sessionId, type: 'output', category: 'info', text: cmdLine });
    for (const n of notes) send(sender, { sessionId, type: 'output', category: 'info', text: `${n}\n` });
    try {
      await session.start();
    } catch (e) {
      return { ok: false, sessionId, error: e.message };
    }
    return { ok: true, sessionId, name: resolved.name, noDebug };
  });

  ipcMain.handle('debug:stop', (event) => stopFor(event.sender.id));

  ipcMain.handle('debug:command', async (event, cmd) => {
    if (!COMMANDS.has(cmd)) throw new Error(`Comando inválido: ${cmd}`);
    await current(event.sender)[cmd]();
    return true;
  });

  ipcMain.handle('debug:setBreakpoints', async (event, file, list) => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) return false;
    const e = sessions.get(event.sender.id);
    if (e) await e.session.setBreakpoints(file, Array.isArray(list) ? list.filter((b) => b && Number.isInteger(b.line)) : []);
    return true;
  });

  ipcMain.handle('debug:setExceptionMode', async (event, mode) => {
    const e = sessions.get(event.sender.id);
    if (e) await e.session.setExceptionMode(mode);
    return true;
  });

  ipcMain.handle('debug:variables', (event, objectId) => {
    if (typeof objectId !== 'string' || !objectId) return [];
    return current(event.sender).getProperties(objectId);
  });

  ipcMain.handle('debug:evaluate', (event, expr, opts = {}) => {
    if (typeof expr !== 'string' || expr.length > 100_000) throw new Error('Expressão inválida.');
    const ctx = ['repl', 'watch', 'hover'].includes(opts?.context) ? opts.context : 'repl';
    return current(event.sender).evaluate(expr, { frameId: Number.isInteger(opts?.frameId) ? opts.frameId : null, context: ctx });
  });

  ipcMain.handle('debug:completions', (event, text, opts = {}) => {
    if (typeof text !== 'string' || text.length > 10_000) return [];
    const e = sessions.get(event.sender.id);
    if (!e || e.session.noDebug) return [];
    return e.session.completions(text, { frameId: Number.isInteger(opts?.frameId) ? opts.frameId : null });
  });

  ipcMain.handle('debug:detect', (event) => {
    detector.clearCache?.();
    const root = rootOf(event.sender);
    return detector.detectAll({ root: isRemoteRoot(root) ? null : root });
  });

  ipcMain.handle('debug:loadBreakpoints', (event) => {
    const root = rootOf(event.sender);
    return root ? store.loadBreakpoints(root) : [];
  });

  ipcMain.handle('debug:saveBreakpoints', (event, list) => {
    const root = rootOf(event.sender);
    if (!root) return [];
    return store.saveBreakpoints(root, list);
  });

  return {
    stopAll: () => Promise.all([...sessions.keys()].map((id) => stopFor(id))),
    _sessions: sessions,
  };
}

module.exports = { register };

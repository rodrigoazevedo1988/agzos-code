/**
 * Executar e Depurar — controlador do renderer.
 *
 * Liga o main (window.agzos.debug) à interface: visualização lateral (debug-view.js),
 * Console de Depuração (debug-console.js), margem do editor (debug-editor.js), barra
 * flutuante, atalhos (F5, Ctrl+F5, Shift+F5, Ctrl+Shift+F5, F6, F9, F10, F11, Shift+F11,
 * Ctrl+Shift+D) e os comandos do menu Executar / paleta.
 *
 * Os atalhos são ouvidos em `window` na fase de captura: rodam antes do app.js
 * (document), então F11 vira "Intervir" só com a sessão pausada (senão: tela cheia).
 */

import { registerCommands, showPicker } from './command-palette.js';
import { toast } from './toast.js';
import {
  createBreakpointStore, parseDebugKey, LAUNCH_TEMPLATES, launchFileContent, insertConfiguration,
} from './debug-model.js';

const State = window.AgzosState;
const api = () => window.agzos?.debug;
const editorMod = () => import('./editor.js');
const terminalMod = () => import('./terminal.js');

/* -------------------------------------------------------------------------- */
/*  Estado                                                                     */
/* -------------------------------------------------------------------------- */
const listeners = new Set();
const state = {
  session: null, // { id, name, noDebug, state, kind, request }
  paused: null, // { reason, frames, exception, description }
  frameIndex: 0,
  verified: new Map(), // bp.id → bool
  configs: { file: null, source: null, configurations: [], error: null },
  selected: undefined, // índice da configuração, null (arquivo ativo) ou undefined (padrão)
  watches: [],
  exceptionMode: 'none',
  lastStart: null,
};

function emit(what) {
  for (const cb of listeners) {
    try { cb(what, state); } catch (e) { console.error('[Depurar]', e); }
  }
}

/** Assina mudanças: cb(what, state). what: session | paused | breakpoints | configs | watches | output. */
export function onDebugChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getDebugState() { return state; }
export const isActive = () => !!state.session && state.session.state !== 'terminated';
export const isPaused = () => isActive() && !!state.paused;

let saveTimer = null;
export const breakpoints = createBreakpointStore({
  platform: window.AgzosState?.platform || 'linux',
  onChange: () => {
    emit('breakpoints');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistBreakpoints, 250);
    syncBreakpointsToSession();
  },
});

let loadingBreakpoints = false;
async function persistBreakpoints() {
  if (loadingBreakpoints || !State.workspaceRoot) return;
  try { await api()?.saveBreakpoints(breakpoints.all()); } catch (e) { console.warn('[Depurar] salvar pontos', e); }
}

const lastSent = new Map(); // arquivo → JSON enviado
function syncBreakpointsToSession() {
  if (!isActive() || state.session.noDebug) return;
  const now = breakpoints.forSession();
  const files = new Set([...Object.keys(now), ...lastSent.keys()]);
  for (const file of files) {
    const list = now[file] || [];
    const json = JSON.stringify(list);
    if (lastSent.get(file) === json) continue;
    if (list.length) lastSent.set(file, json); else lastSent.delete(file);
    api().setBreakpoints(file, list).catch((e) => console.warn('[Depurar] setBreakpoints', e));
  }
}

async function loadWorkspaceBreakpoints() {
  loadingBreakpoints = true;
  try {
    const list = State.workspaceRoot ? await api()?.loadBreakpoints() : [];
    breakpoints.replace(list || []);
  } catch {
    breakpoints.replace([]);
  } finally {
    loadingBreakpoints = false;
  }
  state.watches = readLocal('watches') || [];
  const pref = readLocal('config');
  state.selected = pref === 'file' ? null : Number.isInteger(pref) ? pref : undefined;
  emit('watches');
  await refreshConfigs();
}

const localKey = (k) => `agzos.debug.${k}:${State.workspaceRoot || ''}`;
function readLocal(k) {
  try { return JSON.parse(localStorage.getItem(localKey(k)) ?? 'null'); } catch { return null; }
}
function writeLocal(k, v) {
  try { localStorage.setItem(localKey(k), JSON.stringify(v)); } catch { /* sem storage */ }
}

/* -------------------------------------------------------------------------- */
/*  Configurações                                                              */
/* -------------------------------------------------------------------------- */
export async function refreshConfigs() {
  try {
    state.configs = (await api()?.configs()) || state.configs;
  } catch (e) {
    state.configs = { file: null, configurations: [], error: e.message };
  }
  const n = state.configs.configurations.length;
  // undefined = sem escolha salva: a primeira configuração (ou o arquivo ativo).
  if (state.selected === undefined || (state.selected !== null && !(state.selected < n))) state.selected = n ? 0 : null;
  emit('configs');
}

export function selectConfiguration(index) {
  state.selected = Number.isInteger(index) ? index : null;
  writeLocal('config', state.selected === null ? 'file' : state.selected);
  emit('configs');
}

function selectedLabel() {
  if (state.selected === null) return 'Arquivo ativo';
  return state.configs.configurations[state.selected]?.name || 'Arquivo ativo';
}

function sepOf(root) { return /\\/.test(root) && !/\//.test(root) ? '\\' : '/'; }

async function launchPath() {
  const root = State.workspaceRoot;
  if (!root) return null;
  await refreshConfigs();
  if (state.configs.file) return state.configs.file;
  const s = sepOf(root);
  return `${root.replace(/[\\/]+$/, '')}${s}.agzos${s}launch.json`;
}

async function openConfigurations() {
  const root = State.workspaceRoot;
  if (!root) { toast('Abra uma pasta para criar as configurações de depuração.', 'error'); return; }
  if (/^[a-z]+:\/\//i.test(root)) { toast('A depuração funciona só em pastas locais.', 'error'); return; }
  const file = await launchPath();
  if (!(await window.agzos.fs.exists(file))) {
    await window.agzos.fs.mkdir(file.slice(0, file.lastIndexOf(sepOf(root))));
    await window.agzos.fs.writeFile(file, launchFileContent());
    toast('Criado .agzos/launch.json com um modelo comentado.', 'success', 2500);
    (await import('./file-tree.js')).refreshTree?.();
  }
  await (await editorMod()).openFile(file);
  await refreshConfigs();
}

async function addConfiguration() {
  const root = State.workspaceRoot;
  if (!root) { toast('Abra uma pasta para adicionar configurações.', 'error'); return; }
  showPicker({
    placeholder: 'Escolha um modelo de configuração',
    items: LAUNCH_TEMPLATES.map((t) => ({ label: t.label, hint: t.hint, run: () => insertTemplate(t) })),
  });
}

async function insertTemplate(t) {
  const file = await launchPath();
  if (!file) return;
  if (State.files.get(file)?.dirty) { toast('Salve o launch.json antes de adicionar uma configuração.', 'error'); return; }
  let text = '';
  if (await window.agzos.fs.exists(file)) text = (await window.agzos.fs.readFile(file)).content;
  else await window.agzos.fs.mkdir(file.slice(0, file.lastIndexOf(sepOf(State.workspaceRoot))));
  let res;
  try { res = insertConfiguration(text, t.config); } catch (e) { toast(e.message, 'error', 5000); return; }
  await window.agzos.fs.writeFile(file, res.text);
  const m = await editorMod();
  if (State.files.has(file)) await m.handleExternalChange?.(file, { force: true });
  await m.openFile(file);
  revealLine(res.line);
  await refreshConfigs();
  const idx = state.configs.configurations.findIndex((c) => c.name === t.config.name);
  if (idx >= 0) selectConfiguration(idx);
  toast(`Configuração "${t.config.name}" adicionada.`, 'success', 2000);
}

async function revealLine(line, column = 1) {
  const editor = (await editorMod()).getActiveEditor();
  if (!editor || !line) return;
  editor.revealLineInCenterIfOutsideViewport?.(line);
  editor.setPosition({ lineNumber: line, column });
}

/* -------------------------------------------------------------------------- */
/*  Sessão                                                                     */
/* -------------------------------------------------------------------------- */
async function saveDirtyFiles() {
  const m = await editorMod();
  for (const [p, f] of State.files) {
    if (f.dirty && !m.isUntitled(p)) await m.saveFile(p);
  }
}

async function confirmTrust(info) {
  const { openGitDialog } = await import('./git-dialog.js');
  return openGitDialog({
    id: 'debug-trust-dialog',
    title: 'Confiar nesta configuração de depuração?',
    icon: 'shield-alert',
    description: 'O launch.json vem da pasta aberta e pode executar programas no seu computador. '
      + 'Revise o conteúdo; a confiança vale até o arquivo mudar.',
    fields: [
      { name: 'path', label: 'Arquivo', value: info.relPath || info.file },
      { name: 'content', label: 'Conteúdo', type: 'textarea', rows: 12, value: info.preview },
    ],
    submitLabel: 'Confiar e Iniciar',
    onOpen: (ctl) => {
      for (const n of ['path', 'content']) { const f = ctl.field(n); if (f) f.readOnly = true; }
    },
    onSubmit: async () => {
      await api().trust({ file: info.file, sha256: info.sha256 });
      return true;
    },
  });
}

/** Inicia (F5) ou executa sem depuração (Ctrl+F5). */
export async function startDebugging({ noDebug = false } = {}) {
  if (!api()) return;
  if (isActive()) {
    if (!noDebug && isPaused()) { await command('continue'); return; }
    if (!noDebug) { toast('Já há uma sessão em execução. Use Reiniciar (Ctrl+Shift+F5) ou Parar (Shift+F5).', 'info', 3000); return; }
  }
  const m = await editorMod();
  await saveDirtyFiles();
  await refreshConfigs();
  const active = State.activePath && !m.isUntitled(State.activePath) && !State.files.get(State.activePath)?.viewer ? State.activePath : null;
  const configIndex = Number.isInteger(state.selected) ? state.selected : null;
  if (configIndex === null && !active) {
    toast(State.workspaceRoot
      ? 'Abra um arquivo .js, .ts ou .py, ou crie uma configuração (Executar › Adicionar Configuração…).'
      : 'Abra um arquivo para executar ou depurar.', 'info', 5000);
    return;
  }
  const req = {
    configIndex, file: active, noDebug, breakpoints: noDebug ? {} : breakpoints.forSession(), exceptionMode: state.exceptionMode,
  };
  state.lastStart = { noDebug };
  showConsole({ focus: false });
  let res;
  try {
    res = await api().start(req);
    if (res?.needsTrust) {
      if (!(await confirmTrust(res.needsTrust))) return;
      res = await api().start(req);
    }
  } catch (e) {
    toast(cleanError(e), 'error', 6000);
    consoleApi?.append({ category: 'error', text: `${cleanError(e)}\n` });
    return;
  }
  if (res && !res.ok && res.error) toast(res.error, 'error', 6000);
  if (res?.ok && !noDebug) {
    lastSent.clear();
    for (const [file, list] of Object.entries(req.breakpoints)) lastSent.set(file, JSON.stringify(list));
  }
}

const cleanError = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export async function stopDebugging() {
  if (!isActive()) return;
  await api().stop().catch(() => {});
}

export async function restartDebugging() {
  if (!isActive()) { await startDebugging(); return; }
  const noDebug = !!state.session.noDebug;
  await stopDebugging();
  // O aviso 'terminated' pode chegar depois da resposta do stop.
  if (state.session) state.session.state = 'terminated';
  state.paused = null;
  await startDebugging({ noDebug });
}

export async function command(cmd) {
  if (!isActive() || state.session.noDebug) return;
  if (cmd !== 'pause' && !isPaused()) return;
  try { await api().command(cmd); } catch (e) { toast(cleanError(e), 'error', 3000); }
}

export async function setExceptionMode(mode) {
  state.exceptionMode = mode;
  emit('breakpoints');
  if (isActive()) await api().setExceptionMode(mode).catch(() => {});
}

/** Frame selecionado (Pilha de Chamadas): abre o arquivo na linha. */
export async function selectFrame(index, { reveal = true } = {}) {
  if (!state.paused) return;
  state.frameIndex = index;
  emit('frame');
  const f = state.paused.frames[index];
  if (reveal && f?.path) {
    const m = await editorMod();
    await m.openFile(f.path);
    await revealLine(f.line, f.column || 1);
  }
  refreshEditor();
  evaluateWatches();
}

export function currentFrameId() {
  return isPaused() ? state.frameIndex : null;
}

export async function evaluate(expr, context = 'repl') {
  if (!isActive() || state.session.noDebug) throw new Error('Nenhuma sessão de depuração ativa.');
  return api().evaluate(expr, { frameId: currentFrameId(), context });
}

export async function loadVariables(objectId) {
  return api().variables(objectId);
}

export async function completions(text) {
  if (!isActive() || state.session.noDebug) return [];
  return api().completions(text, { frameId: currentFrameId() }).catch(() => []);
}

/* -------------------------------------------------------------------------- */
/*  Inspeção (watch)                                                           */
/* -------------------------------------------------------------------------- */
export const watchResults = new Map(); // expr → { result } | { error }

export function addWatch(expr) {
  const e = String(expr || '').trim();
  if (!e || state.watches.includes(e)) return;
  state.watches.push(e);
  writeLocal('watches', state.watches);
  emit('watches');
  evaluateWatches();
}

export function removeWatch(expr) {
  state.watches = state.watches.filter((w) => w !== expr);
  watchResults.delete(expr);
  writeLocal('watches', state.watches);
  emit('watches');
}

let watchSeq = 0;
async function evaluateWatches() {
  const my = ++watchSeq;
  if (!isPaused()) { watchResults.clear(); emit('watches'); return; }
  for (const w of state.watches) {
    let r;
    try { r = await evaluate(w, 'watch'); } catch (e) { r = { error: cleanError(e) }; }
    if (my !== watchSeq) return;
    watchResults.set(w, r);
  }
  emit('watches');
}

/* -------------------------------------------------------------------------- */
/*  Eventos do main                                                            */
/* -------------------------------------------------------------------------- */
let consoleApi = null;
let editorApi = null;

function refreshEditor() { editorApi?.refreshDebugDecorations(); }

function currentLocation() {
  if (!state.paused) return null;
  const f = state.paused.frames[state.frameIndex];
  return f?.path ? { path: f.path, line: f.line, top: state.frameIndex === 0 } : null;
}

function onEvent(ev) {
  if (!ev || typeof ev !== 'object') return;
  if (ev.type === 'started') {
    state.session = { id: ev.sessionId, name: ev.name, noDebug: !!ev.noDebug, kind: ev.kind, request: ev.request, state: 'starting' };
    state.paused = null;
    state.verified.clear();
    consoleApi?.startSession(ev);
    emit('session');
    if (!ev.noDebug) showView({ focus: false });
    return;
  }
  if (!state.session || ev.sessionId !== state.session.id) {
    if (ev.type === 'output') consoleApi?.append(ev); // saída final de sessão anterior
    return;
  }
  switch (ev.type) {
    case 'output':
      consoleApi?.append(ev);
      break;
    case 'state':
      state.session.state = ev.state;
      emit('session');
      break;
    case 'paused': {
      state.paused = { reason: ev.reason, frames: ev.frames || [], exception: ev.exception, description: ev.description };
      const first = state.paused.frames.findIndex((f) => f.path && !f.internal);
      state.session.state = 'paused';
      emit('paused');
      emit('session');
      if (ev.reason === 'exception' && ev.exception) consoleApi?.append({ category: 'stderr', text: `Exceção: ${ev.description || ev.exception}\n` });
      selectFrame(first >= 0 ? first : 0);
      break;
    }
    case 'resumed':
      state.paused = null;
      state.frameIndex = 0;
      state.session.state = 'running';
      watchResults.clear();
      emit('paused');
      emit('session');
      refreshEditor();
      break;
    case 'breakpoints':
      for (const list of Object.values(ev.breakpoints || ev)) {
        if (!Array.isArray(list)) continue;
        for (const b of list) state.verified.set(b.id, !!b.verified);
      }
      emit('breakpoints');
      refreshEditor();
      break;
    case 'terminated':
      state.session.state = 'terminated';
      state.paused = null;
      state.verified.clear();
      lastSent.clear();
      watchResults.clear();
      emit('paused');
      emit('session');
      refreshEditor();
      consoleApi?.endSession();
      break;
    default:
      break;
  }
}

/* -------------------------------------------------------------------------- */
/*  Visualização e console                                                     */
/* -------------------------------------------------------------------------- */
let viewApi = null;

export function showView({ focus = true } = {}) { viewApi?.show({ focus }); }

export async function showConsole({ focus = true } = {}) {
  const t = await terminalMod();
  t.setBottomPanelVisible(true);
  t.selectBottomTab('debug-console', { focus: false });
  if (focus) consoleApi?.focus();
}

/* -------------------------------------------------------------------------- */
/*  Pontos de interrupção (comandos)                                           */
/* -------------------------------------------------------------------------- */
async function toggleBreakpointAtCursor() {
  const loc = editorApi?.activeEditorLine();
  if (!loc) { toast('Abra um arquivo no editor para alternar o ponto de interrupção.', 'info', 2000); return; }
  breakpoints.toggle(loc.path, loc.line);
}

/** Diálogo de ponto de interrupção (condição, contagem de acertos, mensagem de log). */
export async function editBreakpoint(path, line, focusField = 'condition') {
  const { openGitDialog } = await import('./git-dialog.js');
  const cur = breakpoints.at(path, line);
  const name = path.split(/[\\/]/).pop();
  const res = await openGitDialog({
    id: 'debug-breakpoint-dialog',
    title: cur ? `Editar Ponto de Interrupção — ${name}:${line}` : `Novo Ponto de Interrupção — ${name}:${line}`,
    icon: 'circle-dot',
    description: 'Deixe em branco o que não usar. Com mensagem de log, o programa não pausa: a mensagem vai para o Console de Depuração.',
    fields: [
      { name: 'condition', label: 'Condição (pausa quando for verdadeira)', value: cur?.condition || '', placeholder: 'ex.: total > 100', autofocus: focusField === 'condition' },
      { name: 'hitCondition', label: 'Contagem de acertos', value: cur?.hitCondition || '', placeholder: 'ex.: 3, >= 5, == 2, % 10' },
      { name: 'logMessage', label: 'Mensagem de log (ponto de log)', value: cur?.logMessage || '', placeholder: 'ex.: total = {total}', autofocus: focusField === 'log' },
    ],
    submitLabel: cur ? 'Salvar' : 'Adicionar',
    onSubmit: async (v) => {
      const hit = String(v.hitCondition || '').trim();
      if (hit && !/^\s*(>=|<=|==|=|>|<|%)?\s*\d+\s*$/.test(hit)) throw new Error('Contagem inválida. Use um número, ou >, >=, ==, <, <=, % seguido de número.');
      return { condition: String(v.condition || '').trim(), hitCondition: hit, logMessage: String(v.logMessage || '') };
    },
  });
  if (!res) return;
  breakpoints.set(path, line, res);
}

async function newBreakpoint() {
  const loc = editorApi?.activeEditorLine();
  if (!loc) { toast('Abra um arquivo no editor para criar o ponto de interrupção.', 'info', 2000); return; }
  await editBreakpoint(loc.path, loc.line, 'condition');
}

async function newLogpoint() {
  const loc = editorApi?.activeEditorLine();
  if (!loc) { toast('Abra um arquivo no editor para criar o ponto de log.', 'info', 2000); return; }
  await editBreakpoint(loc.path, loc.line, 'log');
}

/* -------------------------------------------------------------------------- */
/*  Setup                                                                      */
/* -------------------------------------------------------------------------- */
function bindKeys() {
  window.addEventListener('keydown', (e) => {
    if (State.onboardingActive || State.welcomeOpen) return;
    if (e.target?.closest?.('.xterm') && !/^F\d+$/.test(e.key)) return;
    // Ctrl+Shift+D: Executar e Depurar
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.code === 'KeyD' || e.key?.toLowerCase() === 'd')) {
      e.preventDefault(); e.stopPropagation();
      showView();
      return;
    }
    const id = parseDebugKey(e, { active: isActive() && !state.session?.noDebug, paused: isPaused() });
    const stopOnly = parseDebugKey(e, { active: isActive(), paused: false });
    const cmd = id || (stopOnly === 'debug.stop' || stopOnly === 'debug.restart' ? stopOnly : null);
    if (!cmd) return;
    e.preventDefault();
    e.stopPropagation();
    COMMAND_RUN[cmd]?.();
  }, true);
}

const COMMAND_RUN = {
  'debug.start': () => startDebugging(),
  'debug.runWithoutDebugging': () => startDebugging({ noDebug: true }),
  'debug.stop': () => stopDebugging(),
  'debug.restart': () => restartDebugging(),
  'debug.continue': () => command('continue'),
  'debug.pause': () => command('pause'),
  'debug.stepOver': () => command('stepOver'),
  'debug.stepInto': () => command('stepInto'),
  'debug.stepOut': () => command('stepOut'),
  'debug.toggleBreakpoint': () => toggleBreakpointAtCursor(),
};

function addStylesheet() {
  if (document.querySelector('link[data-debug-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'styles/debug.css';
  link.dataset.debugCss = '1';
  document.head.append(link);
}

export async function setupDebug() {
  if (!api()) return;
  addStylesheet();
  const [{ setupDebugView }, { setupDebugConsole }, editorJs, debugEditor] = await Promise.all([
    import('./debug-view.js'), import('./debug-console.js'), editorMod(), import('./debug-editor.js'),
  ]);
  editorApi = debugEditor;
  debugEditor.setupDebugEditor({
    monaco: editorJs.getMonaco(),
    store: breakpoints,
    getActiveEditor: editorJs.getActiveEditor,
    getCurrent: currentLocation,
    getVerified: (id) => state.verified.get(id),
    isActive: () => isActive() && !state.session?.noDebug,
    onToggle: (path, line) => breakpoints.toggle(path, line),
    onEditBreakpoint: (path, line, field) => editBreakpoint(path, line, field),
  });
  onDebugChange((what) => { if (what === 'breakpoints') refreshEditor(); });
  viewApi = setupDebugView();
  consoleApi = setupDebugConsole();

  registerCommands([
    { id: 'debug.start', label: 'Executar: Iniciar Depuração', hint: 'F5', run: COMMAND_RUN['debug.start'] },
    { id: 'debug.runWithoutDebugging', label: 'Executar: Executar Sem Depuração', hint: 'Ctrl+F5', run: COMMAND_RUN['debug.runWithoutDebugging'] },
    { id: 'debug.stop', label: 'Executar: Parar Depuração', hint: 'Shift+F5', run: COMMAND_RUN['debug.stop'] },
    { id: 'debug.restart', label: 'Executar: Reiniciar Depuração', hint: 'Ctrl+Shift+F5', run: COMMAND_RUN['debug.restart'] },
    { id: 'debug.continue', label: 'Executar: Continuar', hint: 'F5', run: COMMAND_RUN['debug.continue'] },
    { id: 'debug.pause', label: 'Executar: Pausar', hint: 'F6', run: COMMAND_RUN['debug.pause'] },
    { id: 'debug.stepOver', label: 'Executar: Depuração Parcial', hint: 'F10', run: COMMAND_RUN['debug.stepOver'] },
    { id: 'debug.stepInto', label: 'Executar: Intervir', hint: 'F11', run: COMMAND_RUN['debug.stepInto'] },
    { id: 'debug.stepOut', label: 'Executar: Sair da Função', hint: 'Shift+F11', run: COMMAND_RUN['debug.stepOut'] },
    { id: 'debug.toggleBreakpoint', label: 'Executar: Alternar Ponto de Interrupção', hint: 'F9', run: COMMAND_RUN['debug.toggleBreakpoint'] },
    { id: 'debug.newBreakpoint', label: 'Executar: Novo Ponto de Interrupção Condicional…', run: newBreakpoint },
    { id: 'debug.newLogpoint', label: 'Executar: Novo Ponto de Log…', run: newLogpoint },
    { id: 'debug.enableAllBreakpoints', label: 'Executar: Habilitar Todos os Pontos de Interrupção', run: () => breakpoints.setEnabledAll(true) },
    { id: 'debug.disableAllBreakpoints', label: 'Executar: Desabilitar Todos os Pontos de Interrupção', run: () => breakpoints.setEnabledAll(false) },
    { id: 'debug.removeAllBreakpoints', label: 'Executar: Remover Todos os Pontos de Interrupção', run: () => breakpoints.removeAll() },
    { id: 'debug.openConfigurations', label: 'Executar: Abrir Configurações de Depuração', run: openConfigurations },
    { id: 'debug.addConfiguration', label: 'Executar: Adicionar Configuração…', run: addConfiguration },
    { id: 'debug.selectConfiguration', label: 'Executar: Selecionar Configuração de Depuração…', run: pickConfiguration },
    { id: 'debug.installDebuggers', label: 'Executar: Instalar Depuradores Adicionais…', run: () => import('./debug-installers.js').then((m) => m.openInstallers()) },
    { id: 'debug.showView', label: 'Exibir: Executar e Depurar', hint: 'Ctrl+Shift+D', run: () => showView() },
    { id: 'debug.showConsole', label: 'Exibir: Console de Depuração', run: () => showConsole() },
  ]);

  api().onEvent(onEvent);
  bindKeys();
  window.addEventListener('agzos:workspace-changed', () => { loadWorkspaceBreakpoints(); });
  window.addEventListener('agzos:file-saved', (e) => {
    if (/[\\/]\.(agzos|vscode)[\\/]launch\.json$/.test(e.detail?.path || '')) refreshConfigs();
  });
  // Gancho para o registro de visualizações ("Abrir Visualização…"), quando existir.
  window.AgzosViews?.registerView?.({ id: 'debug', label: 'Executar e Depurar', group: 'sidebar', icon: 'bug-play', hint: 'Ctrl+Shift+D', order: 45, open: () => showView() });
  window.AgzosViews?.registerView?.({ id: 'debug-console', label: 'Console de Depuração', group: 'panel', order: 50, icon: 'square-chevron-right', open: () => showConsole() });
  // Atalhos para testes e2e/depuração.
  window.AgzosDebug = {
    state, breakpoints, start: startDebugging, stop: stopDebugging, command, evaluate, selectFrame, showView, showConsole,
    selectConfiguration, refreshConfigs, addWatch, editBreakpoint,
  };
  if (State.workspaceRoot) await loadWorkspaceBreakpoints();
  else await refreshConfigs();
}

function pickConfiguration() {
  const items = state.configs.configurations.map((c) => ({
    label: c.name, hint: c.problem || `${c.type} · ${c.request}`, run: () => selectConfiguration(c.index),
  }));
  items.push({ label: 'Arquivo ativo', hint: 'Sem configuração: depura/executa o arquivo aberto', run: () => selectConfiguration(null) });
  items.push({ label: 'Adicionar Configuração…', hint: 'Modelos prontos', run: addConfiguration });
  showPicker({ placeholder: `Configuração de depuração (atual: ${selectedLabel()})`, items });
}

export { selectedLabel, pickConfiguration, openConfigurations, addConfiguration };

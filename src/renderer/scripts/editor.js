/**
 * Editor — wrapper sobre o Monaco Editor.
 *
 * Estratégia: usar o loader AMD oficial do Monaco via require()
 * (carregado do node_modules com file:// no Electron).
 */

import { toast } from './toast.js';
import { updateWindowTitle } from './window-title.js';
import { renderTabs, focusTab } from './tabs.js';
import { detectViewer, isViewerKind } from './viewers/detect.js';
import { showViewer, hideViewer } from './viewers/index.js';
import { attachMonaco, monacoThemeName, setTheme } from './theme-manager.js';
import { isLargeText, largeFileEditorOptions, normalEditorOptions, formatMegabytes } from './large-file.js';
import {
  initGroups, focusedGroup, getGroup, getGroups, groupsWithPath, focusGroup, closeGroupIfEmpty, saveLayoutSoon,
} from './editor-groups.js';

const State = window.AgzosState;

let monacoLoaded = null;
let monaco = null;
let activeEditor = null; // Monaco do grupo de editor focado (troca com o foco)
let primaryEditor = null; // Monaco do primeiro grupo (base das opções dos demais)
const models = new Map(); // caminho → modelo do Monaco (compartilhado entre grupos)
const editorHooks = []; // forEachEditor(cb): roda em cada Monaco de grupo, atual e futuro
const sharedActions = []; // addAction() feitas no editor principal → replicadas nos outros grupos
let saveHandler = null;
const autoSaveTimers = new Map(); // path -> timeout (afterDelay)
let applyingExternal = false; // recarga vinda do disco: não marca a aba como suja
const conflicts = new Set(); // arquivos sujos alterados por fora (agente)
let formatOnSaveCheck = () => false; // Agzos Formatador: formatar ao salvar por linguagem

// Workers: o loader AMD do Monaco resolve vs/base/worker/workerMain.js sozinho.
// Apontar direto para tsWorker.js/jsonWorker.js quebra (são módulos AMD: "define is not defined").

/* --------------------------------------------------------------------------
   Loader
   -------------------------------------------------------------------------- */
function loadMonaco() {
  if (monacoLoaded) return monacoLoaded;
  monacoLoaded = new Promise((resolve, reject) => {
    // O caminho é relativo ao index.html. Como o Electron resolve
    // `node_modules` no contexto do renderer (não por padrão),
    // usamos o atalho: copiar/copiar-vincular os assets Monaco
    // para dentro de `src/renderer/vendor/monaco` via script de postinstall.
    // Para o caminho aqui, esperamos o loader oficial AMD.
    const loaderScript = document.createElement('script');
    loaderScript.src = 'vendor/monaco/vs/loader.js';
    loaderScript.onload = () => {
      window.require.config({ paths: { vs: 'vendor/monaco/vs' } });
      window.require(['vs/editor/editor.main'], () => {
        monaco = window.monaco;
        // Temas: definidos pelo theme-manager a partir do registro (themes/registry.js)
        attachMonaco(monaco);
        resolve(monaco);
      });
    };
    loaderScript.onerror = () => reject(new Error('Falha ao carregar Monaco. Rode `npm run setup:monaco` ou copie os assets para src/renderer/vendor/monaco.'));
    document.head.appendChild(loaderScript);
  });
  return monacoLoaded;
}

/* --------------------------------------------------------------------------
   Setup do editor
   -------------------------------------------------------------------------- */
export async function setupEditor() {
  monaco = await loadMonaco();
  const host = document.getElementById('editor-host');
  // Mantém o #welcome (estado vazio) ao recriar o editor
  [...host.children].filter((el) => el.id !== 'welcome').forEach((el) => el.remove());
  // Grupos de editor: o primeiro grupo recebe o Monaco principal; os demais são
  // criados por createGroupEditor() com as mesmas opções.
  const firstGroup = initGroups({ host, createEditor: createGroupEditor });
  const edCfg = State.settings.editor || {};
  activeEditor = monaco.editor.create(firstGroup.editorEl, {
    value: '',
    language: 'plaintext',
    theme: monacoThemeName(),
    automaticLayout: true,
    minimap: { enabled: edCfg.minimap !== false, scale: 1, renderCharacters: false },
    fontSize: State.settings.fontSize || 14,
    fontFamily: edCfg.fontFamily || 'ui-monospace, SFMono-Regular, "SF Mono", Consolas, "Liberation Mono", monospace',
    lineNumbers: edCfg.lineNumbers || 'on',
    renderWhitespace: edCfg.renderWhitespace || 'selection',
    scrollBeyondLastLine: false,
    smoothScrolling: edCfg.smoothScrolling !== false,
    cursorBlinking: edCfg.cursorBlinking || 'smooth',
    cursorSmoothCaretAnimation: edCfg.cursorSmoothCaretAnimation || 'on',
    bracketPairColorization: { enabled: edCfg.bracketPairColorization !== false },
    guides: { indentation: true, bracketPairs: 'active' },
    padding: { top: 12, bottom: 12 },
    tabSize: Number(edCfg.tabSize) || 2,
    insertSpaces: edCfg.insertSpaces !== false,
    wordWrap: edCfg.wordWrap || 'off',
    wordWrapColumn: Number(edCfg.wordWrapColumn) || 80,
    columnSelection: !!edCfg.columnSelection,
    multiCursorModifier: edCfg.multiCursorModifier === 'ctrlCmd' ? 'ctrlCmd' : 'alt',
  });
  firstGroup.editor = activeEditor;
  primaryEditor = activeEditor;
  configureEditor(activeEditor, firstGroup, { primary: true });
  shareAddAction(activeEditor);

  // Chords Ctrl+K … com foco no Monaco: registrados no próprio editor para não
  // brigar com os chords nativos (Ctrl+K Ctrl+C etc.). Fora dele: app.js.
  // (addCommand do Monaco vale para todos os editores: registrar uma vez só.)
  const { KeyMod, KeyCode } = monaco;
  activeEditor.addCommand(KeyMod.chord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyW), () => { closeAllTabs(); });
  activeEditor.addCommand(KeyMod.chord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyS), () => {
    import('./command-palette.js').then((m) => m.showShortcutsModal());
  });

  // Ctrl+S → salvar (ignora se o Monaco já consumiu, ex.: Ctrl+K Ctrl+S)
  saveHandler = (e) => {
    if (e.defaultPrevented) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === 's' || e.code === 'KeyS')) {
      e.preventDefault();
      saveActive();
    }
  };
  document.addEventListener('keydown', saveHandler);
}

/** Ações de IA, barra de status e salvar ao perder o foco — em cada Monaco de grupo. */
function configureEditor(editor, group, { primary = false } = {}) {
  const aiActions = [
    ['explain', 'Explicar', 'Explique o código selecionado de forma objetiva.'],
    ['refactor', 'Refatorar', 'Refatore o código selecionado mantendo o comportamento. Responda só com o código final em um bloco.'],
    ['document', 'Documentar', 'Adicione comentários de documentação ao código selecionado. Responda só com o código final em um bloco.'],
    ['tests', 'Gerar testes', 'Escreva testes para o código selecionado.'],
  ];
  aiActions.forEach(([id, label, prompt], index) => editor.addAction({
    id: `agzos-ai.${id}`, label: `Agzos IA: ${label}`, contextMenuGroupId: 'agzos-ai', contextMenuOrder: index,
    run: async () => {
      const { captureAITarget, setAITarget } = await import('./ai-apply.js');
      const { sendToChat, focusChat } = await import('./ai-chat.js');
      setAITarget(captureAITarget());
      sendToChat(prompt, { includeSelection: true });
      focusChat();
    },
  }));

  // Status bar: posição do cursor e linguagem (só do editor focado)
  editor.onDidChangeCursorPosition((e) => {
    if (editor !== activeEditor) return;
    document.getElementById('status-pos').textContent = `Ln ${e.position.lineNumber}, Col ${e.position.column}`;
  });
  editor.onDidChangeModelLanguage((e) => {
    if (editor !== activeEditor) return;
    document.getElementById('status-lang').textContent = langLabel(e.newLanguage);
  });
  // Clicar/focar no editor torna o grupo dele o ativo
  editor.onDidFocusEditorWidget(() => {
    if (group && focusedGroup() !== group) focusGroup(group.id);
  });

  editor.onDidBlurEditorWidget(() => {
    const path = group?.active;
    if (State.settings.editor?.autoSave === 'onFocusChange' && path && State.files.get(path)?.dirty && !isUntitled(path)) {
      saveFile(path);
    }
  });
  if (!primary) for (const desc of sharedActions) editor.addAction(withFocusedRun(desc));
  for (const cb of editorHooks) runHook(cb, editor);
}

/** Monaco de um grupo novo: mesmas opções do principal, sem modelo próprio. */
function createGroupEditor(el, group) {
  const options = { ...(primaryEditor?.getRawOptions?.() || {}) };
  delete options.value;
  delete options.language;
  const editor = monaco.editor.create(el, {
    ...options,
    model: null,
    theme: monacoThemeName(),
    automaticLayout: true,
  });
  configureEditor(editor, group);
  return editor;
}

// Ação com atalho registrada em vários editores: o Monaco chama a última
// registrada; o run usa sempre o editor focado.
function withFocusedRun(desc) {
  return { ...desc, run: (ed, ...args) => desc.run(activeEditor || ed, ...args) };
}

/** addAction() no editor principal (Vassoura, Snap, Emmet…) vale para todos os grupos. */
function shareAddAction(editor) {
  const original = editor.addAction.bind(editor);
  editor.addAction = (desc) => {
    sharedActions.push(desc);
    for (const g of getGroups()) if (g.editor && g.editor !== editor) g.editor.addAction(withFocusedRun(desc));
    return original(withFocusedRun(desc));
  };
}

function runHook(cb, editor) {
  try { cb(editor); } catch (e) { console.warn('[editor] forEachEditor', e); }
}

/**
 * Roda cb(editor) em cada Monaco de grupo, os atuais e os que forem criados
 * (dividir o editor). Use para listeners/decorações por editor.
 */
export function forEachEditor(cb) {
  if (typeof cb !== 'function') return;
  editorHooks.push(cb);
  for (const ed of getAllEditors()) runHook(cb, ed);
}

/** Caminho do arquivo mostrado num Monaco de grupo (ou null). Útil com forEachEditor. */
export function editorPath(editor) {
  const g = getGroups().find((x) => x.editor === editor);
  return g?.editor?.getModel() ? g.active : null;
}

/** Todos os Monaco dos grupos de editor (ordem visual). */
export function getAllEditors() {
  return getGroups().map((g) => g.editor).filter(Boolean);
}

/* --------------------------------------------------------------------------
   Abrir / criar arquivos
   -------------------------------------------------------------------------- */
/**
 * Abre (ou ativa) um arquivo. Roteia pelo tipo: texto vai para o Monaco;
 * imagem/vídeo/áudio/PDF/planilha/binário viram aba de visualização (sem modelo).
 * opts.as === 'text' força o editor de texto (ex.: "Abrir como texto" no SVG/CSV).
 * opts.groupId abre no grupo de editor indicado (padrão: o grupo focado).
 */
export async function openFile(filePath, contentOverride, opts = {}) {
  if (contentOverride && typeof contentOverride === 'object') {
    opts = contentOverride;
    contentOverride = undefined;
  }
  const asText = opts.as === 'text';
  let file = State.files.get(filePath);
  if (file && asText && file.preview) file.preview = false;
  if (file && asText && file.viewer) {
    // Converte a aba de visualização em texto mantendo a posição da aba.
    try {
      const loaded = await loadFile(filePath, undefined, true);
      delete file.viewer;
      Object.assign(file, loaded);
    } catch (e) {
      toast(`Não foi possível abrir como texto: ${e.message}`, 'error');
      return;
    }
  }
  if (!file) {
    try {
      file = await loadFile(filePath, contentOverride, asText);
      State.files.set(filePath, file);
    } catch (e) {
      toast(`Não foi possível abrir: ${e.message}`, 'error');
      return;
    }
  }
  const group = getGroup(opts.groupId) || focusedGroup();
  if (!group.tabs.includes(filePath)) group.tabs.push(filePath);
  group.active = filePath;
  focusGroup(group.id, { silent: true });
  State.activePath = filePath;
  activate(file, group);
  // Mesmo arquivo em outros grupos (ex.: virou texto/pré-visualização): reexibe
  for (const g of groupsWithPath(filePath)) if (g !== group && g.active === filePath) activate(file, g);
  renderTabs();
  syncEditorWelcome();
  focusTab(filePath);
  syncConflictBar();
  document.getElementById('welcome').style.display = 'none';
  // Atualiza título da janela
  updateWindowTitle();
  notifyActiveChanged();
  saveLayoutSoon();
}

async function loadFile(filePath, contentOverride, asText) {
  if (typeof contentOverride === 'string') return { path: filePath, content: contentOverride, size: 0, mtime: 0, dirty: false };
  const kind = asText ? 'text' : detectViewer(filePath);
  if (isViewerKind(kind)) {
    const st = await window.agzos.fs.stat(filePath);
    if (!st || !st.isFile) throw new Error('arquivo não encontrado');
    return { path: filePath, viewer: kind, size: st.size, mtime: st.mtime, dirty: false };
  }
  const res = await window.agzos.fs.readFile(filePath, asText ? undefined : { detectBinary: true });
  if (res.binary) return { path: filePath, viewer: 'binary', size: res.size, mtime: res.mtime, dirty: false };
  return { path: filePath, content: res.content, size: res.size, mtime: res.mtime, dirty: false };
}

const VIEWER_LABELS = {
  image: 'Imagem', video: 'Vídeo', audio: 'Áudio', pdf: 'PDF', sheet: 'Planilha', docx: 'Documento',
  external: 'Sem pré-visualização', binary: 'Binário', 'md-preview': 'Markdown (pré-visualização)',
};

const viewerCtx = {
  openAsText: (p) => openFile(p, undefined, { as: 'text' }),
  previewSide: (p) => openMarkdownPreview(p, 'side'),
  getText: (p) => State.files.get(p)?.content ?? '',
};

/** Mostra o arquivo no grupo (Monaco com o modelo compartilhado, ou visualizador). */
function activate(file, group = focusedGroup()) {
  if (!group) return;
  rememberViewState(group);
  if (file.viewer || file.preview) {
    group.editor?.setModel(null);
    const view = file.preview ? { ...file, viewer: 'md-preview' } : file;
    showViewer(view, viewerCtx, group.viewerEl);
    group.shownPath = group.active;
    if (group === focusedGroup()) document.getElementById('status-lang').textContent = VIEWER_LABELS[view.viewer] || 'Visualização';
    releaseUnusedModels();
    return;
  }
  hideViewer(group.viewerEl);
  setModel(file, group);
  releaseUnusedModels();
}

function rememberViewState(group) {
  if (group.shownPath && group.editor?.getModel()) group.viewStates.set(group.shownPath, group.editor.saveViewState());
}

/** Reexibe a aba ativa do grupo (ou o deixa vazio). Usado ao mover abas e mudar o layout. */
export function showGroup(group) {
  const file = group.active ? State.files.get(group.active) : null;
  if (file) { activate(file, group); return; }
  rememberViewState(group);
  group.editor?.setModel(null);
  hideViewer(group.viewerEl);
  group.shownPath = null;
  releaseUnusedModels();
}

/** Tira a aba do grupo (sem fechar o arquivo). A ativa passa a ser a última aba que sobrou. */
export function removeFromGroup(group, filePath) {
  const i = group.tabs.indexOf(filePath);
  if (i === -1) return;
  group.tabs.splice(i, 1);
  group.viewStates.delete(filePath);
  if (group.active === filePath) group.active = group.tabs[group.tabs.length - 1] ?? null;
}

/** Grupo sendo destruído: solta o modelo e o visualizador dele. */
export function releaseGroup(group) {
  hideViewer(group.viewerEl);
  group.editor?.setModel(null);
  group.shownPath = null;
  if (activeEditor === group.editor) activeEditor = null;
  releaseUnusedModels();
}

/**
 * O grupo passou a ser o focado (editor-groups.js): editor ativo, arquivo
 * ativo, barra de status, título e avisos seguem ele.
 */
export function groupFocused(group, { silent = false } = {}) {
  activeEditor = group.editor || activeEditor;
  State.activePath = group.active || null;
  syncStatusBar(group);
  syncConflictBar();
  if (silent) return;
  updateWindowTitle();
  notifyActiveChanged();
}

function syncStatusBar(group) {
  const file = group.active ? State.files.get(group.active) : null;
  const lang = document.getElementById('status-lang');
  const pos = document.getElementById('status-pos');
  if (file && (file.viewer || file.preview)) {
    if (lang) lang.textContent = VIEWER_LABELS[file.preview ? 'md-preview' : file.viewer] || 'Visualização';
    return;
  }
  const model = group.editor?.getModel();
  if (!file || !model) return;
  if (lang) lang.textContent = langLabel(model.getLanguageId());
  const p = group.editor.getPosition();
  if (pos && p) pos.textContent = `Ln ${p.lineNumber}, Col ${p.column}`;
}

function notifyActiveChanged() {
  const file = State.activePath ? State.files.get(State.activePath) : null;
  window.dispatchEvent(new CustomEvent('agzos:active-file-changed', { detail: { path: State.activePath, file } }));
}

export function isMarkdownPath(p) {
  return detectViewer(p) === 'markdown';
}

/**
 * Pré-visualização de Markdown: where = 'side' (painel ao lado, atualiza ao
 * digitar) ou 'tab' (substitui o editor na própria aba).
 */
export async function openMarkdownPreview(filePath = State.activePath, where = 'side') {
  if (!filePath || !isMarkdownPath(filePath)) {
    toast('A pré-visualização é para arquivos Markdown (.md).', 'info');
    return;
  }
  if (where === 'tab') {
    if (!State.files.has(filePath)) await openFile(filePath);
    const file = State.files.get(filePath);
    if (!file) return;
    file.preview = true;
    await openFile(filePath);
    return;
  }
  await openFile(filePath, undefined, { as: 'text' });
  window.dispatchEvent(new CustomEvent('agzos:md-preview-side', { detail: { path: filePath } }));
}

function setModel(file, group = focusedGroup()) {
  const path = group.active;
  const model = ensureModel(path, file);
  if (group.editor) syncLargeFileMode(group.editor, model);
  if (group.editor && group.editor.getModel() !== model) {
    group.editor.setModel(model);
    const view = group.viewStates.get(path);
    if (view) group.editor.restoreViewState(view);
  }
  group.shownPath = path;
  if (group === focusedGroup()) document.getElementById('status-lang').textContent = langLabel(model.getLanguageId());
}

/* --------------------------------------------------------------------------
   Modelos compartilhados: um por arquivo visível em algum grupo. O mesmo
   arquivo em dois grupos edita o mesmo modelo (sincronizado). Arquivos que
   não estão visíveis guardam o texto em State.files (como antes).
   -------------------------------------------------------------------------- */
function liveModel(path) {
  const m = models.get(path);
  return m && !m.isDisposed() ? m : null;
}

function ensureModel(path, file) {
  const existing = liveModel(path);
  if (existing) return existing;
  const content = file.content ?? '';
  // Arquivo grande: texto simples (sem tokenização nem serviços de linguagem).
  const large = isLargeText(content);
  const model = monaco.editor.createModel(content, large ? 'plaintext' : detectLanguage(file.path || path));
  models.set(path, model);
  // Caminho no modelo: o depurador (debug-editor.js) acha breakpoints e a linha
  // atual de cada grupo por ele (mesmo contrato de setModelPath).
  model.__agzosPath = path;
  model.__agzosLarge = large;
  if (large && !file.largeWarned) {
    file.largeWarned = true;
    toast(`Arquivo grande (${formatMegabytes(content.length)}): realce de sintaxe, minimapa e dobras desligados para manter o editor fluido.`, 'info', 6000);
  }
  bindLiveContent(file, model);
  model.onDidChangeContent(() => onModelEdited(path, model));
  return model;
}

/**
 * Liga file.content ao modelo: o texto só é copiado do Monaco quando alguém lê
 * (e só se mudou). Antes cada tecla fazia model.getValue() do arquivo inteiro.
 */
const liveContent = new WeakMap(); // file → modelo ligado
function bindLiveContent(file, model) {
  if (!file || liveContent.get(file) === model) return;
  liveContent.set(file, model);
  let text = file.content ?? '';
  let version = model.getVersionId();
  Object.defineProperty(file, 'content', {
    configurable: true,
    enumerable: true,
    get() {
      if (liveContent.get(file) === model && !model.isDisposed() && model.getVersionId() !== version) {
        text = model.getValue();
        version = model.getVersionId();
      }
      return text;
    },
    set(v) {
      text = v;
      if (!model.isDisposed()) version = model.getVersionId();
    },
  });
}

/** O modelo vai embora: file.content volta a ser um valor comum com o último texto. */
function unbindLiveContent(file, model) {
  if (!file || liveContent.get(file) !== model) return;
  const text = file.content;
  liveContent.delete(file);
  Object.defineProperty(file, 'content', { value: text, writable: true, enumerable: true, configurable: true });
}

/** Liga/desliga no Monaco os recursos pesados conforme o modelo mostrado. */
function syncLargeFileMode(editor, model) {
  const large = !!model?.__agzosLarge;
  if (!!editor.__agzosLarge === large) return;
  editor.__agzosLarge = large;
  editor.updateOptions(large ? largeFileEditorOptions() : normalEditorOptions(State.settings.editor || {}));
}

function onModelEdited(path, model) {
  if (applyingExternal || model.isDisposed()) return;
  const file = State.files.get(path);
  if (file) {
    // Só redesenha as abas quando a aba passa a ficar suja (não a cada tecla).
    const wasDirty = file.dirty;
    file.dirty = true;
    if (!wasDirty) renderTabs();
  }
  if (State.settings.editor?.autoSave === 'afterDelay') {
    // Captura o arquivo agora: se o usuário trocar de aba, salva ESTE arquivo
    clearTimeout(autoSaveTimers.get(path));
    autoSaveTimers.set(path, setTimeout(() => {
      autoSaveTimers.delete(path);
      if (State.files.get(path)?.dirty && !isUntitled(path)) saveFile(path);
    }, Number(State.settings.editor?.autoSaveDelay) || 1000));
  }
}

/** Descarta os modelos que nenhum grupo mostra (o texto fica em State.files). */
function releaseUnusedModels() {
  const visible = new Set();
  for (const g of getGroups()) {
    const m = g.editor?.getModel();
    if (m) visible.add(m);
  }
  for (const [path, m] of models) {
    if (visible.has(m)) continue;
    models.delete(path);
    unbindLiveContent(State.files.get(path), m);
    if (!m.isDisposed()) m.dispose();
  }
}

export async function saveActive() {
  if (!State.activePath) return;
  // Sem título: ainda não tem caminho no disco → Salvar Como
  if (isUntitled(State.activePath)) {
    const { saveFileAs } = await import('./command-palette.js');
    await saveFileAs();
    return;
  }
  await saveFile(State.activePath);
}

/* --------------------------------------------------------------------------
   Arquivos sem título (Arquivo › Novo Arquivo de Texto)
   -------------------------------------------------------------------------- */
const UNTITLED_PREFIX = 'untitled:';

export function isUntitled(p) {
  return typeof p === 'string' && p.startsWith(UNTITLED_PREFIX);
}

/** Abre uma aba "Sem título-N" vazia (salvar pede o caminho). */
export async function newUntitledFile() {
  let n = 1;
  while (State.files.has(`${UNTITLED_PREFIX}Sem título-${n}`)) n++;
  const p = `${UNTITLED_PREFIX}Sem título-${n}`;
  await openFile(p, '');
  activeEditor?.focus();
  return p;
}

/** Tira o arquivo das abas sem perguntar (ex.: sem título já salvo em outro caminho). */
export function discardFile(filePath) {
  if (!State.files.has(filePath)) return;
  State.files.delete(filePath);
  if (conflicts.delete(filePath)) syncConflictBar();
  for (const g of groupsWithPath(filePath)) {
    removeFromGroup(g, filePath);
    showGroup(g);
  }
  if (State.activePath === filePath) State.activePath = focusedGroup()?.active || null;
  renderTabs();
}

/** Recarrega do disco descartando as alterações (pede confirmação se sujo). */
export async function revertFile(filePath = State.activePath) {
  if (!filePath || isUntitled(filePath) || !State.files.has(filePath)) return false;
  const file = State.files.get(filePath);
  if (file.dirty && !confirm(`Descartar as alterações de ${basename(filePath)} e recarregar do disco?`)) return false;
  const res = await handleExternalChange(filePath, { force: true });
  if (res === 'missing') toast('O arquivo não existe mais no disco.', 'error');
  return res !== 'missing';
}

/**
 * Salva um arquivo aberto. Se for o ativo, usa o conteúdo do editor (e formata
 * se formatOnSave); senão, o conteúdo guardado em State.files.
 */
export async function saveFile(filePath) {
  const file = State.files.get(filePath);
  // Abas de visualização não têm texto: nunca escrever nada no arquivo.
  if (!file || file.viewer) return;
  const model = liveModel(filePath);
  const isActive = filePath === State.activePath && !!activeEditor && !!model && activeEditor.getModel() === model;
  if (isActive && (State.settings.editor?.formatOnSave || formatOnSaveCheck(model))) {
    try {
      await activeEditor.getAction('editor.action.formatDocument')?.run();
    } catch { }
  }
  // Modelo visível em algum grupo: o texto vem dele; senão, do State.files
  const live = liveModel(filePath);
  const content = live ? live.getValue() : file.content;
  try {
    await window.agzos.fs.writeFile(filePath, content);
    // Só limpa o dirty se nada mudou durante a escrita
    if (file.content === content) file.dirty = false;
    file.mtime = Date.now();
    if (conflicts.delete(filePath)) syncConflictBar();
    renderTabs();
    window.dispatchEvent(new CustomEvent('agzos:file-saved', { detail: { path: filePath, content } }));
    toast(`Salvo: ${basename(filePath)}`, 'success', 1800);
  } catch (e) {
    toast(`Erro ao salvar: ${e.message}`, 'error');
  }
}

/**
 * Fecha a aba. opts.groupId: só naquele grupo; sem groupId, fecha no grupo
 * focado (se a aba estiver nele) ou em todos. O arquivo só sai de State.files
 * (e pede confirmação se sujo) quando fecha a última aba dele.
 * opts.everywhere: fecha em todos os grupos.
 */
export async function closeTab(filePath, opts = {}) {
  const holders = groupsWithPath(filePath);
  const focused = focusedGroup();
  let targets;
  if (opts.everywhere) targets = holders;
  else if (opts.groupId != null) targets = holders.filter((g) => g.id === Number(opts.groupId));
  else targets = holders.includes(focused) ? [focused] : holders;
  const last = targets.length >= holders.length;
  const file = State.files.get(filePath);
  if (last && file?.dirty) {
    if (!confirm(`${basename(filePath)} tem mudanças não salvas. Fechar?`)) return;
  }
  for (const g of targets) removeFromGroup(g, filePath);
  if (last) {
    State.files.delete(filePath);
    if (conflicts.delete(filePath)) syncConflictBar();
    window.dispatchEvent(new CustomEvent('agzos:tab-closed', { detail: { path: filePath } }));
  }
  for (const g of targets) {
    showGroup(g);
    if (!g.tabs.length && !opts.keepEmptyGroup) closeGroupIfEmpty(g.id);
  }
  syncEditorWelcome();
  if (targets.includes(focused) || State.activePath === filePath) {
    const now = focusedGroup();
    State.activePath = now?.active || null;
    if (State.activePath) {
      syncStatusBar(now);
      focusTab(State.activePath);
    } else if (!State.files.size) {
      document.getElementById('welcome').style.display = '';
    }
    syncConflictBar();
    updateWindowTitle();
    notifyActiveChanged();
  }
  renderTabs();
  saveLayoutSoon();
}

/**
 * Fecha todos os editores. Arquivos sujos pedem confirmação (como closeTab);
 * os recusados continuam abertos. Fecha os inativos primeiro para não
 * reabrir modelos à toa.
 */
export async function closeAllTabs() {
  const paths = [...State.files.keys()];
  const ordered = [...paths.filter((p) => p !== State.activePath), ...paths.filter((p) => p === State.activePath)];
  for (const p of ordered) {
    if (State.files.has(p)) await closeTab(p, { everywhere: true });
  }
}

// Welcome do editor só aparece sem arquivos abertos (e com um grupo só)
export function syncEditorWelcome() {
  const welcome = document.getElementById('welcome');
  if (welcome) welcome.hidden = State.files.size > 0 || getGroups().length > 1;
}

/** Monaco do grupo de editor focado (segue o foco entre grupos). */
export function getActiveEditor() { return activeEditor; }

/** Módulos (Agzos Formatador) decidem se o modelo ativo é formatado ao salvar. fn(model) → boolean */
export function setFormatOnSaveCheck(fn) {
  formatOnSaveCheck = typeof fn === 'function' ? fn : () => false;
}
export function getMonaco() { return monaco; }

/** Compatibilidade: escolher tema passa pelo theme-manager (CSS, Monaco e terminal juntos). */
export function applyTheme(themeName) {
  return setTheme(themeName);
}

export function applyFontSize(size) {
  if (!activeEditor) return;
  for (const ed of getAllEditors()) ed.updateOptions({ fontSize: size });
  State.settings.fontSize = size;
  window.agzos.settings.save(State.settings);
}

export function applyEditorSettings(customSettings) {
  if (!activeEditor) return;
  const ed = { ...(State.settings.editor || {}), ...(customSettings || {}) };
  for (const editor of getAllEditors()) editor.updateOptions({
    fontSize: State.settings.fontSize || 14,
    fontFamily: ed.fontFamily || 'ui-monospace, SFMono-Regular, "SF Mono", Consolas, "Liberation Mono", monospace',
    tabSize: Number(ed.tabSize) || 2,
    insertSpaces: ed.insertSpaces !== false,
    wordWrap: ed.wordWrap || 'off',
    wordWrapColumn: Number(ed.wordWrapColumn) || 80,
    lineNumbers: ed.lineNumbers || 'on',
    minimap: { enabled: ed.minimap !== false, scale: 1, renderCharacters: false },
    renderWhitespace: ed.renderWhitespace || 'selection',
    bracketPairColorization: { enabled: ed.bracketPairColorization !== false },
    cursorBlinking: ed.cursorBlinking || 'smooth',
    cursorSmoothCaretAnimation: ed.cursorSmoothCaretAnimation || 'on',
    smoothScrolling: ed.smoothScrolling !== false,
    columnSelection: !!ed.columnSelection,
    multiCursorModifier: ed.multiCursorModifier === 'ctrlCmd' ? 'ctrlCmd' : 'alt',
  });
  // Arquivo grande aberto: as opções acima religaram o minimapa etc. — desliga de novo.
  for (const editor of getAllEditors()) {
    editor.__agzosLarge = false;
    syncLargeFileMode(editor, editor.getModel());
  }
}

/* --------------------------------------------------------------------------
   Mudanças feitas por fora (agente da IA)
   -------------------------------------------------------------------------- */
const normPath = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');

/** Caminho como está em State.files (aceita separadores diferentes; case-insensitive no Windows). */
function openPathFor(filePath) {
  if (State.files.has(filePath)) return filePath;
  const target = normPath(filePath);
  const win = /^[a-z]:/i.test(target);
  for (const key of State.files.keys()) {
    const k = normPath(key);
    if (k === target || (win && k.toLowerCase() === target.toLowerCase())) return key;
  }
  return null;
}

/**
 * Um arquivo mudou no disco por fora do editor (ex.: o agente editou).
 * Aberto e limpo → recarrega mantendo cursor/rolagem (e o Ctrl+Z desfaz a mudança).
 * Aberto e sujo → mantém o texto do usuário e mostra o aviso de conflito.
 * @returns {Promise<'closed'|'conflict'|'reloaded'|'same'|'missing'>}
 */
export async function handleExternalChange(filePath, { force = false } = {}) {
  const key = openPathFor(filePath);
  if (!key) return 'closed';
  const file = State.files.get(key);
  if (file.viewer) {
    // Aba de visualização: só recarrega a mídia (mtime novo fura o cache).
    const st = await window.agzos.fs.stat(key);
    if (!st) { await closeTab(key, { everywhere: true }); return 'missing'; }
    file.size = st.size;
    file.mtime = st.mtime;
    for (const g of groupsWithPath(key)) if (g.active === key) activate(file, g);
    return 'reloaded';
  }
  if (file.dirty && !force) {
    conflicts.add(key);
    syncConflictBar();
    return 'conflict';
  }
  let disk;
  try {
    disk = await window.agzos.fs.readFile(key);
  } catch {
    // Apagado: fecha a aba se não houver nada a perder.
    if (!file.dirty) await closeTab(key, { everywhere: true });
    return 'missing';
  }
  const current = State.files.get(key);
  if (!current) return 'closed';
  if (current.dirty && !force) { conflicts.add(key); syncConflictBar(); return 'conflict'; }
  conflicts.delete(key);
  const changed = disk.content !== current.content;
  Object.assign(current, { content: disk.content, size: disk.size, mtime: disk.mtime, dirty: false });
  const model = liveModel(key);
  if (model && model.getValue() !== disk.content) {
    const showing = getAllEditors().filter((ed) => ed.getModel() === model);
    const views = showing.map((ed) => ed.saveViewState());
    applyingExternal = true;
    try {
      model.pushEditOperations([], [{ range: model.getFullModelRange(), text: disk.content }], () => null);
    } finally {
      applyingExternal = false;
    }
    showing.forEach((ed, i) => { if (views[i]) ed.restoreViewState(views[i]); });
  }
  renderTabs();
  syncConflictBar();
  return changed ? 'reloaded' : 'same';
}

function syncConflictBar() {
  const host = focusedGroup()?.bodyEl || document.getElementById('editor-host');
  if (!host) return;
  let bar = document.getElementById('agent-conflict');
  const path = State.activePath && conflicts.has(State.activePath) ? State.activePath : null;
  if (!path) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'agent-conflict';
    bar.className = 'agent-conflict';
    bar.setAttribute('role', 'alert');
    host.append(bar);
  } else if (bar.parentElement !== host) {
    host.append(bar);
  }
  const text = document.createElement('span');
  text.className = 'agent-conflict-text';
  text.textContent = `${basename(path)} foi alterado pelo agente, mas você tem mudanças não salvas aqui.`;
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'agent-conflict-reload';
  reload.textContent = 'Usar a versão do disco';
  reload.addEventListener('click', () => handleExternalChange(path, { force: true }));
  const keep = document.createElement('button');
  keep.type = 'button';
  keep.className = 'agent-conflict-keep';
  keep.textContent = 'Manter as minhas';
  keep.addEventListener('click', () => { conflicts.delete(path); syncConflictBar(); });
  bar.replaceChildren(text, reload, keep);
}

/** Linguagem do Monaco para um caminho (usado pelo diff do agente). */
export function languageForPath(filePath) {
  return detectLanguage(filePath);
}

/* --------------------------------------------------------------------------
   Helpers
   -------------------------------------------------------------------------- */
function detectLanguage(filePath) {
  if (!filePath) return 'plaintext';
  const ext = filePath.split('.').pop().toLowerCase();
  const map = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript',
    ts: 'typescript', tsx: 'typescript', jsx: 'javascript',
    json: 'json', jsonc: 'json',
    md: 'markdown', mdx: 'markdown',
    html: 'html', htm: 'html', xml: 'xml', svg: 'xml',
    css: 'css', scss: 'scss', less: 'less',
    py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', php: 'php',
    sh: 'shell', bash: 'shell', zsh: 'shell', ps1: 'powershell', bat: 'bat',
    yml: 'yaml', yaml: 'yaml', toml: 'ini',
    sql: 'sql',
    c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cc: 'cpp',
    cs: 'csharp',
    vue: 'html', svelte: 'html',
    dockerfile: 'dockerfile',
  };
  return map[ext] || 'plaintext';
}

function langLabel(lang) {
  const m = {
    javascript: 'JavaScript', typescript: 'TypeScript', json: 'JSON',
    markdown: 'Markdown', html: 'HTML', css: 'CSS', scss: 'SCSS',
    python: 'Python', go: 'Go', rust: 'Rust', java: 'Java',
    shell: 'Shell', yaml: 'YAML', plaintext: 'Texto Simples',
  };
  return m[lang] || lang;
}

function basename(p) {
  if (!p) return '';
  if (isUntitled(p)) return p.slice(UNTITLED_PREFIX.length);
  return p.split(/[\\/]/).filter(Boolean).pop() || p;
}

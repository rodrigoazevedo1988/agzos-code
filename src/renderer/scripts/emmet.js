/**
 * Emmet no editor (1.2.5): HTML, JSX/TSX, Vue/Svelte (html) e CSS/SCSS/Less.
 *
 *  - Tab expande a abreviação antes do cursor (configuração editor.emmetTabExpand, ligada por
 *    padrão). Não intercepta com a sugestão aberta, em modo snippet, com seleção ou sem
 *    abreviação válida (aí o Tab segue normal: ver emmet-utils.canExpandOnTab).
 *  - Sugestão "Emmet" no autocomplete com a prévia do resultado.
 *  - Comandos "Emmet: Expandir Abreviação" e "Emmet: Envolver com Abreviação" (menu Editar e paleta).
 * Os tabstops do Emmet viram tabstops do snippet do Monaco (Tab/Shift+Tab navegam).
 * A biblioteca vem de vendor/emmet/emmet.es.js (tools/setup-vendor.js), carregada sob demanda.
 */

import { getMonaco, getActiveEditor } from './editor.js';
import { registerCommands } from './command-palette.js';
import { toast } from './toast.js';
import {
  emmetContext, findAbbreviation, canExpandOnTab, expandToSnippet, snippetPreview, dedent,
} from './emmet-utils.js';

const State = window.AgzosState;
const CTX_KEY = 'agzosEmmetTab';
const TAB_WHEN = `editorTextFocus && ${CTX_KEY} && !suggestWidgetVisible && !inSnippetMode && !editorHasSelection`
  + ' && !editorHasMultipleSelections && !editorTabMovesFocus && !editorReadonly && !inlineSuggestionVisible';
const LANGS = ['html', 'css', 'scss', 'less', 'javascript', 'typescript', 'xml', 'php', 'handlebars', 'razor'];

let lib = null;
let libLoading = null;
const attached = new WeakMap(); // editor → { key, dispose[] }
let setupDone = false;

function loadLib() {
  if (lib) return Promise.resolve(lib);
  if (!libLoading) {
    libLoading = import('../vendor/emmet/emmet.es.js').then((m) => { lib = m; return m; })
      .catch((e) => { libLoading = null; throw e; });
  }
  return libLoading;
}

const tabEnabled = () => State.settings?.editor?.emmetTabExpand !== false;

/** Caminho do arquivo do modelo (o editor ativo usa modelos sem URI de arquivo). */
function pathForModel(model) {
  if (!model) return '';
  if (model.__agzosPath) return model.__agzosPath;
  const active = getActiveEditor?.();
  if (active && active.getModel?.() === model && State.activePath) return State.activePath;
  if (model.uri?.scheme === 'file') return model.uri.fsPath || model.uri.path;
  return model.uri?.path || State.activePath || '';
}

function contextFor(model) {
  if (!model) return null;
  return emmetContext({ languageId: model.getLanguageId?.(), path: pathForModel(model) });
}

function focusedEditor() {
  const monaco = getMonaco();
  const list = monaco?.editor?.getEditors?.() || [];
  return list.find((e) => e.hasTextFocus?.()) || getActiveEditor?.() || null;
}

/** Insere o snippet no lugar de `range` (um passo de desfazer). */
function insertSnippet(editor, range, snippet) {
  editor.setSelection(range);
  const ctrl = editor.getContribution?.('snippetController2');
  if (ctrl?.insert) {
    editor.pushUndoStop?.();
    ctrl.insert(snippet, { overwriteBefore: 0, overwriteAfter: 0, undoStopBefore: true, undoStopAfter: true });
  } else {
    editor.executeEdits('emmet', [{ range, text: snippetPreview(snippet), forceMoveMarkers: true }]);
  }
  editor.focus();
}

function abbreviationAtCursor(editor, ctx) {
  const model = editor?.getModel?.();
  const pos = editor?.getPosition?.();
  if (!model || !pos) return null;
  const lineText = model.getLineContent(pos.lineNumber);
  const found = findAbbreviation(lib, lineText, pos.column, ctx);
  if (!found) return null;
  return { ...found, lineText, lineNumber: pos.lineNumber };
}

function rangeOf(found) {
  return { startLineNumber: found.lineNumber, startColumn: found.start + 1, endLineNumber: found.lineNumber, endColumn: found.end + 1 };
}

/** Tab: expande se houver abreviação válida; senão, Tab normal do Monaco. */
async function onTab() {
  const editor = focusedEditor();
  if (!editor) return;
  try {
    await loadLib();
    const ctx = contextFor(editor.getModel());
    const found = ctx && tabEnabled() ? abbreviationAtCursor(editor, ctx) : null;
    const snippet = found ? canExpandOnTab(lib, found.lineText, found, ctx) : null;
    if (snippet) { insertSnippet(editor, rangeOf(found), snippet); return; }
  } catch (e) {
    console.warn('[Emmet] Tab:', e);
  }
  editor.trigger('keyboard', 'tab', null);
}

function syncContextKey(editor) {
  const st = attached.get(editor);
  if (!st) return;
  st.key.set(tabEnabled() && !!contextFor(editor.getModel()));
}

function attach(editor) {
  if (!editor || attached.has(editor) || typeof editor.createContextKey !== 'function') return;
  const monaco = getMonaco();
  const key = editor.createContextKey(CTX_KEY, false);
  const st = { key, dispose: [] };
  attached.set(editor, st);
  // addCommand vale para todos os editores (Monaco); o handler usa o editor com foco.
  editor.addCommand(monaco.KeyCode.Tab, () => { onTab(); }, TAB_WHEN);
  st.dispose.push(editor.onDidChangeModel(() => syncContextKey(editor)));
  st.dispose.push(editor.onDidChangeModelLanguage(() => syncContextKey(editor)));
  st.dispose.push(editor.onDidFocusEditorText(() => syncContextKey(editor)));
  editor.onDidDispose(() => { st.dispose.forEach((d) => d.dispose?.()); attached.delete(editor); });
  syncContextKey(editor);
}

/** Configuração mudou (Tab ligado/desligado): reavalia todos os editores. */
export function refreshEmmet() {
  const monaco = getMonaco();
  for (const ed of monaco?.editor?.getEditors?.() || []) syncContextKey(ed);
}

function registerCompletions(monaco) {
  monaco.languages.registerCompletionItemProvider(LANGS, {
    async provideCompletionItems(model, position) {
      const ctx = contextFor(model);
      if (!ctx) return { suggestions: [] };
      try { await loadLib(); } catch { return { suggestions: [] }; }
      const lineText = model.getLineContent(position.lineNumber);
      const found = findAbbreviation(lib, lineText, position.column, ctx);
      if (!found || found.end !== position.column - 1) return { suggestions: [] };
      const snippet = canExpandOnTab(lib, lineText, found, ctx);
      if (!snippet) return { suggestions: [] };
      const lang = ctx.type === 'stylesheet' ? 'css' : 'html';
      return {
        suggestions: [{
          label: { label: found.abbreviation, description: 'Emmet' },
          kind: monaco.languages.CompletionItemKind.Snippet,
          detail: 'Abreviação Emmet',
          documentation: { value: `\`\`\`${lang}\n${snippetPreview(snippet)}\n\`\`\`` },
          insertText: snippet,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          filterText: found.abbreviation,
          sortText: `0${found.abbreviation}`,
          range: { startLineNumber: position.lineNumber, startColumn: found.start + 1, endLineNumber: position.lineNumber, endColumn: position.column },
        }],
      };
    },
  });
}

function editorOrToast() {
  const editor = focusedEditor();
  if (!editor?.getModel?.()) { toast('Abra um arquivo no editor.', 'info', 2000); return null; }
  return editor;
}

function contextOrToast(editor) {
  const ctx = contextFor(editor.getModel());
  if (!ctx) toast('Emmet funciona em HTML, JSX/TSX, Vue, Svelte e CSS/SCSS/Less.', 'info', 3500);
  return ctx;
}

/** Comando "Emmet: Expandir Abreviação" (aceita qualquer abreviação válida, até `foo`). */
export async function expandAbbreviation() {
  const editor = editorOrToast();
  if (!editor) return false;
  const ctx = contextOrToast(editor);
  if (!ctx) return false;
  await loadLib();
  const found = abbreviationAtCursor(editor, ctx);
  const snippet = found ? expandToSnippet(lib, found.abbreviation, ctx) : null;
  if (!snippet) { toast('Nenhuma abreviação Emmet válida antes do cursor.', 'info', 2500); editor.focus(); return false; }
  insertSnippet(editor, rangeOf(found), snippet);
  return true;
}

/** Comando "Emmet: Envolver com Abreviação": a seleção (ou a linha) vai para dentro. */
export async function wrapWithAbbreviation(abbrArg) {
  const editor = editorOrToast();
  if (!editor) return false;
  const ctx = contextOrToast(editor);
  if (!ctx) return false;
  if (ctx.type !== 'markup') { toast('Envolver com Abreviação é para HTML/JSX.', 'info', 2500); return false; }
  const model = editor.getModel();
  let sel = editor.getSelection();
  if (!sel || sel.isEmpty()) {
    const ln = editor.getPosition().lineNumber;
    const text = model.getLineContent(ln);
    const first = text.length - text.trimStart().length;
    sel = new (getMonaco().Selection)(ln, first + 1, ln, text.length + 1);
  }
  let abbr = typeof abbrArg === 'string' ? abbrArg : null;
  if (abbr === null) {
    const { openGitDialog } = await import('./git-dialog.js');
    const res = await openGitDialog({
      id: 'emmet-wrap-dialog',
      title: 'Envolver com Abreviação',
      description: 'O texto selecionado vai para dentro do resultado. Ex.: div.card, ul>li*, a[href=#]',
      icon: 'code',
      submitLabel: 'Envolver',
      fields: [{ name: 'abbr', label: 'Abreviação Emmet', required: true, placeholder: 'ex.: div.card' }],
      onSubmit: async ({ abbr: v }) => String(v || '').trim(),
    });
    if (!res) { editor.focus(); return false; }
    abbr = res;
  }
  await loadLib();
  const { lines } = dedent(model.getValueInRange(sel));
  // `li*` sem número repete por linha; senão o texto inteiro vai para o elemento mais interno.
  const text = /\*(?!\d)/.test(abbr) ? lines.filter((l) => l.trim()) : lines.join('\n');
  const snippet = expandToSnippet(lib, abbr, ctx, { text });
  if (!snippet) { toast(`Abreviação inválida: ${abbr}`, 'error', 3000); editor.focus(); return false; }
  insertSnippet(editor, sel, snippet);
  return true;
}

export function setupEmmet() {
  if (setupDone) return;
  const monaco = getMonaco();
  if (!monaco) return;
  setupDone = true;
  for (const ed of monaco.editor.getEditors?.() || []) attach(ed);
  monaco.editor.onDidCreateEditor((ed) => setTimeout(() => attach(ed), 0));
  registerCompletions(monaco);
  registerCommands([
    { id: 'emmet.expand', label: 'Emmet: Expandir Abreviação', run: () => expandAbbreviation() },
    { id: 'emmet.wrap', label: 'Emmet: Envolver com Abreviação', run: () => wrapWithAbbreviation() },
  ]);
  // Carrega a biblioteca logo (o primeiro Tab não espera a importação).
  loadLib().catch((e) => console.warn('[Emmet] biblioteca indisponível:', e?.message || e));
  window.addEventListener('agzos:active-file-changed', () => refreshEmmet());
}

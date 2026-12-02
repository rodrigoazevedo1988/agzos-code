/**
 * Localizar/Substituir nos Arquivos (painel BUSCAR).
 *
 * A busca roda no main (ipc/search.js → window.agzos.search): pasta local ou remota (SSH),
 * maiúsculas/minúsculas, palavra inteira, regex com grupos ($1), incluir/excluir por glob.
 * Arquivos abertos com alterações não salvas entram com o texto do editor (overlays).
 * Workspace com várias pastas: busca em cada raiz (globs relativos a cada uma) e agrupa
 * os resultados por pasta; a substituição vai num único pedido (um só "Desfazer").
 *
 * Substituir (Ctrl+Shift+H ou a seta ao lado da busca): prévia riscado → novo em cada
 * ocorrência; substituir uma ocorrência, um arquivo ou tudo (com confirmação) e diff de prévia
 * por arquivo. Arquivo aberto com alterações não salvas → troca no modelo do Monaco (Ctrl+Z
 * desfaz); os demais → gravação no main (histórico local antes; "Desfazer" no aviso).
 */

import { openFile, getActiveEditor, handleExternalChange, languageForPath, isUntitled } from './editor.js';
import { registerCommands } from './command-palette.js';
import { lucideIcon } from './lucide.js';
import { toast, toastAction } from './toast.js';
import { renderTabs } from './tabs.js';
import { folderLabel } from './workspace-utils.js';

const State = window.AgzosState;
const MIN_QUERY = 2;
const MAX_MATCHES = 2000; // mesmo limite do main (ipc/search.js), somado entre as pastas

const opts = {
  query: '', replace: '', replaceOpen: false,
  isRegex: false, matchCase: false, wholeWord: false,
  include: '', exclude: '', scopeOpen: false,
};

let els = null;
let debounceTimer = null;
let seq = 0;
let last = null; // { files, total, truncated } da busca exibida
let dismissed = new Set();
let undoToast = null; // aviso com "Desfazer" da última substituição gravada no disco // `${path}` ou `${path}|${line}:${col}` descartados da lista

const api = () => window.agzos.search;

/* -------------------------------------------------------------------------- */
/*  Montagem                                                                  */
/* -------------------------------------------------------------------------- */

function ensureStylesheet() {
  if (document.getElementById('search-replace-css')) return;
  const link = document.createElement('link');
  link.id = 'search-replace-css';
  link.rel = 'stylesheet';
  link.href = 'styles/search-replace.css';
  document.head.append(link);
}

function iconBtn({ cls, icon, title, onClick, toggle = false }) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `sr-icon-btn ${cls || ''}`.trim();
  b.title = title;
  b.setAttribute('aria-label', title);
  if (toggle) b.setAttribute('aria-pressed', 'false');
  b.append(lucideIcon(icon, { size: 14 }));
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick?.(e); });
  return b;
}

function textInput(id, placeholder, label) {
  const i = document.createElement('input');
  i.type = 'text';
  i.id = id;
  i.placeholder = placeholder;
  i.setAttribute('aria-label', label);
  i.spellcheck = false;
  i.autocomplete = 'off';
  return i;
}

export function setupSearch() {
  const panel = document.getElementById('panel-search');
  const input = document.getElementById('search-text');
  const results = document.getElementById('search-results');
  if (!panel || !input || !results) return;
  ensureStylesheet();
  input.setAttribute('aria-label', 'Buscar');
  input.placeholder = 'Buscar';
  input.spellcheck = false;

  const form = document.createElement('div');
  form.className = 'sr-form';
  const toggle = iconBtn({ cls: 'sr-toggle', icon: 'chevron-right', title: 'Alternar Substituir (Ctrl+Shift+H)', onClick: () => setReplaceOpen(!opts.replaceOpen, { focus: true }) });
  toggle.setAttribute('aria-expanded', 'false');
  const fields = document.createElement('div');
  fields.className = 'sr-fields';

  const findRow = document.createElement('div');
  findRow.className = 'sr-row sr-find-row';
  const findBox = document.createElement('div');
  findBox.className = 'sr-input-box';
  const caseBtn = iconBtn({ cls: 'sr-opt sr-opt-case', icon: 'case-sensitive', title: 'Diferenciar Maiúsculas de Minúsculas', toggle: true, onClick: () => toggleOpt('matchCase') });
  const wordBtn = iconBtn({ cls: 'sr-opt sr-opt-word', icon: 'whole-word', title: 'Coincidir Palavra Inteira', toggle: true, onClick: () => toggleOpt('wholeWord') });
  const regexBtn = iconBtn({ cls: 'sr-opt sr-opt-regex', icon: 'regex', title: 'Usar Expressão Regular', toggle: true, onClick: () => toggleOpt('isRegex') });
  findBox.append(input, caseBtn, wordBtn, regexBtn);
  findRow.append(findBox);

  const replaceRow = document.createElement('div');
  replaceRow.className = 'sr-row sr-replace-row';
  replaceRow.hidden = true;
  const replaceBox = document.createElement('div');
  replaceBox.className = 'sr-input-box';
  const replaceInput = textInput('search-replace', 'Substituir', 'Substituir');
  replaceBox.append(replaceInput);
  const replaceAllBtn = iconBtn({ cls: 'sr-replace-all', icon: 'replace-all', title: 'Substituir Tudo (Ctrl+Alt+Enter)', onClick: () => replaceAll() });
  replaceRow.append(replaceBox, replaceAllBtn);

  fields.append(findRow, replaceRow);
  form.append(toggle, fields);

  const scopeToggle = iconBtn({ cls: 'sr-scope-toggle', icon: 'ellipsis', title: 'Alternar Detalhes da Pesquisa', onClick: () => setScopeOpen(!opts.scopeOpen) });
  scopeToggle.setAttribute('aria-expanded', 'false');
  const scope = document.createElement('div');
  scope.className = 'sr-scope';
  scope.hidden = true;
  const includeInput = textInput('search-include', 'ex.: *.ts, src/**/include', 'Arquivos a incluir');
  const excludeInput = textInput('search-exclude', 'ex.: *.min.js, vendor', 'Arquivos a excluir');
  const incLabel = document.createElement('label');
  incLabel.className = 'sr-scope-label';
  incLabel.textContent = 'arquivos a incluir';
  incLabel.htmlFor = 'search-include';
  const excLabel = document.createElement('label');
  excLabel.className = 'sr-scope-label';
  excLabel.textContent = 'arquivos a excluir';
  excLabel.htmlFor = 'search-exclude';
  scope.append(incLabel, includeInput, excLabel, excludeInput);

  const scopeBar = document.createElement('div');
  scopeBar.className = 'sr-scope-bar';
  scopeBar.append(scopeToggle);

  const summary = document.createElement('div');
  summary.className = 'sr-summary';
  summary.setAttribute('role', 'status');
  summary.setAttribute('aria-live', 'polite');

  panel.insertBefore(form, results);
  panel.insertBefore(scopeBar, results);
  panel.insertBefore(scope, results);
  panel.insertBefore(summary, results);
  results.setAttribute('role', 'tree');
  results.setAttribute('aria-label', 'Resultados da pesquisa');

  els = { panel, input, results, toggle, replaceRow, replaceInput, caseBtn, wordBtn, regexBtn, scope, scopeToggle, includeInput, excludeInput, summary };

  const schedule = (ms = 250) => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => runSearch(), ms);
  };
  input.addEventListener('input', () => { opts.query = input.value; schedule(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); schedule(0); }
  });
  replaceInput.addEventListener('input', () => { opts.replace = replaceInput.value; schedule(); });
  replaceInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.ctrlKey && e.altKey) { e.preventDefault(); replaceAll(); }
  });
  includeInput.addEventListener('input', () => { opts.include = includeInput.value; schedule(400); });
  excludeInput.addEventListener('input', () => { opts.exclude = excludeInput.value; schedule(400); });

  registerCommands([
    { id: 'search.replaceInFiles', label: 'Pesquisar: Substituir nos Arquivos', hint: 'Ctrl+Shift+H', run: openReplaceInFiles },
    { id: 'search.replaceAllInFiles', label: 'Pesquisar: Substituir Tudo nos Arquivos', run: () => replaceAll() },
  ]);

  // Pasta trocada: resultados antigos não valem mais.
  window.addEventListener('agzos:workspace-changed', () => { last = null; dismissed = new Set(); renderResults(); });
}

function toggleOpt(key) {
  opts[key] = !opts[key];
  syncOptButtons();
  runSearch();
}

function syncOptButtons() {
  if (!els) return;
  els.caseBtn.setAttribute('aria-pressed', String(opts.matchCase));
  els.wordBtn.setAttribute('aria-pressed', String(opts.wholeWord));
  els.regexBtn.setAttribute('aria-pressed', String(opts.isRegex));
}

function setReplaceOpen(open, { focus = false } = {}) {
  if (!els) return;
  opts.replaceOpen = !!open;
  els.replaceRow.hidden = !open;
  els.toggle.setAttribute('aria-expanded', String(!!open));
  els.toggle.replaceChildren(lucideIcon(open ? 'chevron-down' : 'chevron-right', { size: 14 }));
  els.panel.classList.toggle('sr-replace-open', !!open);
  if (focus) (open ? els.replaceInput : els.input).focus();
  renderResults();
}

function setScopeOpen(open) {
  if (!els) return;
  opts.scopeOpen = !!open;
  els.scope.hidden = !open;
  els.scopeToggle.setAttribute('aria-expanded', String(!!open));
}

function switchToSearchView() {
  document.querySelector('.activity-btn[data-view="search"]')?.click();
}

/** Ctrl+Shift+H: abre a busca com o campo Substituir (seleção de uma linha vira o termo). */
export function openReplaceInFiles() {
  switchToSearchView();
  if (!els) return;
  const ed = getActiveEditor?.();
  const sel = ed?.getSelection?.();
  const model = ed?.getModel?.();
  if (sel && model && !sel.isEmpty() && sel.startLineNumber === sel.endLineNumber) {
    const text = model.getValueInRange(sel);
    if (text.trim()) {
      els.input.value = text;
      opts.query = text;
    }
  }
  setReplaceOpen(true);
  setTimeout(() => {
    if (opts.query) { els.replaceInput.focus(); els.replaceInput.select(); runSearch(); } else els.input.focus();
  }, 50);
}

/* -------------------------------------------------------------------------- */
/*  Busca                                                                     */
/* -------------------------------------------------------------------------- */

function normPath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
}

/** Caminho como está em State.files (aceita separadores diferentes). */
function openKeyFor(p) {
  if (State.files?.has(p)) return p;
  const target = normPath(p);
  const win = /^[a-z]:/i.test(target);
  for (const key of State.files?.keys?.() || []) {
    const k = normPath(key);
    if (k === target || (win && k.toLowerCase() === target.toLowerCase())) return key;
  }
  return null;
}

/** Arquivos abertos com alterações não salvas (texto do editor). */
function dirtyOverlays() {
  const out = {};
  for (const [p, f] of State.files || []) {
    if (!f?.dirty || f.viewer || isUntitled(p) || typeof f.content !== 'string') continue;
    out[p] = activeTextFor(p) ?? f.content;
  }
  return out;
}

function activeModelFor(p) {
  if (!p || p !== State.activePath) return null;
  const model = getActiveEditor?.()?.getModel?.();
  return model || null;
}

function activeTextFor(p) {
  const model = activeModelFor(p);
  return model ? model.getValue() : null;
}

function searchOptions(extra = {}) {
  return {
    query: opts.query,
    isRegex: opts.isRegex, matchCase: opts.matchCase, wholeWord: opts.wholeWord,
    include: opts.include, exclude: opts.exclude,
    ...extra,
  };
}

function hint(text) {
  const p = document.createElement('p');
  p.className = 'hint';
  p.textContent = text;
  return p;
}

export async function runSearch() {
  if (!els) return;
  clearTimeout(debounceTimer);
  const my = ++seq;
  const query = opts.query;
  dismissed = new Set();
  if (!query || query.length < MIN_QUERY) {
    last = null;
    els.summary.textContent = '';
    els.results.replaceChildren(hint(`Digite ao menos ${MIN_QUERY} caracteres.`));
    return;
  }
  if (!State.workspaceRoot) {
    last = null;
    els.summary.textContent = '';
    els.results.replaceChildren(hint('Abra uma pasta primeiro.'));
    return;
  }
  // Workspace com várias pastas: busca em cada raiz (local ou SSH), na ordem do workspace.
  // Incluir/excluir valem relativos a cada raiz; o main confere cada uma no guard.
  const roots = searchRoots();
  const anyRemote = roots.some((r) => String(r.path).startsWith('ssh://'));
  els.summary.textContent = anyRemote ? 'Buscando no host…' : 'Buscando…';
  const overlays = dirtyOverlays();
  const agg = { files: [], total: 0, truncated: false, multi: roots.length > 1, errors: [] };
  for (const r of roots) {
    if (agg.total >= MAX_MATCHES) { agg.truncated = true; break; }
    const remote = String(r.path).startsWith('ssh://');
    let res;
    try {
      res = await api().find(r.path, searchOptions({
        replace: opts.replaceOpen ? opts.replace : undefined,
        overlays,
        maxMatches: MAX_MATCHES - agg.total,
      }));
    } catch (e) {
      if (my !== seq) return;
      const msg = cleanError(e);
      // Erro da própria busca (regex inválida) vale para todas as pastas: mostra e para.
      if (/Expressão regular inválida|Digite o texto|Busca muito longa/.test(msg)) {
        last = null;
        els.summary.textContent = '';
        els.results.replaceChildren(hint(msg));
        return;
      }
      agg.errors.push(`${remote ? 'Falha na busca remota' : 'Falha na busca'}${agg.multi ? ` (${folderLabel(r)})` : ''}: ${msg}`);
      continue;
    }
    if (my !== seq || res?.cancelled) return;
    for (const f of res.files) agg.files.push({ ...f, root: r.path, folder: folderLabel(r) });
    agg.total += res.total;
    agg.truncated = agg.truncated || !!res.truncated;
  }
  if (my !== seq) return;
  last = agg;
  renderResults();
}

/** Raízes do workspace ([{ path, name? }]); pasta única → só ela. */
function searchRoots() {
  const folders = Array.isArray(State.workspaceFolders) && State.workspaceFolders.length
    ? State.workspaceFolders
    : (State.workspaceRoot ? [{ path: State.workspaceRoot }] : []);
  return folders.filter((f) => f && f.path);
}

function cleanError(e) {
  return String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

/* -------------------------------------------------------------------------- */
/*  Lista de resultados                                                       */
/* -------------------------------------------------------------------------- */

function visibleFiles() {
  if (!last?.files) return [];
  const out = [];
  for (const f of last.files) {
    if (dismissed.has(f.path)) continue;
    const matches = f.matches.filter((m) => !dismissed.has(`${f.path}|${m.line}:${m.col}`));
    if (matches.length) out.push({ ...f, matches });
  }
  return out;
}

function plural(n, um, varios) {
  return `${n} ${n === 1 ? um : varios}`;
}

function renderSummary(files) {
  const total = files.reduce((n, f) => n + f.matches.length, 0);
  if (!total) { els.summary.textContent = ''; return; }
  let text = `${plural(total, 'resultado', 'resultados')} em ${plural(files.length, 'arquivo', 'arquivos')}`;
  if (last?.truncated) text += ' — lista limitada; refine a busca para ver o restante';
  els.summary.textContent = text;
}

function renderResults() {
  if (!els) return;
  if (!last) return;
  const files = visibleFiles();
  renderSummary(files);
  const errors = (last.errors || []).map((m) => hint(m));
  if (!files.length) {
    els.results.replaceChildren(...errors, hint('Nenhum resultado.'));
    return;
  }
  const showReplace = opts.replaceOpen;
  const frag = document.createDocumentFragment();
  frag.append(...errors);
  let currentRoot = null;
  for (const f of files) {
    // Várias pastas: cabeçalho da pasta antes dos arquivos dela.
    if (last.multi && f.root !== currentRoot) {
      currentRoot = f.root;
      frag.append(renderFolderHead(f, files.filter((x) => x.root === f.root)));
    }
    frag.append(renderFile(f, showReplace));
  }
  els.results.replaceChildren(frag);
}

function renderFolderHead(f, filesOfRoot) {
  const head = document.createElement('div');
  head.className = 'sr-folder';
  head.dataset.root = f.root;
  head.title = f.root;
  const name = document.createElement('span');
  name.className = 'sr-folder-name';
  name.textContent = f.folder;
  const count = document.createElement('span');
  count.className = 'sr-count';
  count.textContent = String(filesOfRoot.reduce((n, x) => n + x.matches.length, 0));
  head.append(lucideIcon('folder', { size: 14 }), name, count);
  return head;
}

function splitRel(rel) {
  const i = rel.lastIndexOf('/');
  return i === -1 ? { name: rel, dir: '' } : { name: rel.slice(i + 1), dir: rel.slice(0, i) };
}

function renderFile(f, showReplace) {
  const group = document.createElement('div');
  group.className = 'sr-file';
  group.dataset.path = f.path;
  group.setAttribute('role', 'treeitem');
  group.setAttribute('aria-expanded', 'true');

  const head = document.createElement('div');
  head.className = 'sr-file-head';
  const chev = document.createElement('span');
  chev.className = 'sr-chev';
  chev.append(lucideIcon('chevron-down', { size: 14 }));
  const { name, dir } = splitRel(f.rel);
  const nameEl = document.createElement('span');
  nameEl.className = 'sr-file-name';
  nameEl.textContent = name;
  const dirEl = document.createElement('span');
  dirEl.className = 'sr-file-dir';
  dirEl.textContent = dir;
  const count = document.createElement('span');
  count.className = 'sr-count';
  count.textContent = String(f.matches.length);
  const actions = document.createElement('span');
  actions.className = 'sr-actions';
  if (showReplace) {
    actions.append(
      iconBtn({ cls: 'sr-diff', icon: 'file-diff', title: 'Prévia das Substituições (diff)', onClick: () => previewFile(f) }),
      iconBtn({ cls: 'sr-replace-file', icon: 'replace-all', title: 'Substituir Tudo neste Arquivo', onClick: () => replaceTargets([{ path: f.path, only: f.matches.map((m) => ({ line: m.line, col: m.col, text: m.match })) }]) }),
    );
  }
  actions.append(iconBtn({ cls: 'sr-dismiss', icon: 'x', title: 'Descartar', onClick: () => { dismissed.add(f.path); renderResults(); } }));
  head.append(chev, nameEl, dirEl, count, actions);
  head.title = f.rel;

  const list = document.createElement('div');
  list.className = 'sr-file-matches';
  list.setAttribute('role', 'group');
  for (const m of f.matches) list.append(renderMatch(f, m, showReplace));

  head.addEventListener('click', () => {
    const collapsed = group.classList.toggle('collapsed');
    group.setAttribute('aria-expanded', String(!collapsed));
    chev.replaceChildren(lucideIcon(collapsed ? 'chevron-right' : 'chevron-down', { size: 14 }));
  });
  group.append(head, list);
  return group;
}

function renderMatch(f, m, showReplace) {
  const row = document.createElement('div');
  row.className = 'search-hit sr-match';
  row.setAttribute('role', 'treeitem');
  row.tabIndex = 0;
  row.dataset.line = String(m.line);
  row.dataset.col = String(m.col);
  // Para leitores de tela (e testes): caminho:linha da ocorrência.
  const label = document.createElement('span');
  label.className = 'sr-only';
  label.textContent = `${last?.multi && f.folder ? `${f.folder}/` : ''}${f.rel}:${m.line} `;
  const ln = document.createElement('span');
  ln.className = 'sr-line-no';
  ln.textContent = String(m.line);
  const text = document.createElement('span');
  text.className = 'line sr-line';
  const before = document.createTextNode(m.before);
  const after = document.createTextNode(m.after);
  if (showReplace) {
    const del = document.createElement('del');
    del.className = 'sr-old';
    del.textContent = m.match;
    const ins = document.createElement('ins');
    ins.className = 'sr-new';
    ins.textContent = m.replacement ?? opts.replace;
    text.append(before, del, ins, after);
  } else {
    const mark = document.createElement('mark');
    mark.className = 'sr-hl';
    mark.textContent = m.match;
    text.append(before, mark, after);
  }
  const actions = document.createElement('span');
  actions.className = 'sr-actions';
  if (showReplace) {
    actions.append(iconBtn({
      cls: 'sr-replace-one', icon: 'replace', title: 'Substituir',
      onClick: () => replaceTargets([{ path: f.path, only: [{ line: m.line, col: m.col, text: m.match }] }]),
    }));
  }
  actions.append(iconBtn({ cls: 'sr-dismiss', icon: 'x', title: 'Descartar', onClick: () => { dismissed.add(`${f.path}|${m.line}:${m.col}`); renderResults(); } }));
  row.append(label, ln, text, actions);
  row.title = `${f.rel}:${m.line}`;
  const go = () => revealMatch(f.path, m);
  row.addEventListener('click', go);
  row.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  return row;
}

async function revealMatch(p, m) {
  await openFile(p);
  const ed = getActiveEditor?.();
  if (!ed) return;
  setTimeout(() => {
    const range = { startLineNumber: m.line, startColumn: m.col + 1, endLineNumber: m.line, endColumn: m.col + 1 + m.len };
    ed.setSelection(range);
    ed.revealRangeInCenter(range);
  }, 50);
}

/* -------------------------------------------------------------------------- */
/*  Substituir                                                                */
/* -------------------------------------------------------------------------- */

async function previewFile(f) {
  const { showDiff } = await import('./diff-view.js');
  const key = openKeyFor(f.path);
  const file = key ? State.files.get(key) : null;
  const text = file?.dirty ? (activeTextFor(key) ?? file.content) : undefined;
  const only = f.matches.map((m) => ({ line: m.line, col: m.col, text: m.match }));
  let pv;
  try {
    pv = await api().preview(f.path, searchOptions({ replace: opts.replace, text, only }));
  } catch (e) { toast(cleanError(e), 'error'); return; }
  const ok = await showDiff({
    title: `Prévia: ${f.rel} (${plural(pv.count, 'substituição', 'substituições')})`,
    original: pv.original, modified: pv.modified, language: languageForPath(f.path),
    applyLabel: 'Substituir neste Arquivo',
  });
  if (ok) await replaceTargets([{ path: f.path, only }]);
}

async function confirmReplace(count, files) {
  const { confirmGit } = await import('./git-dialog.js');
  const what = opts.replace ? `por “${opts.replace}”` : 'por nada (as ocorrências serão apagadas)';
  return confirmGit({
    title: 'Substituir Tudo',
    message: `Substituir ${plural(count, 'ocorrência', 'ocorrências')} em ${plural(files, 'arquivo', 'arquivos')} ${what}? Arquivos abertos com alterações não salvas mudam só no editor (Ctrl+Z desfaz); os demais são gravados no disco e ficam no Histórico Local.`,
    confirmLabel: 'Substituir',
  });
}

export async function replaceAll() {
  if (!els) return;
  if (!last) await runSearch();
  const files = visibleFiles();
  if (!files.length) { toast('Nada para substituir.', 'info', 1500); return; }
  const count = files.reduce((n, f) => n + f.matches.length, 0);
  if (!(await confirmReplace(count, files.length))) return;
  // Só o que está na tela (descartadas ficam de fora); cada ocorrência é conferida no main.
  const targets = files.map((f) => ({ path: f.path, only: f.matches.map((m) => ({ line: m.line, col: m.col, text: m.match })) }));
  await replaceTargets(targets);
}

/** Troca no editor (arquivo aberto com alterações): edits no modelo, um passo de desfazer. */
async function replaceInEditor(key, target) {
  const file = State.files.get(key);
  const model = activeModelFor(key);
  const text = model ? model.getValue() : file.content;
  const res = await api().replaceText(text, searchOptions({ replace: opts.replace, only: target.only || null }));
  if (!res.count) return 0;
  if (model) {
    const ops = res.edits.map((e) => ({
      range: { startLineNumber: e.line, startColumn: e.col + 1, endLineNumber: e.line, endColumn: e.col + 1 + e.len },
      text: e.text,
    }));
    model.pushStackElement();
    model.pushEditOperations(getActiveEditor()?.getSelections?.() || [], ops, () => null);
    model.pushStackElement();
  } else {
    file.content = res.text;
    file.dirty = true;
    renderTabs();
  }
  return res.count;
}

async function replaceTargets(targets) {
  if (!State.workspaceRoot || !targets.length) return;
  let inEditor = 0;
  let inEditorFiles = 0;
  const disk = [];
  try {
    for (const t of targets) {
      const key = openKeyFor(t.path);
      const file = key ? State.files.get(key) : null;
      if (file?.dirty && !file.viewer) {
        const n = await replaceInEditor(key, t);
        if (n) { inEditor += n; inEditorFiles++; }
      } else disk.push(t);
    }
    let res = { count: 0, files: 0, written: [], skipped: [], stale: 0, opId: null };
    // Um pedido para todas as raízes: cada caminho é conferido no guard; um só "Desfazer".
    if (disk.length) res = await api().replace(State.workspaceRoot, searchOptions({ replace: opts.replace, targets: disk }));
    // Abertos e limpos: recarrega do disco (o Ctrl+Z do editor também desfaz).
    for (const p of res.written) {
      if (openKeyFor(p)) { try { await handleExternalChange(p); } catch { /* fechado */ } }
    }
    reportReplace({ ...res, count: res.count + inEditor, files: res.files + inEditorFiles, inEditorFiles });
  } catch (e) {
    toast(`Falha ao substituir: ${cleanError(e)}`, 'error', 6000);
  }
  await runSearch();
}

function reportReplace({ count, files, skipped, stale, opId, inEditorFiles }) {
  if (!count) {
    toast(stale ? 'Os arquivos mudaram desde a busca; nada foi substituído. Busque de novo.' : 'Nada foi substituído.', 'info', 4000);
    return;
  }
  let msg = `${plural(count, 'ocorrência substituída', 'ocorrências substituídas')} em ${plural(files, 'arquivo', 'arquivos')}.`;
  if (inEditorFiles) msg += ` ${plural(inEditorFiles, 'arquivo aberto mudou', 'arquivos abertos mudaram')} só no editor (salve para gravar).`;
  if (skipped?.length) {
    const names = skipped.slice(0, 3).map((s) => `${String(s.path).split(/[\\/]/).pop()} (${s.reason})`).join(', ');
    msg += ` Ignorados: ${names}${skipped.length > 3 ? '…' : ''}.`;
  }
  // Só a última substituição pode ser desfeita: o aviso anterior sai.
  undoToast?.remove();
  undoToast = null;
  if (opId) {
    undoToast = toastAction(msg, { label: 'Desfazer', onClick: () => undoReplace(opId), type: 'success', duration: 15000 });
  } else toast(msg, 'success', 5000);
}

async function undoReplace(opId) {
  try {
    const res = await api().undoReplace(opId);
    for (const p of res.restored) {
      if (openKeyFor(p)) { try { await handleExternalChange(p); } catch { /* fechado */ } }
    }
    let msg = `Substituição desfeita em ${plural(res.restored.length, 'arquivo', 'arquivos')}.`;
    if (res.skipped.length) msg += ` ${plural(res.skipped.length, 'arquivo mudou', 'arquivos mudaram')} depois e ${res.skipped.length === 1 ? 'ficou' : 'ficaram'} como está (use o Histórico Local).`;
    toast(msg, res.skipped.length ? 'info' : 'success', 6000);
  } catch (e) {
    toast(cleanError(e), 'error', 5000);
  }
  await runSearch();
}

/** Para testes e2e. */
export const __searchState = { opts, get last() { return last; } };

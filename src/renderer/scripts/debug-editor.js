/**
 * Depurador no editor (Monaco): pontos de interrupção na margem e linha atual da pausa.
 *
 * Funciona por modelo/arquivo e em QUALQUER editor Monaco (grupos de editor, diff…):
 * pega os editores já criados (monaco.editor.getEditors) e os novos (onDidCreateEditor).
 * O caminho do modelo vem de (na ordem): model.__agzosPath, URI file://, ou
 * State.activePath quando o editor é o ativo (editor.js de hoje cria modelos sem URI).
 * Gancho para quem cria modelos: setModelPath(model, path).
 */

const State = window.AgzosState;

let monaco = null;
let ctx = null; // { store, getCurrent, getVerified, onToggle, onEditBreakpoint, getActiveEditor, isActive }
const attached = new Map(); // editor → { bpDecos, currentDecos, hoverDecos, bpIds: [], disposables }
let hoverLine = null;
let menuEl = null;

/** Liga um modelo a um caminho de arquivo (para quem cria modelos sem URI de arquivo). */
export function setModelPath(model, path) {
  if (model) model.__agzosPath = path;
}

function pathOf(editor) {
  const model = editor.getModel?.();
  if (!model) return null;
  if (model.__agzosPath) return model.__agzosPath;
  if (model.uri?.scheme === 'file' && model.uri.fsPath) return model.uri.fsPath;
  if (ctx.getActiveEditor?.() === editor) return State.activePath || null;
  return null;
}

const kindClass = (bp) => {
  if (bp.logMessage) return 'log';
  if (bp.condition || bp.hitCondition) return 'cond';
  return 'plain';
};

function bpDecoration(bp, verified) {
  const state = !bp.enabled ? 'disabled' : ctx.isActive() && !verified ? 'unverified' : 'on';
  const kindLabel = bp.logMessage ? 'Ponto de log' : bp.condition || bp.hitCondition ? 'Ponto de interrupção condicional' : 'Ponto de interrupção';
  const lines = [`**${kindLabel}**${bp.enabled ? '' : ' (desabilitado)'}`];
  if (bp.condition) lines.push(`Condição: \`${bp.condition}\``);
  if (bp.hitCondition) lines.push(`Contagem de acertos: \`${bp.hitCondition}\``);
  if (bp.logMessage) lines.push(`Mensagem: \`${bp.logMessage}\``);
  if (state === 'unverified') lines.push('_Ainda não vinculado ao código em execução._');
  return {
    range: new monaco.Range(bp.line, 1, bp.line, 1),
    options: {
      glyphMarginClassName: `debug-bp-glyph debug-bp-${kindClass(bp)} debug-bp-${state}`,
      glyphMarginHoverMessage: { value: lines.join('  \n') },
      stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
    },
  };
}

function refresh(editor) {
  const st = attached.get(editor);
  if (!st || !editor.getModel()) return;
  const path = pathOf(editor);
  const bps = path ? ctx.store.forFile(path) : [];
  const maxLine = editor.getModel().getLineCount();
  const visible = bps.filter((b) => b.line <= maxLine);
  st.bpIds = visible.map((b) => b.id);
  st.bpDecos.set(visible.map((b) => bpDecoration(b, ctx.getVerified(b.id))));
  const cur = ctx.getCurrent();
  const curDecos = [];
  if (cur && path && cur.path && samePath(cur.path, path) && cur.line <= maxLine) {
    curDecos.push({
      range: new monaco.Range(cur.line, 1, cur.line, 1),
      options: {
        isWholeLine: true,
        className: cur.top ? 'debug-current-line' : 'debug-frame-line',
        glyphMarginClassName: cur.top ? 'debug-current-arrow' : 'debug-frame-arrow',
        stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
      },
    });
  }
  st.currentDecos.set(curDecos);
}

const samePath = (a, b) => (State.platform === 'win32' ? String(a).toLowerCase() === String(b).toLowerCase() : a === b);

/** Linhas novas dos pontos depois de editar o texto (as decorações acompanham as edições). */
function trackEdits(editor) {
  const st = attached.get(editor);
  const path = pathOf(editor);
  const model = editor.getModel();
  if (!st || !path || !model) return;
  const ranges = st.bpDecos.getRanges();
  const moves = [];
  st.bpIds.forEach((id, i) => { if (ranges[i]) moves.push({ id, line: ranges[i].startLineNumber }); });
  if (moves.length) ctx.store.moveLines(path, moves);
}

function setHover(editor, line) {
  const st = attached.get(editor);
  if (!st) return;
  if (hoverLine?.editor === editor && hoverLine.line === line) return;
  for (const [ed, s] of attached) if (ed !== editor) s.hoverDecos.clear();
  hoverLine = line ? { editor, line } : null;
  const path = pathOf(editor);
  if (!line || !path || ctx.store.at(path, line)) { st.hoverDecos.clear(); return; }
  st.hoverDecos.set([{ range: new monaco.Range(line, 1, line, 1), options: { glyphMarginClassName: 'debug-bp-glyph debug-bp-hint' } }]);
}

function closeMenu() {
  menuEl?.remove();
  menuEl = null;
}

function openMenu(x, y, items) {
  closeMenu();
  menuEl = document.createElement('div');
  menuEl.className = 'debug-ctx-menu';
  menuEl.setAttribute('role', 'menu');
  for (const it of items) {
    if (it === '-') { menuEl.append(Object.assign(document.createElement('div'), { className: 'debug-ctx-sep' })); continue; }
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.textContent = it.label;
    b.addEventListener('click', () => { closeMenu(); it.run(); });
    menuEl.append(b);
  }
  document.body.append(menuEl);
  const r = menuEl.getBoundingClientRect();
  menuEl.style.left = `${Math.min(x, window.innerWidth - r.width - 8)}px`;
  menuEl.style.top = `${Math.min(y, window.innerHeight - r.height - 8)}px`;
  menuEl.querySelector('button')?.focus();
  setTimeout(() => {
    const off = (e) => {
      if (menuEl && !menuEl.contains(e.target)) { closeMenu(); document.removeEventListener('mousedown', off, true); }
    };
    document.addEventListener('mousedown', off, true);
  }, 0);
  menuEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
    const btns = [...menuEl.querySelectorAll('button')];
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus(); }
  });
}

function gutterMenu(editor, line, x, y) {
  const path = pathOf(editor);
  if (!path) return;
  const bp = ctx.store.at(path, line);
  const items = bp
    ? [
      { label: 'Remover Ponto de Interrupção', run: () => ctx.store.remove(bp.id) },
      { label: 'Editar Ponto de Interrupção…', run: () => ctx.onEditBreakpoint(path, line, 'condition') },
      { label: bp.enabled ? 'Desabilitar Ponto de Interrupção' : 'Habilitar Ponto de Interrupção', run: () => ctx.store.setEnabled(bp.id, !bp.enabled) },
    ]
    : [
      { label: 'Adicionar Ponto de Interrupção', run: () => ctx.store.set(path, line) },
      { label: 'Adicionar Ponto de Interrupção Condicional…', run: () => ctx.onEditBreakpoint(path, line, 'condition') },
      { label: 'Adicionar Ponto de Log…', run: () => ctx.onEditBreakpoint(path, line, 'log') },
    ];
  openMenu(x, y, items);
}

function attach(editor) {
  if (attached.has(editor) || !editor.getModel) return;
  // Editor de diff/embutido sem margem própria também recebe a margem de glifos.
  try { editor.updateOptions({ glyphMargin: true }); } catch { /* editor somente leitura */ }
  const st = {
    bpDecos: editor.createDecorationsCollection(),
    currentDecos: editor.createDecorationsCollection(),
    hoverDecos: editor.createDecorationsCollection(),
    bpIds: [],
    disposables: [],
  };
  attached.set(editor, st);
  const T = monaco.editor.MouseTargetType;
  const isGutter = (t) => t?.type === T.GUTTER_GLYPH_MARGIN || (t?.type === T.GUTTER_LINE_DECORATIONS);
  st.disposables.push(
    editor.onMouseDown((e) => {
      if (!isGutter(e.target) || !e.target.position) return;
      const line = e.target.position.lineNumber;
      const path = pathOf(editor);
      if (!path) return;
      if (e.event.rightButton) {
        e.event.preventDefault();
        gutterMenu(editor, line, e.event.posx, e.event.posy);
        return;
      }
      if (e.event.leftButton) ctx.onToggle(path, line);
    }),
    editor.onMouseMove((e) => setHover(editor, isGutter(e.target) ? e.target.position?.lineNumber : null)),
    editor.onMouseLeave(() => setHover(editor, null)),
    editor.onDidChangeModel(() => { st.bpDecos.clear(); st.currentDecos.clear(); setTimeout(() => refresh(editor), 0); }),
    editor.onDidChangeModelContent(() => trackEdits(editor)),
    editor.onContextMenu?.((e) => { if (isGutter(e.target)) closeMenu(); }) || { dispose() {} },
  );
  editor.onDidDispose(() => {
    for (const d of st.disposables) d?.dispose?.();
    attached.delete(editor);
  });
  refresh(editor);
}

/** Redesenha pontos e linha atual em todos os editores. */
export function refreshDebugDecorations() {
  for (const ed of attached.keys()) refresh(ed);
}

/** Linha do cursor no editor ativo → { path, line } (F9, Novo Ponto de Interrupção). */
export function activeEditorLine() {
  const editor = ctx?.getActiveEditor?.();
  if (!editor) return null;
  const path = pathOf(editor);
  const pos = editor.getPosition?.();
  return path && pos ? { path, line: pos.lineNumber } : null;
}

export function setupDebugEditor(options) {
  ctx = options;
  monaco = options.monaco;
  if (!monaco?.editor) return;
  for (const ed of monaco.editor.getEditors?.() || []) attach(ed);
  monaco.editor.onDidCreateEditor((ed) => setTimeout(() => attach(ed), 0));
  window.addEventListener('agzos:active-file-changed', () => setTimeout(refreshDebugDecorations, 0));
}

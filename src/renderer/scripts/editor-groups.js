/**
 * Grupos de editor (Exibir › Layout do Editor) — como no VS Code.
 *
 * Cada grupo tem as suas abas, a sua aba ativa, um Monaco e uma camada de
 * visualização (imagem, PDF, Office…). O mesmo arquivo em dois grupos usa o
 * mesmo modelo do Monaco (edição sincronizada). A árvore do layout é pura
 * (editor-layout.js); aqui fica o DOM, o foco, o arrastar de abas, as
 * divisórias e a persistência por pasta.
 *
 * O grupo focado "é" o editor ativo: State.activePath, getActiveEditor(), o
 * título da janela e a barra de status seguem ele. Os ids #tabs-bar, #tabs e
 * #viewer-host ficam sempre no grupo focado (compatibilidade com quem já usa).
 *
 * API (para outros recursos):
 *   getGroups() → grupos na ordem visual · focusedGroup() · getGroup(id)
 *   focusGroup(id, { focusEditor }) · splitEditor(direção) · applyLayoutPreset(nome)
 *   joinAllGroups() · flipEditorLayout() · moveTab(path, de, para, índice)
 *   Evento window 'agzos:editor-groups-changed' { detail: { count, focused } }
 */

import {
  leaf, groupIds, splitGroup as splitTree, removeGroup, applyPreset, flipLayout,
  resizeSizes, dropZone, normalizeLayout, PRESETS, matchGroupShortcut,
} from './editor-layout.js';
import * as editorApi from './editor.js';
import { renderTabs } from './tabs.js';
import { lucideIcon } from './lucide.js';
import { isEditableTarget } from './keymap.js';
// Carrega cedo o registro de visualizações (window.AgzosViews) para quem registra no boot
import './view-registry.js';

const State = window.AgzosState;

export const TAB_MIME = 'application/x-agzos-tab';
const STORAGE_PREFIX = 'agzos.editorLayout:';
const MIN_GROUP_PX = 120;

let layout = leaf(1);
let nextId = 2;
let focusedId = 1;
const groups = new Map(); // id → grupo
let rootEl = null;
let createEditor = null; // fábrica do Monaco (editor.js)
let restoring = false;

/* -------------------------------------------------------------------------- */
/*  Consulta                                                                   */
/* -------------------------------------------------------------------------- */
export function getGroups() {
  return groupIds(layout).map((id) => groups.get(id)).filter(Boolean);
}
export function getGroup(id) { return groups.get(Number(id)) || null; }
export function focusedGroup() { return groups.get(focusedId) || getGroups()[0] || null; }
export function groupsWithPath(path) { return getGroups().filter((g) => g.tabs.includes(path)); }
export function groupCount() { return groups.size; }
export function groupIndex(id) { return groupIds(layout).indexOf(Number(id)); }

/* -------------------------------------------------------------------------- */
/*  Montagem                                                                   */
/* -------------------------------------------------------------------------- */
function div(cls) {
  const el = document.createElement('div');
  if (cls) el.className = cls;
  return el;
}

function iconButton(icon, title, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'icon-btn eg-btn';
  b.title = title;
  b.setAttribute('aria-label', title);
  try { b.append(lucideIcon(icon, { size: 14 })); } catch { b.textContent = '·'; }
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return b;
}

/**
 * Cria o primeiro grupo reaproveitando o #tabs-bar/#tabs estáticos e prepara a
 * raiz dentro de #editor-host. Devolve o grupo 1 (o editor.js cria o Monaco nele).
 */
export function initGroups({ host, createEditor: factory }) {
  createEditor = factory;
  rootEl = div('eg-root');
  host.prepend(rootEl);
  const bar = document.getElementById('tabs-bar');
  const tabs = document.getElementById('tabs');
  const first = buildGroup(1, bar && tabs ? { bar, tabs } : null);
  groups.set(1, first);
  renderLayout();
  syncFocusChrome();
  setupPersistence();
  return first;
}

function buildGroup(id, existing) {
  const el = div('editor-group');
  el.dataset.groupId = String(id);
  el.tabIndex = -1;
  const bar = existing?.bar || div();
  bar.classList.add('eg-tabs-bar');
  const tabsEl = existing?.tabs || div();
  tabsEl.classList.add('tabs');
  tabsEl.setAttribute('role', 'tablist');
  if (!existing) bar.append(tabsEl);
  const controls = div('eg-group-actions');
  controls.append(
    iconButton('columns-2', 'Dividir Editor para a Direita (Ctrl+\\)', () => splitEditor('right', { fromId: id })),
    iconButton('x', 'Fechar Grupo', () => closeGroup(id)),
  );
  bar.append(controls);

  const body = div('eg-body');
  const editorEl = div('eg-monaco');
  const viewerEl = div('viewer-host');
  viewerEl.hidden = true;
  const emptyEl = div('eg-empty');
  const emptyTitle = div('eg-empty-title');
  emptyTitle.textContent = 'Grupo vazio';
  const emptyHint = div('eg-empty-hint');
  emptyHint.textContent = 'Arraste uma aba para cá ou abra um arquivo (Ctrl+P).';
  emptyEl.append(emptyTitle, emptyHint);
  const overlay = div('eg-drop-overlay');
  overlay.hidden = true;
  body.append(editorEl, viewerEl, emptyEl, overlay);
  el.append(bar, body);

  const group = {
    id, tabs: [], active: null, shownPath: null, editor: null, viewStates: new Map(),
    el, barEl: bar, tabsEl, controlsEl: controls, bodyEl: body, editorEl, viewerEl, emptyEl, overlayEl: overlay,
  };
  // Clicar/focar dentro do grupo o torna o grupo ativo
  el.addEventListener('mousedown', () => { if (focusedId !== group.id) focusGroup(group.id); }, true);
  el.addEventListener('focusin', () => { if (focusedId !== group.id) focusGroup(group.id); });
  bindTabDrop(group);
  bindBodyDrop(group);
  return group;
}

function createGroup(id) {
  const g = buildGroup(id, null);
  groups.set(id, g);
  g.editor = createEditor ? createEditor(g.editorEl, g) : null;
  return g;
}

function destroyGroup(g) {
  g.tabs = [];
  g.active = null;
  try { editorApi.releaseGroup(g); } catch (e) { console.warn('[grupos] releaseGroup', e); }
  try { g.editor?.dispose(); } catch { /* ignora */ }
  g.editor = null;
  g.el.remove();
  groups.delete(g.id);
}

/* -------------------------------------------------------------------------- */
/*  Render do layout (ramos, divisórias)                                       */
/* -------------------------------------------------------------------------- */
export function renderLayout() {
  if (!rootEl) return;
  // Reorganizar o DOM tira o foco (ex.: do Monaco): devolve depois
  const hadFocus = rootEl.contains(document.activeElement) ? document.activeElement : null;
  const build = (node) => {
    if (node.type === 'group') return groups.get(node.id).el;
    const wrap = div(`eg-branch eg-${node.dir}`);
    node.children.forEach((child, i) => {
      if (i > 0) wrap.append(makeSash(node, i - 1, wrap));
      const el = build(child);
      el.style.flex = `${node.sizes[i]} 1 0px`;
      wrap.append(el);
    });
    return wrap;
  };
  const top = build(layout);
  top.style.flex = '1 1 0px';
  rootEl.replaceChildren(top);
  rootEl.classList.toggle('eg-multi', groups.size > 1);
  syncEmptyStates();
  editorApi.syncEditorWelcome?.();
  if (hadFocus && hadFocus.isConnected && document.activeElement !== hadFocus) hadFocus.focus({ preventScroll: true });
}

function makeSash(node, index, wrap) {
  const sash = div(`eg-sash eg-sash-${node.dir}`);
  sash.setAttribute('role', 'separator');
  sash.setAttribute('aria-orientation', node.dir === 'row' ? 'vertical' : 'horizontal');
  sash.setAttribute('aria-label', 'Redimensionar grupos de editores');
  sash.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    sash.setPointerCapture?.(e.pointerId);
    const horizontal = node.dir === 'row';
    const rect = wrap.getBoundingClientRect();
    const total = horizontal ? rect.width : rect.height;
    if (!(total > 0)) return;
    const start = horizontal ? e.clientX : e.clientY;
    const startSizes = node.sizes.slice();
    const min = Math.min(0.45, MIN_GROUP_PX / total);
    const kids = [...wrap.children].filter((c) => !c.classList.contains('eg-sash'));
    document.body.classList.add(horizontal ? 'eg-resizing-col' : 'eg-resizing-row');
    sash.classList.add('active');
    const move = (ev) => {
      const pos = horizontal ? ev.clientX : ev.clientY;
      node.sizes = resizeSizes(startSizes, index, (pos - start) / total, min);
      kids.forEach((k, i) => { k.style.flex = `${node.sizes[i]} 1 0px`; });
    };
    const up = () => {
      sash.removeEventListener('pointermove', move);
      sash.removeEventListener('pointerup', up);
      sash.removeEventListener('pointercancel', up);
      document.body.classList.remove('eg-resizing-col', 'eg-resizing-row');
      sash.classList.remove('active');
      saveLayoutSoon();
    };
    sash.addEventListener('pointermove', move);
    sash.addEventListener('pointerup', up);
    sash.addEventListener('pointercancel', up);
  });
  // Duplo clique: tamanhos iguais
  sash.addEventListener('dblclick', () => {
    node.sizes = node.sizes.map(() => 1 / node.sizes.length);
    renderLayout();
    saveLayoutSoon();
  });
  return sash;
}

function syncEmptyStates() {
  for (const g of groups.values()) g.el.classList.toggle('is-empty', g.tabs.length === 0);
}

/* -------------------------------------------------------------------------- */
/*  Foco                                                                       */
/* -------------------------------------------------------------------------- */
/** Ids "do editor ativo" e elementos de ação (#editor-actions, botões de outros módulos) vão para o grupo focado. */
function syncFocusChrome() {
  const g = groups.get(focusedId);
  if (!g) return;
  const oldBar = document.getElementById('tabs-bar');
  if (oldBar && oldBar !== g.barEl) {
    const foreign = [...oldBar.children].filter((c) => !c.classList.contains('tabs') && !c.classList.contains('eg-group-actions'));
    foreign.forEach((c) => g.barEl.insertBefore(c, g.controlsEl));
    oldBar.removeAttribute('id');
  }
  g.barEl.id = 'tabs-bar';
  for (const [id, el] of [['tabs', g.tabsEl], ['viewer-host', g.viewerEl]]) {
    const old = document.getElementById(id);
    if (old && old !== el) old.removeAttribute('id');
    el.id = id;
  }
  const conflict = document.getElementById('agent-conflict');
  if (conflict && conflict.parentElement !== g.bodyEl) g.bodyEl.append(conflict);
  for (const x of groups.values()) x.el.classList.toggle('focused', x.id === focusedId);
}

/**
 * Torna o grupo o ativo: State.activePath, getActiveEditor(), título e barra de
 * status passam a seguir ele. focusEditor: põe o foco do teclado no grupo.
 */
export function focusGroup(id, { focusEditor = false, silent = false } = {}) {
  const g = groups.get(Number(id));
  if (!g) return null;
  const changed = focusedId !== g.id;
  focusedId = g.id;
  syncFocusChrome();
  editorApi.groupFocused(g, { silent: silent || !changed });
  if (focusEditor) {
    const file = g.active ? State.files.get(g.active) : null;
    if (file && !file.viewer && !file.preview && g.editor) g.editor.focus();
    else g.el.focus({ preventScroll: true });
  }
  if (changed) {
    emitChanged();
    saveLayoutSoon();
  }
  return g;
}

function emitChanged() {
  window.dispatchEvent(new CustomEvent('agzos:editor-groups-changed', { detail: { count: groups.size, focused: focusedId } }));
}

/* -------------------------------------------------------------------------- */
/*  Operações de layout                                                        */
/* -------------------------------------------------------------------------- */
/**
 * Divide o grupo (padrão: focado) na direção dada. Com arquivo ativo, ele é
 * aberto também no grupo novo (mesmo modelo, cursor e rolagem).
 */
export async function splitEditor(direction = 'right', { fromId = focusedId, copyActive = true } = {}) {
  const src = groups.get(Number(fromId)) || focusedGroup();
  if (!src) return null;
  const id = nextId++;
  layout = splitTree(layout, src.id, direction, id);
  const g = createGroup(id);
  renderLayout();
  if (copyActive && src.active && State.files.has(src.active)) {
    const view = src.editor?.getModel() ? src.editor.saveViewState() : null;
    await editorApi.openFile(src.active, { groupId: id });
    if (view && g.editor?.getModel()) g.editor.restoreViewState(view);
    g.editor?.getModel() && g.editor.focus();
  } else {
    focusGroup(id, { focusEditor: true });
  }
  syncEmptyStates();
  editorApi.syncEditorWelcome?.();
  emitChanged();
  saveLayoutSoon();
  return g;
}

/** Fecha o grupo. Abas abertas só nele são fechadas (sujas pedem confirmação). */
export async function closeGroup(id = focusedId, { mergeInto = null } = {}) {
  const g = groups.get(Number(id));
  if (!g || groups.size < 2) return false;
  if (mergeInto && groups.has(mergeInto)) {
    mergeTabs(g, groups.get(mergeInto));
  } else {
    for (const p of g.tabs.slice()) {
      await editorApi.closeTab(p, { groupId: g.id, keepEmptyGroup: true });
      if (g.tabs.includes(p)) return false; // cancelou
    }
  }
  if (!groups.has(g.id)) return true;
  removeGroupNow(g);
  return true;
}

function removeGroupNow(g) {
  const order = groupIds(layout);
  const idx = order.indexOf(g.id);
  layout = removeGroup(layout, g.id) || leaf(order.find((x) => x !== g.id));
  const wasFocused = focusedId === g.id;
  destroyGroup(g);
  renderLayout();
  if (wasFocused) {
    const ids = groupIds(layout);
    focusGroup(ids[Math.max(0, Math.min(idx - 1, ids.length - 1))] ?? ids[0], { focusEditor: true });
  }
  renderTabs();
  emitChanged();
  saveLayoutSoon();
}

/** O editor.js chama depois de fechar a última aba de um grupo. */
export function closeGroupIfEmpty(id) {
  const g = groups.get(Number(id));
  if (!g || g.tabs.length || groups.size < 2) return false;
  removeGroupNow(g);
  return true;
}

function mergeTabs(from, to) {
  for (const p of from.tabs) if (!to.tabs.includes(p)) to.tabs.push(p);
  if (!to.active && from.active) to.active = from.active;
  from.tabs = [];
  from.active = null;
}

/** Aplica um layout pronto (Único, Duas Colunas, Grade…). */
export function applyLayoutPreset(name) {
  if (!PRESETS.some((p) => p.id === name)) return false;
  const result = applyPreset(layout, name, () => nextId++);
  for (const id of result.created) createGroup(id);
  for (const [fromId, toId] of result.merged) {
    const from = groups.get(fromId);
    const to = groups.get(toId);
    if (from && to) mergeTabs(from, to);
  }
  const removed = result.merged.map(([fromId]) => groups.get(fromId)).filter(Boolean);
  const focusWasRemoved = removed.some((g) => g.id === focusedId);
  const focusTarget = focusWasRemoved ? result.merged.find(([f]) => f === focusedId)[1] : focusedId;
  removed.forEach(destroyGroup);
  layout = result.root;
  renderLayout();
  for (const g of groups.values()) editorApi.showGroup(g);
  focusGroup(focusTarget, { silent: !focusWasRemoved });
  renderTabs();
  emitChanged();
  saveLayoutSoon();
  return true;
}

/** Unir Todos os Grupos: todas as abas no grupo focado, layout único. */
export function joinAllGroups() {
  const target = focusedGroup();
  if (!target || groups.size < 2) return false;
  for (const g of getGroups()) if (g !== target) mergeTabs(g, target);
  for (const g of [...groups.values()]) if (g !== target) destroyGroup(g);
  layout = leaf(target.id);
  renderLayout();
  editorApi.showGroup(target);
  focusGroup(target.id, { focusEditor: true });
  renderTabs();
  emitChanged();
  saveLayoutSoon();
  return true;
}

/** Inverter Layout: colunas viram linhas e vice-versa. */
export function flipEditorLayout() {
  if (groups.size < 2) return false;
  layout = flipLayout(layout);
  renderLayout();
  emitChanged();
  saveLayoutSoon();
  return true;
}

/** Foca o grupo N (1 = primeiro na ordem visual). N = total+1 divide à direita. */
export function focusGroupByIndex(n) {
  const ids = groupIds(layout);
  if (n >= 1 && n <= ids.length) return focusGroup(ids[n - 1], { focusEditor: true });
  if (n === ids.length + 1) return splitEditor('right', { fromId: ids[ids.length - 1] });
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Mover abas                                                                 */
/* -------------------------------------------------------------------------- */
/**
 * Move (ou copia) a aba `path` do grupo `fromId` para `toId`, na posição
 * `index` (padrão: fim). O arquivo continua aberto (sem confirmação).
 */
export async function moveTab(path, fromId, toId, index = null, { copy = false } = {}) {
  const from = groups.get(Number(fromId));
  const to = groups.get(Number(toId));
  if (!from || !to || !from.tabs.includes(path) || !State.files.has(path)) return false;
  if (from === to) {
    const cur = from.tabs.indexOf(path);
    let at = index == null ? from.tabs.length : Math.max(0, Math.min(index, from.tabs.length));
    if (at > cur) at--;
    if (at === cur) return true;
    from.tabs.splice(cur, 1);
    from.tabs.splice(at, 0, path);
    renderTabs();
    saveLayoutSoon();
    return true;
  }
  if (!to.tabs.includes(path)) {
    const at = index == null ? to.tabs.length : Math.max(0, Math.min(index, to.tabs.length));
    to.tabs.splice(at, 0, path);
  }
  const view = from.active === path && from.editor?.getModel() ? from.editor.saveViewState() : from.viewStates.get(path);
  if (view) to.viewStates.set(path, view);
  if (!copy) editorApi.removeFromGroup(from, path);
  await editorApi.openFile(path, { groupId: to.id });
  if (!copy && !from.tabs.length) closeGroupIfEmpty(from.id);
  else if (!copy) editorApi.showGroup(from);
  renderTabs();
  saveLayoutSoon();
  return true;
}

/** Solta a aba na borda de um grupo: divide ali e move a aba para o grupo novo. */
export async function moveTabToNewGroup(path, fromId, targetId, direction, { copy = false } = {}) {
  const from = groups.get(Number(fromId));
  const target = groups.get(Number(targetId));
  if (!from || !target || !from.tabs.includes(path)) return false;
  if (!copy && from === target && from.tabs.length === 1) return false; // nada a dividir
  const id = nextId++;
  layout = splitTree(layout, target.id, direction, id);
  createGroup(id);
  renderLayout();
  return moveTab(path, from.id, id, null, { copy });
}

/** Mover o editor ativo para o grupo seguinte/anterior (cria à direita se não houver). */
export async function moveActiveEditor(dir = 1) {
  const g = focusedGroup();
  if (!g?.active) return false;
  const ids = groupIds(layout);
  const i = ids.indexOf(g.id) + dir;
  if (i < 0) return moveTabToNewGroup(g.active, g.id, g.id, 'left');
  if (i >= ids.length) return moveTabToNewGroup(g.active, g.id, g.id, 'right');
  return moveTab(g.active, g.id, ids[i]);
}

/* -------------------------------------------------------------------------- */
/*  Arrastar e soltar abas                                                     */
/* -------------------------------------------------------------------------- */
const isTabDrag = (e) => [...(e.dataTransfer?.types || [])].includes(TAB_MIME);

function readDrag(e) {
  try {
    const d = JSON.parse(e.dataTransfer.getData(TAB_MIME) || 'null');
    return d && typeof d.path === 'string' ? d : null;
  } catch { return null; }
}

function tabInsertIndex(group, clientX) {
  const tabs = [...group.tabsEl.querySelectorAll('.tab')];
  for (let i = 0; i < tabs.length; i++) {
    const r = tabs[i].getBoundingClientRect();
    if (clientX < r.left + r.width / 2) return i;
  }
  return tabs.length;
}

function clearTabIndicators() {
  document.querySelectorAll('.tab.drop-before, .tabs.drop-end').forEach((el) => el.classList.remove('drop-before', 'drop-end'));
}

function bindTabDrop(group) {
  const strip = group.barEl;
  strip.addEventListener('dragover', (e) => {
    if (!isTabDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = e.ctrlKey || e.altKey ? 'copy' : 'move';
    clearTabIndicators();
    const idx = tabInsertIndex(group, e.clientX);
    const tabs = group.tabsEl.querySelectorAll('.tab');
    if (tabs[idx]) tabs[idx].classList.add('drop-before');
    else group.tabsEl.classList.add('drop-end');
  });
  strip.addEventListener('dragleave', (e) => {
    if (!strip.contains(e.relatedTarget)) clearTabIndicators();
  });
  strip.addEventListener('drop', (e) => {
    if (!isTabDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    clearTabIndicators();
    const d = readDrag(e);
    if (!d) return;
    moveTab(d.path, d.group, group.id, tabInsertIndex(group, e.clientX), { copy: e.ctrlKey || e.altKey });
  });
}

function bindBodyDrop(group) {
  const body = group.bodyEl;
  const hide = () => { group.overlayEl.hidden = true; delete group.overlayEl.dataset.zone; };
  body.addEventListener('dragover', (e) => {
    if (!isTabDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = e.ctrlKey || e.altKey ? 'copy' : 'move';
    group.overlayEl.hidden = false;
    group.overlayEl.dataset.zone = dropZone(body.getBoundingClientRect(), e.clientX, e.clientY);
  }, true);
  body.addEventListener('dragleave', (e) => {
    if (!body.contains(e.relatedTarget)) hide();
  }, true);
  body.addEventListener('drop', (e) => {
    if (!isTabDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const zone = dropZone(body.getBoundingClientRect(), e.clientX, e.clientY);
    hide();
    const d = readDrag(e);
    if (!d) return;
    const copy = e.ctrlKey || e.altKey;
    if (zone === 'center') moveTab(d.path, d.group, group.id, null, { copy });
    else moveTabToNewGroup(d.path, d.group, group.id, zone, { copy });
  }, true);
  window.addEventListener('dragend', hide);
  window.addEventListener('drop', hide);
}

/* -------------------------------------------------------------------------- */
/*  Persistência (por pasta)                                                   */
/* -------------------------------------------------------------------------- */
let saveTimer = null;

function storageKey(root) { return STORAGE_PREFIX + root; }

export function layoutSnapshot() {
  return {
    root: JSON.parse(JSON.stringify(layout)),
    groups: getGroups().map((g) => ({ id: g.id, tabs: g.tabs.filter((p) => !editorApi.isUntitled(p)), active: g.active })),
    focused: focusedId,
  };
}

export function saveLayoutSoon() {
  if (restoring) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveLayoutNow, 250);
}

export function saveLayoutNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const root = State.workspaceRoot;
  if (!root || restoring) return;
  try { localStorage.setItem(storageKey(root), JSON.stringify(layoutSnapshot())); } catch { /* ignora */ }
}

function readSaved(root) {
  try { return normalizeLayout(JSON.parse(localStorage.getItem(storageKey(root)) || 'null')); } catch { return null; }
}

/**
 * Reabre o layout e as abas salvos da pasta (ao abrir a pasta numa janela sem
 * abas). Arquivos que não existem mais são ignorados.
 */
export async function restoreLayoutFor(root) {
  if (!root || State.files.size > 0 || groups.size > 1) return false;
  const saved = readSaved(root);
  if (!saved) return false;
  if (!saved.groups.some((g) => g.tabs.length) && groupIds(saved.root).length < 2) return false;
  restoring = true;
  try {
    const savedIds = groupIds(saved.root);
    const map = new Map(savedIds.map((sid, i) => [sid, i === 0 ? focusedId : nextId++]));
    const relabel = (n) => (n.type === 'group' ? leaf(map.get(n.id)) : { ...n, children: n.children.map(relabel), sizes: n.sizes.slice() });
    const keep = focusedGroup();
    if (keep.id !== map.get(savedIds[0])) map.set(savedIds[0], keep.id);
    layout = relabel(saved.root);
    for (const id of groupIds(layout)) if (!groups.has(id)) createGroup(id);
    renderLayout();
    for (const sg of saved.groups) {
      const gid = map.get(sg.id);
      for (const p of sg.tabs) {
        if (State.workspaceRoot !== root) return false;
        let exists = false;
        try { exists = await window.agzos.fs.exists(p); } catch { exists = false; }
        if (exists) await editorApi.openFile(p, { groupId: gid, background: true });
      }
      const g = groups.get(gid);
      if (g && sg.active && g.tabs.includes(sg.active)) await editorApi.openFile(sg.active, { groupId: gid, background: true });
    }
    // Grupos que ficaram vazios (arquivos apagados) somem
    for (const g of [...groups.values()]) if (!g.tabs.length && groups.size > 1) removeGroupNow(g);
    const target = map.get(saved.focused);
    focusGroup(groups.has(target) ? target : getGroups()[0].id);
    renderTabs();
    emitChanged();
    return true;
  } finally {
    restoring = false;
  }
}

function setupPersistence() {
  window.addEventListener('agzos:workspace-changed', () => {
    const root = State.workspaceRoot;
    if (root) restoreLayoutFor(root).catch((e) => console.warn('[grupos] restaurar layout', e));
  });
  window.addEventListener('beforeunload', () => { if (saveTimer) saveLayoutNow(); });
}

/* -------------------------------------------------------------------------- */
/*  Atalhos (Ctrl+\, Ctrl+1..9, Shift+Alt+0)                                   */
/* -------------------------------------------------------------------------- */
export function handleGroupShortcut(e) {
  if (State.onboardingActive || State.welcomeOpen) return false;
  const action = matchGroupShortcut(e);
  if (!action) return false;
  if (isEditableTarget(e.target) && !e.target.closest?.('.xterm')) return false;
  if (document.querySelector('#cmd-overlay:not([hidden])')) return false;
  e.preventDefault();
  e.stopPropagation();
  if (action === 'split.right') splitEditor('right');
  else if (action === 'layout.flip') flipEditorLayout();
  else if (action.startsWith('focus.')) focusGroupByIndex(Number(action.slice(6)));
  return true;
}

let shortcutsBound = false;
export function bindGroupShortcuts() {
  if (shortcutsBound) return;
  shortcutsBound = true;
  document.addEventListener('keydown', handleGroupShortcut, true);
}

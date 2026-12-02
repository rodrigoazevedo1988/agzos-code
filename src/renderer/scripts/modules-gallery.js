/**
 * Módulos Agzos — modal expandido (botão "Expandir" no cabeçalho da lateral "MÓDULOS AGZOS").
 *
 * Lista à esquerda (busca + filtro Todos/Habilitados/Desabilitados/Em breve) e detalhe à
 * direita: o que faz, captura de tela, como usar, atalhos e comandos, configurações.
 * Ações: Abrir módulo (na lateral), Habilitar/Desabilitar, Documentação (Central de Ajuda).
 *
 * Teclado: ↑/↓/Home/End navegam na lista, Enter abre o módulo, Esc fecha; foco preso no modal.
 * Conteúdo dos detalhes: modules-guide.js. Módulos: modules-hub.js (listModules).
 *
 * API: openModulesGallery({ select? }) · closeModulesGallery() · isModulesGalleryOpen()
 */

import { lucideIcon } from './lucide.js';
import { trapTab } from './focus-trap.js';
import { listModules, isModuleEnabled, openModule } from './modules-hub.js';
import { setModuleEnabled } from './mods/tool-common.js';
import { guideFor, moduleState, filterModules, STATE_LABELS } from './modules-guide.js';
import { resolveHelpAsset } from './help-center-utils.js';

const FILTERS = [
  ['all', 'Todos'],
  ['on', 'Habilitados'],
  ['off', 'Desabilitados'],
  ['soon', 'Em breve'],
];

let els = null;
let query = '';
let filter = 'all';
let selected = null;
let returnFocus = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function items() {
  return listModules().map((def) => ({ def, state: moduleState(def, isModuleEnabled(def.id)) }));
}

function build() {
  const overlay = el('div', 'overlay mg-overlay');
  overlay.id = 'modules-gallery-overlay';
  overlay.hidden = true;

  const dialog = el('div', 'mg');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'mg-title');

  const head = el('header', 'mg-head');
  const brand = el('div', 'mg-brand');
  brand.append(lucideIcon('blocks', { size: 18 }));
  const title = el('h2', 'mg-title', 'Módulos Agzos');
  title.id = 'mg-title';
  const count = el('span', 'mg-count');
  brand.append(title, count);
  const close = el('button', 'mg-close');
  close.type = 'button';
  close.title = 'Fechar (Esc)';
  close.setAttribute('aria-label', 'Fechar');
  close.append(lucideIcon('x', { size: 16 }));
  head.append(brand, close);

  const body = el('div', 'mg-body');
  const side = el('div', 'mg-side');
  const searchWrap = el('label', 'mg-search');
  searchWrap.append(lucideIcon('search', { size: 14 }));
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Buscar módulo ou comando…';
  search.setAttribute('aria-label', 'Buscar módulos');
  search.spellcheck = false;
  searchWrap.append(search);

  const filters = el('div', 'mg-filters');
  filters.setAttribute('role', 'radiogroup');
  filters.setAttribute('aria-label', 'Filtrar módulos');
  for (const [id, label] of FILTERS) {
    const b = el('button', 'mg-filter', label);
    b.type = 'button';
    b.dataset.filter = id;
    b.setAttribute('role', 'radio');
    filters.append(b);
  }

  const list = el('div', 'mg-list');
  list.id = 'mg-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Módulos');
  side.append(searchWrap, filters, list);

  const detail = el('section', 'mg-detail');
  detail.setAttribute('aria-live', 'polite');
  body.append(side, detail);
  dialog.append(head, body);
  overlay.append(dialog);
  document.body.append(overlay);

  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeModulesGallery(); });
  close.addEventListener('click', () => closeModulesGallery());
  dialog.addEventListener('keydown', onKeydown);
  search.addEventListener('input', () => { query = search.value; renderList({ keepSelection: true }); });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); focusOption(0); }
    if (e.key === 'Enter') { e.preventDefault(); const first = list.querySelector('[role="option"]'); if (first) select(first.dataset.module, { focus: true }); }
  });
  filters.addEventListener('click', (e) => {
    const b = e.target.closest('.mg-filter');
    if (!b) return;
    filter = b.dataset.filter;
    renderList({ keepSelection: true });
  });
  filters.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = FILTERS.findIndex(([id]) => id === filter);
    const next = FILTERS[(i + (e.key === 'ArrowRight' ? 1 : FILTERS.length - 1)) % FILTERS.length][0];
    filter = next;
    renderList({ keepSelection: true });
    filters.querySelector(`[data-filter="${next}"]`)?.focus();
  });
  list.addEventListener('keydown', onListKeydown);
  list.addEventListener('click', (e) => {
    const opt = e.target.closest('[role="option"]');
    if (opt) select(opt.dataset.module, { focus: true });
  });
  list.addEventListener('dblclick', (e) => {
    const opt = e.target.closest('[role="option"]');
    if (opt) openSelected(opt.dataset.module);
  });

  window.addEventListener('agzos:modules-settings', () => {
    if (els && !els.overlay.hidden) { renderList({ keepSelection: true }); }
  });

  return { overlay, dialog, search, filters, list, detail, count };
}

function onKeydown(e) {
  if (e.key === 'Escape') {
    if (document.querySelector('.mg-zoom')) return; // a imagem ampliada trata o próprio Esc
    e.preventDefault();
    e.stopPropagation();
    closeModulesGallery();
    return;
  }
  trapTab(els.dialog, e);
}

function options() {
  return [...els.list.querySelectorAll('[role="option"]')];
}

function focusOption(i) {
  const opts = options();
  if (!opts.length) return;
  const idx = Math.max(0, Math.min(opts.length - 1, i));
  select(opts[idx].dataset.module, { focus: true });
}

function onListKeydown(e) {
  const opts = options();
  const i = opts.findIndex((o) => o.dataset.module === selected);
  if (e.key === 'ArrowDown') { e.preventDefault(); focusOption(i + 1); }
  else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (i <= 0) els.search.focus(); else focusOption(i - 1);
  } else if (e.key === 'Home') { e.preventDefault(); focusOption(0); }
  else if (e.key === 'End') { e.preventDefault(); focusOption(opts.length - 1); }
  else if (e.key === 'Enter') { e.preventDefault(); if (selected) openSelected(selected); }
}

function statusBadge(state) {
  const b = el('span', `mg-state mg-state-${state}`);
  b.append(el('span', 'mg-dot'), el('span', 'mg-state-text', STATE_LABELS[state]));
  return b;
}

function renderList({ keepSelection = false } = {}) {
  const all = items();
  const shown = filterModules(all, { query, filter });
  const enabled = all.filter((x) => x.state === 'on').length;
  const available = all.filter((x) => x.state !== 'soon').length;
  els.count.textContent = `${enabled} de ${available} habilitados`;

  els.filters.querySelectorAll('.mg-filter').forEach((b) => {
    const on = b.dataset.filter === filter;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  });

  els.list.replaceChildren();
  if (!shown.length) {
    const empty = el('p', 'mg-empty', 'Nenhum módulo com esse filtro.');
    empty.setAttribute('role', 'status');
    els.list.append(empty);
  }
  for (const { def, state } of shown) {
    const opt = el('div', `mg-option mg-option-${state}`);
    opt.setAttribute('role', 'option');
    opt.id = `mg-opt-${def.id}`;
    opt.dataset.module = def.id;
    opt.tabIndex = -1;
    const icon = el('span', 'mg-option-icon');
    icon.append(lucideIcon(def.icon || 'blocks', { size: 18, strokeWidth: 1.8 }));
    const text = el('span', 'mg-option-text');
    text.append(el('span', 'mg-option-name', def.label), el('span', 'mg-option-desc', def.description || ''));
    opt.append(icon, text, statusBadge(state));
    els.list.append(opt);
  }

  const ids = shown.map((x) => x.def.id);
  const next = keepSelection && ids.includes(selected) ? selected : ids[0] || null;
  select(next, { focus: false });
}

function select(id, { focus = false } = {}) {
  selected = id;
  for (const o of options()) {
    const on = o.dataset.module === id;
    o.setAttribute('aria-selected', String(on));
    o.tabIndex = on ? 0 : -1;
    if (on && focus) { o.focus(); o.scrollIntoView({ block: 'nearest' }); }
  }
  // Sem nada selecionado, a lista ainda precisa ser alcançável pelo Tab.
  if (!id && options()[0]) options()[0].tabIndex = 0;
  renderDetail();
}

function section(title, ...children) {
  const s = el('section', 'mg-sec');
  s.append(el('h4', 'mg-sec-title', title), ...children);
  return s;
}

function kbd(keys) {
  const span = el('span', 'mg-keys');
  keys.forEach((k, i) => {
    if (i) span.append(el('span', 'mg-plus', '+'));
    span.append(el('kbd', null, k));
  });
  return span;
}

function shotFigure(def, guide) {
  const fig = el('figure', 'mg-shot');
  if (guide?.shot) {
    const img = el('img');
    img.alt = `${def.label} em uso no Agzos Code`;
    img.src = resolveHelpAsset(guide.shot, location.href) || '';
    img.decoding = 'async';
    img.addEventListener('error', () => { fig.replaceWith(placeholder(def, 'Captura indisponível')); }, { once: true });
    const zoom = el('button', 'mg-shot-btn');
    zoom.type = 'button';
    zoom.setAttribute('aria-label', `Ampliar captura de ${def.label}`);
    zoom.append(img);
    zoom.addEventListener('click', () => openZoom(img));
    fig.append(zoom);
    return fig;
  }
  return placeholder(def, def.comingSoon ? 'Em desenvolvimento' : 'Sem captura');
}

/** "Em breve" (ou sem captura): planta em grade com o ícone do módulo traçado. */
function placeholder(def, caption) {
  const fig = el('figure', 'mg-shot mg-shot-soon');
  const art = el('div', 'mg-soon-art');
  art.setAttribute('aria-hidden', 'true');
  const ring = el('div', 'mg-soon-ring');
  ring.append(lucideIcon(def.icon || 'blocks', { size: 56, strokeWidth: 1.1 }));
  art.append(ring);
  fig.append(art, el('figcaption', null, caption));
  return fig;
}

function openZoom(img) {
  const layer = el('button', 'mg-zoom');
  layer.type = 'button';
  layer.setAttribute('aria-label', 'Fechar imagem ampliada');
  const big = el('img');
  big.src = img.src;
  big.alt = img.alt;
  layer.append(big);
  const done = () => { layer.remove(); els.detail.querySelector('.mg-shot-btn')?.focus(); };
  layer.addEventListener('click', done);
  layer.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); }
  });
  els.dialog.append(layer);
  layer.focus();
}

function renderDetail() {
  const { detail } = els;
  detail.replaceChildren();
  const def = listModules().find((d) => d.id === selected);
  if (!def) {
    const empty = el('div', 'mg-detail-empty');
    empty.append(lucideIcon('search-x', { size: 28, strokeWidth: 1.5 }));
    empty.append(el('p', null, 'Nenhum módulo encontrado. Limpe a busca ou troque o filtro.'));
    detail.append(empty);
    return;
  }
  const guide = guideFor(def.id);
  const state = moduleState(def, isModuleEnabled(def.id));
  detail.dataset.module = def.id;

  // Topo: ícone, nome, selo e ações
  const top = el('div', 'mg-hero');
  const icon = el('span', 'mg-hero-icon');
  icon.append(lucideIcon(def.icon || 'blocks', { size: 26, strokeWidth: 1.6 }));
  const heading = el('div', 'mg-hero-text');
  const h = el('h3', 'mg-hero-name', def.label);
  h.id = 'mg-detail-title';
  heading.append(h, statusBadge(state));
  top.append(icon, heading);
  detail.setAttribute('aria-labelledby', 'mg-detail-title');

  const summary = el('p', 'mg-summary', guide?.summary || def.description || '');

  const actions = el('div', 'mg-actions');
  if (state !== 'soon') {
    const open = el('button', 'mg-btn mg-btn-primary');
    open.type = 'button';
    open.dataset.action = 'open';
    open.append(lucideIcon('panel-left-open', { size: 15 }), el('span', null, 'Abrir módulo'));
    open.disabled = typeof def.open !== 'function';
    open.addEventListener('click', () => openSelected(def.id));

    const sw = el('button', 'mg-switch');
    sw.type = 'button';
    sw.dataset.action = 'toggle';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(state === 'on'));
    sw.append(el('span', 'mg-switch-track'), el('span', 'mg-switch-label', state === 'on' ? 'Habilitado' : 'Desabilitado'));
    sw.addEventListener('click', async () => {
      await setModuleEnabled(def.id, state !== 'on');
      renderList({ keepSelection: true });
      els.detail.querySelector('[data-action="toggle"]')?.focus();
    });
    actions.append(open, sw);
  }
  if (guide?.help) {
    const doc = el('button', 'mg-btn');
    doc.type = 'button';
    doc.dataset.action = 'docs';
    doc.append(lucideIcon('book-open-text', { size: 15 }), el('span', null, 'Documentação'));
    doc.addEventListener('click', () => {
      closeModulesGallery({ restoreFocus: false });
      import('./help-center.js').then((m) => m.openHelp(guide.help));
    });
    actions.append(doc);
  }

  detail.append(top, summary, actions, shotFigure(def, guide));

  if (guide?.steps?.length) {
    const ol = el('ol', 'mg-steps');
    for (const s of guide.steps) ol.append(el('li', null, s));
    detail.append(section('Como usar', ol));
  }

  const keysAndCmds = [];
  if (guide?.keys?.length) {
    const ul = el('ul', 'mg-keylist');
    for (const k of guide.keys) {
      const li = el('li');
      li.append(kbd(k.keys), el('span', null, k.label));
      ul.append(li);
    }
    keysAndCmds.push(ul);
  }
  if (guide?.commands?.length) {
    const ul = el('ul', 'mg-cmds');
    for (const c of guide.commands) {
      const li = el('li');
      li.append(lucideIcon('chevron-right', { size: 13 }), el('span', null, c));
      ul.append(li);
    }
    keysAndCmds.push(ul);
  }
  const grid = el('div', 'mg-grid');
  if (keysAndCmds.length) grid.append(section('Atalhos e comandos', ...keysAndCmds));
  if (state !== 'soon') {
    const dl = el('dl', 'mg-settings');
    for (const s of guide?.settings || []) {
      dl.append(el('dt', null, s.name), el('dd', null, s.desc));
    }
    const more = el('button', 'mg-link');
    more.type = 'button';
    more.dataset.action = 'settings';
    more.textContent = 'Abrir em Configurações';
    more.addEventListener('click', () => {
      closeModulesGallery({ restoreFocus: false });
      import('./settings-modal.js').then((m) => m.openSettingsModal('modules'));
    });
    if (!guide?.settings?.length) dl.append(el('dd', 'mg-settings-only', 'Só tem a chave de habilitar.'));
    grid.append(section('Configurações', dl, more));
  }
  if (grid.childElementCount) detail.append(grid);
  detail.scrollTop = 0;
}

function openSelected(id) {
  const def = listModules().find((d) => d.id === id);
  if (!def || def.comingSoon) return;
  closeModulesGallery({ restoreFocus: false });
  openModule(id);
}

/** Abre o modal; `select` escolhe o módulo destacado. */
export async function openModulesGallery({ select: id = null } = {}) {
  if (!els) els = build();
  if (els.overlay.hidden) returnFocus = document.activeElement;
  query = '';
  filter = 'all';
  els.search.value = '';
  els.overlay.hidden = false;
  els.overlay.classList.add('active');
  const ids = listModules().map((d) => d.id);
  selected = ids.includes(id) ? id : ids[0] || null;
  renderList({ keepSelection: true });
  const opt = els.list.querySelector('[aria-selected="true"]');
  (opt || els.search).focus();
  opt?.scrollIntoView({ block: 'nearest' });
}

export function closeModulesGallery({ restoreFocus = true } = {}) {
  if (!els || els.overlay.hidden) return;
  els.dialog.querySelector('.mg-zoom')?.remove();
  els.overlay.hidden = true;
  els.overlay.classList.remove('active');
  const back = returnFocus;
  returnFocus = null;
  if (restoreFocus && back?.isConnected && typeof back.focus === 'function') back.focus();
}

export function isModulesGalleryOpen() {
  return !!els && !els.overlay.hidden;
}

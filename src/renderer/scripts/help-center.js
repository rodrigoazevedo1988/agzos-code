/**
 * Central de Ajuda (Ajuda › Documentação, "Ajuda: Abrir Documentação").
 *
 * Modal com índice por categoria, busca no conteúdo, Markdown renderizado
 * (marked + DOMPurify), imagens relativas (img/<slug>/x.png), links entre páginas
 * (help:<slug> ou help:<slug>#ancora) e anterior/próxima.
 *
 * Os docs vêm de window.agzos.help.list() (src/renderer/help/*.md, descobertos
 * pelo main): para publicar uma página nova basta criar o .md.
 *
 * API: openHelp(slug?) — slug aceita "pagina#ancora". closeHelp(). isHelpOpen().
 */

import { lucideIcon } from './lucide.js';
import { sanitizeMarkdown } from './markdown.js';
import { trapTab } from './focus-trap.js';
import {
  groupByCategory, flatOrder, neighbors, searchDocs, parseHelpHref, slugifyHeading, resolveHelpAsset, fold,
} from './help-center-utils.js';

const OVERLAY_ID = 'help-center-overlay';
// Regex padrão do DOMPurify + o esquema help: (links entre páginas da ajuda).
const PURIFY = {
  ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|help):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
};
const DEFAULT_SLUG = 'central-de-ajuda';

let docs = [];
let order = [];
let current = null; // slug aberto
let query = '';
let returnFocus = null;
let els = null;

export function ensureStylesheet(href) {
  if (document.querySelector(`link[data-agzos-style="${href}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.agzosStyle = href;
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
    document.head.appendChild(link);
  });
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function iconButton(icon, label, className) {
  const b = el('button', className);
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.append(lucideIcon(icon, { size: 16 }));
  return b;
}

function build() {
  const overlay = el('div', 'overlay hc-overlay');
  overlay.id = OVERLAY_ID;
  overlay.hidden = true;

  const dialog = el('div', 'hc');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'hc-title');

  // Cabeçalho: marca + busca + fechar
  const head = el('header', 'hc-head');
  const brand = el('div', 'hc-brand');
  brand.append(lucideIcon('book-open-text', { size: 18 }));
  const title = el('h2', 'hc-title', 'Central de Ajuda');
  title.id = 'hc-title';
  brand.append(title);

  const searchWrap = el('label', 'hc-search');
  searchWrap.append(lucideIcon('search', { size: 14 }));
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Buscar na documentação…';
  search.setAttribute('aria-label', 'Buscar na documentação');
  search.setAttribute('aria-controls', 'hc-nav');
  search.spellcheck = false;
  searchWrap.append(search);

  const close = iconButton('x', 'Fechar (Esc)', 'hc-close');
  head.append(brand, searchWrap, close);

  // Corpo: índice | artigo
  const body = el('div', 'hc-body');
  const nav = el('nav', 'hc-nav');
  nav.id = 'hc-nav';
  nav.setAttribute('aria-label', 'Páginas da documentação');

  const main = el('div', 'hc-main');
  const article = el('article', 'hc-article');
  article.tabIndex = -1;
  article.setAttribute('aria-live', 'polite');
  const pager = el('footer', 'hc-pager');
  main.append(article, pager);
  body.append(nav, main);

  dialog.append(head, body);
  overlay.append(dialog);
  document.body.append(overlay);

  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeHelp(); });
  close.addEventListener('click', () => closeHelp());
  dialog.addEventListener('keydown', onKeydown);
  search.addEventListener('input', () => { query = search.value; renderNav(); });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = nav.querySelector('.hc-link');
      if (first) { e.preventDefault(); first.click(); }
    } else if (e.key === 'ArrowDown') {
      const first = nav.querySelector('.hc-link');
      if (first) { e.preventDefault(); first.focus(); }
    }
  });
  nav.addEventListener('keydown', onNavKeydown);
  article.addEventListener('click', onArticleClick);
  pager.addEventListener('click', (e) => {
    const b = e.target.closest('[data-slug]');
    if (b) showDoc(b.dataset.slug, { focusArticle: true });
  });

  return { overlay, dialog, search, nav, article, pager, main };
}

function onKeydown(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    // 1º Esc limpa a busca; o 2º fecha.
    if (query && document.activeElement === els.search) {
      els.search.value = '';
      query = '';
      renderNav();
      return;
    }
    closeHelp();
    return;
  }
  trapTab(els.dialog, e);
}

function onNavKeydown(e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
  const links = [...els.nav.querySelectorAll('.hc-link')];
  if (!links.length) return;
  e.preventDefault();
  const i = links.indexOf(document.activeElement);
  let next;
  if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = links.length - 1;
  else if (e.key === 'ArrowDown') next = i === -1 ? 0 : Math.min(links.length - 1, i + 1);
  else if (i <= 0) { els.search.focus(); return; } else next = i - 1;
  links[next].focus();
}

function navLink(doc, { snippet = null } = {}) {
  const a = el('button', 'hc-link');
  a.type = 'button';
  a.dataset.slug = doc.slug;
  if (doc.slug === current) a.setAttribute('aria-current', 'page');
  a.append(el('span', 'hc-link-title', doc.title));
  if (snippet != null) {
    a.append(el('span', 'hc-link-cat', doc.category));
    a.append(highlight(snippet, query, 'hc-link-snippet'));
  }
  a.addEventListener('click', () => showDoc(doc.slug, { focusArticle: false }));
  return a;
}

/** Trecho com os termos marcados em <mark> (só textContent). */
function highlight(text, q, className) {
  const span = el('span', className);
  const terms = fold(q).split(/\s+/).filter(Boolean);
  const folded = fold(text);
  let pos = 0;
  while (pos < text.length) {
    let hit = -1;
    let len = 0;
    for (const t of terms) {
      const i = folded.indexOf(t, pos);
      if (i !== -1 && (hit === -1 || i < hit)) { hit = i; len = t.length; }
    }
    if (hit === -1) { span.append(text.slice(pos)); break; }
    span.append(text.slice(pos, hit));
    span.append(el('mark', null, text.slice(hit, hit + len)));
    pos = hit + len;
  }
  return span;
}

function renderNav() {
  const { nav } = els;
  nav.replaceChildren();
  if (query.trim()) {
    const results = searchDocs(docs, query);
    const head = el('p', 'hc-nav-status');
    head.setAttribute('role', 'status');
    head.textContent = results.length
      ? `${results.length} ${results.length === 1 ? 'página encontrada' : 'páginas encontradas'}`
      : 'Nada encontrado. Tente outras palavras.';
    nav.append(head);
    const list = el('div', 'hc-results');
    for (const r of results) list.append(navLink(r.doc, { snippet: r.snippet }));
    nav.append(list);
    return;
  }
  if (!docs.length) {
    nav.append(el('p', 'hc-nav-status', 'Nenhuma página de ajuda instalada.'));
    return;
  }
  for (const group of groupByCategory(docs)) {
    const section = el('section', 'hc-group');
    const h = el('h3', 'hc-group-title', group.category);
    section.append(h);
    for (const d of group.docs) section.append(navLink(d));
    nav.append(section);
  }
}

function renderPager() {
  const { pager } = els;
  pager.replaceChildren();
  const { prev, next } = neighbors(order, current);
  const make = (doc, dir) => {
    const b = el('button', `hc-page hc-page-${dir}`);
    b.type = 'button';
    b.dataset.slug = doc.slug;
    const label = dir === 'prev' ? 'Anterior' : 'Próxima';
    b.setAttribute('aria-label', `${label}: ${doc.title}`);
    const small = el('span', 'hc-page-dir', label);
    const name = el('span', 'hc-page-name', doc.title);
    const icon = lucideIcon(dir === 'prev' ? 'chevron-left' : 'chevron-right', { size: 16 });
    if (dir === 'prev') b.append(icon, el('span', 'hc-page-text'));
    else b.append(el('span', 'hc-page-text'), icon);
    b.querySelector('.hc-page-text').append(small, name);
    return b;
  };
  pager.append(prev ? make(prev, 'prev') : el('span'), next ? make(next, 'next') : el('span'));
  pager.hidden = !prev && !next;
}

function renderArticle(doc, anchor) {
  const { article, main } = els;
  article.replaceChildren();
  if (!doc) {
    const empty = el('div', 'hc-empty');
    empty.append(el('h1', null, 'Página não encontrada'));
    empty.append(el('p', null, 'Escolha uma página no índice ao lado ou use a busca.'));
    article.append(empty);
    return;
  }
  const cat = el('p', 'hc-article-cat', doc.category);
  const content = el('div', 'hc-md');
  content.innerHTML = sanitizeMarkdown(doc.text, PURIFY);

  // Sem "# Título" no começo do texto: o título do frontmatter vira o h1.
  if (content.firstElementChild?.tagName !== 'H1') content.prepend(el('h1', null, doc.title));

  const used = new Set();
  content.querySelectorAll('h1, h2, h3, h4').forEach((h) => {
    let id = slugifyHeading(h.textContent) || 'secao';
    let n = 2;
    while (used.has(id)) id = `${slugifyHeading(h.textContent)}-${n++}`;
    used.add(id);
    h.id = `hc-${id}`;
  });
  content.querySelectorAll('img').forEach((img) => {
    const src = resolveHelpAsset(img.getAttribute('src'), location.href);
    if (!src) { img.remove(); return; }
    img.src = src;
    img.loading = 'lazy';
    img.decoding = 'async';
    if (!img.alt) img.alt = '';
    img.classList.add('hc-img');
    // Imagem sozinha num parágrafo vira figura com legenda (o alt).
    const p = img.parentElement;
    if (p?.tagName === 'P' && p.childNodes.length === 1 && img.alt) {
      const fig = el('figure', 'hc-figure');
      p.replaceWith(fig);
      fig.append(img, el('figcaption', null, img.alt));
    }
  });
  content.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (/^https?:/i.test(href)) {
      a.classList.add('hc-external');
      a.title = `${href} (abre no navegador)`;
    }
  });
  content.querySelectorAll('table').forEach((t) => {
    const wrap = el('div', 'hc-table');
    t.replaceWith(wrap);
    wrap.append(t);
  });

  article.append(cat, content);
  main.scrollTop = 0;
  if (anchor) {
    const target = article.querySelector(`#hc-${CSS.escape(slugifyHeading(anchor))}`);
    if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
  }
}

function onArticleClick(e) {
  const zoom = e.target.closest('.hc-img');
  if (zoom) { toggleZoom(zoom); return; }
  const a = e.target.closest('a[href]');
  if (!a) return;
  const href = a.getAttribute('href');
  e.preventDefault();
  const help = parseHelpHref(href);
  if (help) { showDoc(help.slug, { anchor: help.anchor, focusArticle: true }); return; }
  if (href.startsWith('#')) {
    const target = els.article.querySelector(`#hc-${CSS.escape(slugifyHeading(href.slice(1)))}`);
    target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    return;
  }
  if (/^(https?:|mailto:)/i.test(href)) window.agzos?.app?.openExternal?.(href);
}

function toggleZoom(img) {
  const open = document.querySelector('.hc-zoom');
  if (open) { open.remove(); return; }
  const layer = el('button', 'hc-zoom');
  layer.type = 'button';
  layer.setAttribute('aria-label', 'Fechar imagem ampliada');
  const big = el('img');
  big.src = img.src;
  big.alt = img.alt;
  layer.append(big);
  layer.addEventListener('click', () => { layer.remove(); img.focus?.(); });
  layer.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); layer.remove(); }
  });
  els.dialog.append(layer);
  layer.focus();
}

function showDoc(slug, { anchor = '', focusArticle = false } = {}) {
  const doc = docs.find((d) => d.slug === slug) || null;
  current = doc ? doc.slug : slug;
  renderArticle(doc, anchor);
  renderPager();
  els.nav.querySelectorAll('.hc-link').forEach((l) => {
    if (l.dataset.slug === current) l.setAttribute('aria-current', 'page');
    else l.removeAttribute('aria-current');
  });
  els.overlay.dataset.slug = current;
  if (focusArticle) els.article.focus({ preventScroll: true });
}

async function loadDocs() {
  try {
    docs = (await window.agzos?.help?.list?.()) || [];
  } catch (err) {
    console.error('[ajuda] falha ao listar docs:', err);
    docs = [];
  }
  order = flatOrder(docs);
}

/** Abre a Central de Ajuda (na página `slug`, ou "pagina#ancora"). */
export async function openHelp(slug) {
  await ensureStylesheet('styles/help-center.css');
  if (!els) els = build();
  const wasOpen = !els.overlay.hidden;
  if (!wasOpen) returnFocus = document.activeElement;
  await loadDocs();
  let target = typeof slug === 'string' && slug ? slug : (current || DEFAULT_SLUG);
  let anchor = '';
  if (target.includes('#')) [target, anchor] = target.split('#');
  if (!docs.some((d) => d.slug === target) && !slug) target = order[0]?.slug || target;
  query = '';
  els.search.value = '';
  els.overlay.hidden = false;
  els.overlay.classList.add('active');
  current = target;
  renderNav();
  showDoc(target, { anchor });
  els.search.focus();
}

export function closeHelp() {
  if (!els || els.overlay.hidden) return;
  document.querySelector('.hc-zoom')?.remove();
  els.overlay.hidden = true;
  els.overlay.classList.remove('active');
  const back = returnFocus;
  returnFocus = null;
  if (back && back.isConnected && typeof back.focus === 'function') back.focus();
}

export function isHelpOpen() {
  return !!els && !els.overlay.hidden;
}

/**
 * Configurações › Aparência & Temas: galeria de temas (1.2.1).
 *
 * Cartões com miniatura nas cores reais (fundo, painel, destaque e um trecho de
 * código colorido), filtro Escuros/Claros/Todos, busca, "Seguir o sistema" com
 * escolha de família e cor de destaque personalizada. Clicar aplica na hora.
 */

import { setTheme, setAppearance, getAppearance, currentTheme, systemPrefersDark } from './theme-manager.js';

const Themes = window.AgzosThemes;

// Filtro e busca sobrevivem a re-renderizações do modal.
const view = { mode: 'all', query: '' };

const FILTERS = [['all', 'Todos'], ['dark', 'Escuros'], ['light', 'Claros']];

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style') Object.assign(node.style, v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}

function normalize(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Miniatura do tema: barra lateral, aba ativa, código colorido e barra de status. */
function thumb(theme) {
  const c = theme.colors;
  const s = theme.syntax;
  const tok = (text, color, extra = {}) => el('span', { text, style: { color, ...extra } });
  const code = el('div', { class: 'tg-code' }, [
    el('div', {}, [tok('const ', s.keyword), tok('soma', s.function), tok(' = (', s.operator), tok('a', s.variable), tok(') =>', s.operator)]),
    el('div', {}, [tok('  a + ', s.variable), tok('42', s.number), tok('; ', s.operator), tok("'oi'", s.string)]),
    el('div', {}, [tok('// pronto', s.comment, { fontStyle: 'italic' })]),
  ]);
  const side = el('div', { class: 'tg-side', style: { background: c.bgSoft, borderRightColor: c.line } }, [
    el('i', { style: { background: c.fgMute } }),
    el('i', { style: { background: c.accent, width: '70%' } }),
    el('i', { style: { background: c.fgMute, width: '55%' } }),
  ]);
  const tabs = el('div', { class: 'tg-tabs', style: { background: c.bgSoft, borderBottomColor: c.line } }, [
    el('span', { class: 'tg-tab', style: { background: c.bg, boxShadow: `inset 0 2px 0 ${c.accent}` } }),
    el('span', { class: 'tg-tab', style: { opacity: 0.5 } }),
  ]);
  return el('div', { class: 'tg-thumb', style: { background: c.bg, borderColor: c.line } }, [
    side,
    el('div', { class: 'tg-main' }, [tabs, code]),
    el('div', { class: 'tg-status', style: { background: c.accent } }),
  ]);
}

function card(theme, selectedId) {
  const selected = theme.id === selectedId;
  const button = el('button', {
    type: 'button',
    class: `tg-card${selected ? ' selected' : ''}`,
    'data-theme-id': theme.id,
    'data-mode': theme.mode,
    role: 'option',
    'aria-selected': String(selected),
    title: theme.description || theme.label,
  }, [
    thumb(theme),
    el('span', { class: 'tg-card-label' }, [
      el('span', { class: 'tg-card-name', text: theme.label }),
      el('span', { class: 'tg-card-mode', text: theme.mode === 'dark' ? 'Escuro' : 'Claro' }),
    ]),
  ]);
  return button;
}

function visibleThemes() {
  const q = normalize(view.query.trim());
  return Themes.THEMES.filter((t) => (view.mode === 'all' || t.mode === view.mode)
    && (!q || normalize(`${t.label} ${t.familyLabel} ${t.description || ''} ${t.id}`).includes(q)));
}

export function mountThemeGallery(host) {
  if (!host || !Themes) return;
  host.replaceChildren();
  const a = getAppearance();

  const title = el('h3', { class: 'settings-section-title', text: 'Tema de cor' });
  const sub = el('p', { class: 'setting-item-desc', text: 'Clique num tema para aplicar. Todos têm versão escura e clara; Preferências: Alternar entre claro e escuro troca entre elas.' });

  // Filtro + busca
  const filter = el('div', { class: 'tg-filter', role: 'tablist', 'aria-label': 'Filtrar temas' },
    FILTERS.map(([mode, label]) => el('button', {
      type: 'button', class: `tg-filter-btn${view.mode === mode ? ' active' : ''}`, 'data-filter': mode, role: 'tab', 'aria-selected': String(view.mode === mode), text: label,
    })));
  const search = el('input', { type: 'search', class: 'tg-search', placeholder: 'Buscar tema…', 'aria-label': 'Buscar tema', value: view.query, spellcheck: 'false' });
  search.value = view.query;
  const count = el('span', { class: 'tg-count' });
  const toolbar = el('div', { class: 'tg-toolbar' }, [filter, search, count]);

  // Seguir o sistema + família
  const follow = el('input', { type: 'checkbox', id: 'tg-follow-system' });
  follow.checked = !!a.followSystem;
  const family = el('select', { id: 'tg-family', class: 'tg-family', 'aria-label': 'Família de tema' },
    Themes.families().map((f) => el('option', { value: f.id, text: f.label })));
  family.value = a.family;
  const followRow = el('div', { class: 'tg-row' }, [
    el('label', { class: 'tg-check', for: 'tg-follow-system' }, [follow, el('span', { text: 'Seguir o sistema' })]),
    el('span', { class: 'tg-row-hint', text: 'usa a versão clara ou escura da família conforme o tema do sistema' }),
    family,
  ]);

  // Cor de destaque
  const accent = el('input', { type: 'color', id: 'tg-accent', class: 'tg-accent', 'aria-label': 'Cor de destaque' });
  accent.value = (a.accentColor || currentTheme().colors.accent).toLowerCase();
  const accentReset = el('button', { type: 'button', class: 'secondary-btn tg-accent-reset', text: 'Usar a do tema', disabled: !a.accentColor });
  const accentRow = el('div', { class: 'tg-row' }, [
    el('label', { class: 'tg-check', for: 'tg-accent' }, [el('span', { text: 'Cor de destaque' })]),
    accent,
    el('span', { class: 'tg-row-hint', text: a.accentColor ? 'personalizada (ajustada para manter o contraste)' : 'a do tema' }),
    accentReset,
  ]);

  const grid = el('div', { class: 'tg-grid', role: 'listbox', 'aria-label': 'Temas' });

  function renderGrid() {
    const selectedId = currentTheme().id;
    const list = visibleThemes();
    grid.replaceChildren(...list.map((t) => card(t, selectedId)));
    if (!list.length) grid.append(el('p', { class: 'tg-empty', text: 'Nenhum tema encontrado.' }));
    count.textContent = `${list.length} ${list.length === 1 ? 'tema' : 'temas'}`;
  }

  function markSelected() {
    const id = currentTheme().id;
    for (const b of grid.querySelectorAll('.tg-card')) {
      const on = b.dataset.themeId === id;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-selected', String(on));
    }
    family.value = getAppearance().family;
    follow.checked = !!getAppearance().followSystem;
    if (!getAppearance().accentColor) accent.value = currentTheme().colors.accent.toLowerCase();
  }

  filter.addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    view.mode = b.dataset.filter;
    for (const x of filter.children) {
      const on = x === b;
      x.classList.toggle('active', on);
      x.setAttribute('aria-selected', String(on));
    }
    renderGrid();
  });
  search.addEventListener('input', () => { view.query = search.value; renderGrid(); });
  // Esc na busca limpa o texto em vez de fechar o modal
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; view.query = ''; renderGrid(); }
  });

  grid.addEventListener('click', async (e) => {
    const b = e.target.closest('.tg-card');
    if (!b) return;
    await setTheme(b.dataset.themeId);
    markSelected();
  });

  follow.addEventListener('change', async () => {
    await setAppearance({ followSystem: follow.checked, family: family.value });
    markSelected();
  });
  family.addEventListener('change', async () => {
    await setAppearance({ family: family.value });
    markSelected();
  });

  accent.addEventListener('change', async () => {
    await setAppearance({ accentColor: accent.value });
    accentReset.disabled = false;
    mountThemeGallery(host);
  });
  accentReset.addEventListener('click', async () => {
    await setAppearance({ accentColor: '' });
    mountThemeGallery(host);
  });

  host.append(title, sub, followRow, accentRow, toolbar, grid);
  renderGrid();
  host.dataset.systemDark = String(systemPrefersDark());
}

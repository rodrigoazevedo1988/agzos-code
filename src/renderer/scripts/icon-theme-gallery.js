/**
 * Galeria de temas de ícones (Configurações → Aparência & Temas).
 *
 * Cada cartão mostra uma mini árvore de exemplo renderizada com o tema.
 * Busca por nome/descrição e filtro por estilo. Clicar aplica na hora.
 */

import {
  ICON_THEME_REGISTRY, ICON_STYLES, renderFileIcon, renderFolderIcon, styleLabel,
} from './icon-theme.js';

const State = window.AgzosState;

// Mini árvore de exemplo: [profundidade, nome, tipo('d' aberta | 'c' fechada | 'f')]
export const SAMPLE_TREE = [
  [0, 'src', 'd'],
  [1, 'components', 'c'],
  [1, 'App.vue', 'f'],
  [1, 'index.ts', 'f'],
  [1, 'styles.css', 'f'],
  [0, 'tests', 'c'],
  [0, 'docs', 'c'],
  [0, 'package.json', 'f'],
  [0, 'README.md', 'f'],
  [0, 'Dockerfile', 'f'],
  [0, '.env', 'f'],
  [0, 'logo.png', 'f'],
];

const ui = { query: '', style: 'all' };

function matches(theme) {
  if (ui.style !== 'all' && theme.style !== ui.style) return false;
  const q = ui.query.trim().toLowerCase();
  if (!q) return true;
  return [theme.label, theme.description, theme.id, styleLabel(theme.style)].some((s) => String(s).toLowerCase().includes(q));
}

/** Mini árvore (elemento) com os ícones do tema. */
export function buildPreviewTree(themeId) {
  const tree = document.createElement('div');
  tree.className = 'icon-gallery-tree';
  tree.setAttribute('aria-hidden', 'true');
  for (const [depth, name, type] of SAMPLE_TREE) {
    const row = document.createElement('div');
    row.className = 'icon-gallery-row';
    row.style.paddingLeft = `${4 + depth * 14}px`;
    const icon = type === 'f' ? renderFileIcon(name, themeId) : renderFolderIcon(type === 'd', name, themeId);
    const label = document.createElement('span');
    label.textContent = name;
    row.append(icon, label);
    tree.appendChild(row);
  }
  return tree;
}

function buildCard(theme, activeId, onPick) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'icon-gallery-card';
  card.dataset.themeId = theme.id;
  card.setAttribute('aria-pressed', String(theme.id === activeId));
  card.title = `Aplicar o tema de ícones "${theme.label}"`;

  const head = document.createElement('div');
  head.className = 'icon-gallery-card-head';
  const title = document.createElement('span');
  title.className = 'icon-gallery-card-title';
  title.textContent = theme.label;
  const style = document.createElement('span');
  style.className = 'icon-gallery-card-style';
  style.textContent = styleLabel(theme.style);
  head.append(title, style);

  const desc = document.createElement('span');
  desc.className = 'icon-gallery-card-desc';
  desc.textContent = theme.description;

  card.append(head, desc, buildPreviewTree(theme.id));
  card.addEventListener('click', () => onPick(theme.id));
  return card;
}

/**
 * Monta a galeria em `host`. `onPick(id)` grava e aplica (Configurações passa
 * updateSetting; sem callback, só marca o cartão).
 */
export function mountIconThemeGallery(host, { onPick } = {}) {
  if (!host) return;
  host.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'icon-gallery';

  const toolbar = document.createElement('div');
  toolbar.className = 'icon-gallery-toolbar';
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'icon-gallery-search';
  search.placeholder = 'Buscar tema de ícones…';
  search.setAttribute('aria-label', 'Buscar tema de ícones');
  search.value = ui.query;
  const count = document.createElement('span');
  count.className = 'icon-gallery-count';
  toolbar.append(search, count);

  const filters = document.createElement('div');
  filters.className = 'icon-gallery-filters';
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', 'Filtrar por estilo');
  const used = new Set(ICON_THEME_REGISTRY.map((t) => t.style));
  const styleOptions = [{ id: 'all', label: 'Todos' }, ...ICON_STYLES.filter((s) => used.has(s.id))];
  for (const s of styleOptions) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'icon-gallery-chip';
    chip.dataset.style = s.id;
    chip.textContent = s.label;
    chip.setAttribute('aria-pressed', String(ui.style === s.id));
    chip.addEventListener('click', () => {
      ui.style = s.id;
      for (const c of filters.children) c.setAttribute('aria-pressed', String(c.dataset.style === ui.style));
      renderGrid();
    });
    filters.appendChild(chip);
  }

  const grid = document.createElement('div');
  grid.className = 'icon-gallery-grid';
  grid.setAttribute('role', 'list');

  const pick = (id) => {
    for (const c of grid.querySelectorAll('.icon-gallery-card')) c.setAttribute('aria-pressed', String(c.dataset.themeId === id));
    if (onPick) onPick(id);
  };

  function renderGrid() {
    const activeId = State.settings?.iconTheme || 'lucide-color';
    const list = ICON_THEME_REGISTRY.filter(matches);
    grid.replaceChildren(...list.map((t) => buildCard(t, activeId, pick)));
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'icon-gallery-empty';
      empty.textContent = 'Nenhum tema de ícones encontrado.';
      grid.appendChild(empty);
    }
    count.textContent = `${list.length} de ${ICON_THEME_REGISTRY.length} temas`;
  }

  search.addEventListener('input', () => {
    ui.query = search.value;
    renderGrid();
  });

  wrap.append(toolbar, filters, grid);
  host.appendChild(wrap);
  renderGrid();
}

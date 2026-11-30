/**
 * Renderizador de temas de ícones: (tema, arquivo|pasta) → descritor puro.
 *
 * Descritor: { key, className, html?, text?, color?, bg? }
 *   - key: identifica a aparência dentro do tema (cache tema+key no DOM)
 *   - html: SVG inline (glifos Lucide via <use href="#nome">, formas próprias)
 *   - text: conteúdo textual (emoji, etiqueta)
 *
 * Sem DOM: importável no Node. O wrapper DOM (scripts/icon-theme.js) monta o
 * <span> uma vez por tema+key e depois só clona.
 *
 * Glifos internos usam <use width/height> em vez de <svg> aninhado: as regras
 * CSS "… svg { width }" da árvore e das abas não alcançam o <use>.
 */

import {
  FILE_MAP, SPECIAL_FILES, SPECIAL_FOLDERS, inkFor, resolveFileKind, resolveFolderKind,
} from './file-map.js';
import { getIconThemeDef, PALETTES, rainbowBucket, rainbowHex } from './registry.js';

const DEFAULT_FOLDER = '#d9a53a';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c);
/** Cor do texto/glifo sobre um preenchimento: hex → preto/branco; expressão CSS → fundo do tema. */
const inkOn = (c) => (isHex(c) ? inkFor(c) : 'var(--bg)');

const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">';

function use(name, { x = 0, y = 0, size = 24, color = 'currentColor', sw = 1.8 } = {}) {
  return `<use href="#${name}" x="${x}" y="${y}" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function sigla(text, ink, { cx = 12, cy = 12, max = 17, mono = false, small = false } = {}) {
  if (!text) return '';
  const len = [...text].length;
  let fs = len <= 1 ? 13.5 : len === 2 ? 11.5 : 9.2;
  if (small) fs = len <= 2 ? 8 : 6.6;
  const fit = len >= 3 ? ` textLength="${max}" lengthAdjust="spacingAndGlyphs"` : '';
  const family = mono ? 'ui-monospace,Menlo,Consolas,monospace' : 'system-ui,sans-serif';
  return `<text x="${cx}" y="${cy}" dy="0.36em" text-anchor="middle" font-size="${fs}" font-weight="800" font-family="${family}" fill="${ink}"${fit}>${esc(text)}</text>`;
}

/* Formas próprias (viewBox 24) */
const DOC = 'M6.2 1.5h7.9l5.9 5.9v13.1a2 2 0 0 1-2 2H6.2a2 2 0 0 1-2-2v-17a2 2 0 0 1 2-2z';
const DOC_FOLD = 'M14.1 1.5v4.4a1.5 1.5 0 0 0 1.5 1.5H20z';
const FOLDER = 'M2.5 6.2a2 2 0 0 1 2-2h4.4a1.6 1.6 0 0 1 1.2.55l1.6 1.85h7.8a2 2 0 0 1 2 2v9.9a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2z';
const FOLDER_OPEN_BACK = 'M2.5 6.2a2 2 0 0 1 2-2h4.4a1.6 1.6 0 0 1 1.2.55l1.6 1.85h6.8a2 2 0 0 1 2 2v1.4H7.2a2.2 2.2 0 0 0-2.05 1.4L2.5 17.6z';
const FOLDER_OPEN_FRONT = 'M5.6 11.6a1.6 1.6 0 0 1 1.5-1.05h14.6a.9.9 0 0 1 .86 1.17l-2.2 7.3a2 2 0 0 1-1.9 1.43H3.4a.8.8 0 0 1-.76-1.06z';
const HEX = 'M12 1.6l9 5.2v10.4l-9 5.2-9-5.2V6.8z';
const PIXEL = 'M5 2h14v1.5h1.5V5H22v14h-1.5v1.5H19V22H5v-1.5H3.5V19H2V5h1.5V3.5H5z';

const FOLDER_SHAPE = {
  outline: 'glyph', thin: 'glyph', mono: 'glyph', dot: 'glyph', pill: 'glyph',
  duotone: 'duo',
  solid: 'filled', 'badge-square': 'filled', 'badge-round': 'filled', hexagon: 'filled', pixel: 'filled', glass: 'filled', metal: 'filled',
  emoji: 'emoji',
};

function strokeFor(theme) {
  if (theme.strokeWidth) return theme.strokeWidth;
  if (theme.style === 'thin') return 1.25;
  return 1.8;
}

function paletteColor(theme, hex) {
  const p = PALETTES[theme.palette] || PALETTES.vivid;
  return p.color(hex || '#94a3b8');
}

function classFor(theme, extra = '') {
  return `tree-icon ith ith-${theme.style}${theme.glow ? ' ith-glow' : ''}${extra ? ` ${extra}` : ''}`;
}

/* --------------------------------------------------------------------------
   Temas legados (mesma marcação de antes)
   -------------------------------------------------------------------------- */
function legacyGlyph(name) {
  return `<svg class="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><use href="#${name}"></use></svg>`;
}

function legacyFileKey(lower) {
  if (SPECIAL_FILES[lower]) return `n:${lower}`;
  if (lower.startsWith('.env')) return 'p:env';
  if (lower.startsWith('license')) return 'p:license';
  return `e:${(lower.split('.').pop() || '').toLowerCase()}`;
}

export function legacyFileMeta(fileName = '') {
  const lowerName = String(fileName).toLowerCase();
  const ext = (lowerName.split('.').pop() || '').toLowerCase();
  let spec = SPECIAL_FILES[lowerName];
  if (!spec && lowerName.startsWith('.env')) {
    spec = { icon: 'file-key', color: '#eab308', badge: 'ENV', badgeBg: '#ca8a04', badgeFg: '#ffffff', emoji: '🔐' };
  }
  if (!spec && lowerName.startsWith('license')) {
    spec = { icon: 'shield', color: '#eab308', badge: 'LIC', badgeBg: '#ca8a04', badgeFg: '#ffffff', emoji: '📜' };
  }
  if (!spec && ext) spec = FILE_MAP[ext];
  if (!spec) {
    spec = {
      icon: 'file', color: '#94a3b8', badge: ext ? ext.slice(0, 4).toUpperCase() : 'FILE', badgeBg: '#475569', badgeFg: '#e2e8f0', emoji: '📄',
    };
  }
  return spec;
}

export function legacyFolderMeta(isExpanded, folderName = '') {
  const special = SPECIAL_FOLDERS[String(folderName).toLowerCase()];
  let icon = isExpanded ? 'folder-open' : 'folder';
  let color = '#eab308';
  if (special) {
    icon = isExpanded && special.icon === 'folder' ? 'folder-open' : special.icon;
    color = special.color;
  }
  return { icon, color, emoji: isExpanded ? '📂' : '📁' };
}

function legacyFile(theme, name) {
  const lower = String(name).toLowerCase();
  const key = `L${legacyFileKey(lower)}`;
  const meta = legacyFileMeta(name);
  if (theme.id === 'emoji') return { key, className: 'tree-icon emoji-icon', text: meta.emoji || '📄' };
  if (theme.id === 'badges') {
    const ext = (lower.split('.').pop() || '').toLowerCase();
    return {
      key,
      className: 'tree-icon tree-badge',
      text: meta.badge || (ext ? ext.slice(0, 4).toUpperCase() : 'FILE'),
      bg: meta.badgeBg || '#475569',
      color: meta.badgeFg || '#ffffff',
    };
  }
  return {
    key,
    className: 'tree-icon svg-icon',
    html: legacyGlyph(meta.icon || 'file'),
    color: theme.id === 'lucide-color' ? meta.color : undefined,
  };
}

function legacyFolder(theme, name, expanded) {
  const lower = String(name).toLowerCase();
  const key = `L${SPECIAL_FOLDERS[lower] ? lower : '-'}:${expanded ? 1 : 0}`;
  if (theme.id === 'emoji') return { key, className: 'tree-icon emoji-icon', text: expanded ? '📂' : '📁' };
  const meta = legacyFolderMeta(expanded, name);
  let color;
  if (theme.id === 'lucide-color') color = meta.color;
  else if (theme.id === 'badges') color = '#f59e0b';
  return { key, className: 'tree-icon svg-icon', html: legacyGlyph(meta.icon), color };
}

/* --------------------------------------------------------------------------
   Arquivos (temas novos)
   -------------------------------------------------------------------------- */
function fileBody(theme, meta, color) {
  const ink = inkOn(color);
  const sw = strokeFor(theme);
  const glyph = meta.glyph;
  const short = meta.short;
  const border = theme.border ? ' stroke="var(--fg)" stroke-width="1.6"' : '';
  switch (theme.style) {
    case 'duotone':
      return `<rect x="1.5" y="1.5" width="21" height="21" rx="5.5" fill="currentColor" opacity="0.17"/>${use(meta.icon || 'file', { x: 3, y: 3, size: 18, sw: Math.max(sw, 2) })}`;
    case 'solid': {
      const inner = glyph
        ? use(glyph, { x: 6.6, y: 9.6, size: 11, color: ink, sw: 2.7 })
        : sigla(short, ink, { cx: 12.2, cy: 15.2, max: 11, small: true });
      return `<path d="${DOC}" fill="currentColor"/><path d="${DOC_FOLD}" fill="#000" opacity="0.22"/>${inner}`;
    }
    case 'badge-square':
      return `<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="currentColor"${border}/>${short ? sigla(short, ink) : use(glyph || 'file', { x: 5, y: 5, size: 14, color: ink, sw: 2.4 })}`;
    case 'badge-round':
      return `<circle cx="12" cy="12" r="10.6" fill="currentColor"${border}/>${short ? sigla(short, ink, { max: 16 }) : use(glyph || 'file', { x: 5, y: 5, size: 14, color: ink, sw: 2.4 })}`;
    case 'hexagon':
      return `<path d="${HEX}" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>${short ? sigla(short, ink, { max: 14.5 }) : use(glyph || 'file', { x: 5.5, y: 5.5, size: 13, color: ink, sw: 2.4 })}`;
    case 'pixel':
      return `<path d="${PIXEL}" fill="currentColor" shape-rendering="crispEdges"/><path d="M5 19h14v1.5H5z" fill="#000" opacity="0.25" shape-rendering="crispEdges"/>${short ? sigla(short, ink, { mono: true, max: 16, cy: 11.5 }) : use(glyph || 'file', { x: 5, y: 5, size: 14, color: ink, sw: 2.6 })}`;
    case 'metal':
      return `<rect x="1.5" y="1.5" width="21" height="21" rx="4" fill="currentColor"/><rect x="1.5" y="1.5" width="21" height="9.5" rx="4" fill="#fff" opacity="0.22"/><rect x="2" y="2" width="20" height="20" rx="3.6" fill="none" stroke="#000" stroke-opacity="0.32" stroke-width="1"/>${short ? sigla(short, ink) : use(glyph || 'file', { x: 5, y: 5, size: 14, color: ink, sw: 2.4 })}`;
    case 'glass': {
      const inner = glyph ? use(glyph, { x: 4.5, y: 4.5, size: 15, color: ink, sw: 2.5 }) : sigla(short, ink);
      return `<rect x="1.5" y="1.5" width="21" height="21" rx="3" fill="currentColor"/><path d="M1.5 4.5a3 3 0 0 1 3-3H12L1.5 12z" fill="#fff" opacity="0.28"/><path d="M22.5 12v7.5a3 3 0 0 1-3 3H12z" fill="#000" opacity="0.22"/><rect x="1.5" y="1.5" width="21" height="21" rx="3" fill="none" stroke="#000" stroke-opacity="0.45" stroke-width="1.3"/>${inner}`;
    }
    case 'dot':
      return '<circle cx="12" cy="12" r="5" fill="currentColor"/>';
    default: // outline, thin, mono
      return use(meta.icon || 'file', { sw });
  }
}

function newFile(theme, name) {
  const { key, meta } = resolveFileKind(name);
  const color = paletteColor(theme, meta.color);
  if (theme.style === 'emoji') return { key, className: classFor(theme, 'emoji-icon'), text: meta.emoji || '📄' };
  if (theme.style === 'pill') {
    const label = String(meta.badge || meta.short || 'FILE').slice(0, 4);
    return { key, className: classFor(theme), text: label, color };
  }
  return { key, className: classFor(theme), html: `${SVG_OPEN}${fileBody(theme, meta, color)}</svg>`, color };
}

/* --------------------------------------------------------------------------
   Pastas (temas novos)
   -------------------------------------------------------------------------- */
function folderBaseHex(theme, kind, name) {
  if (theme.folders === 'rainbow') return rainbowHex(name);
  if (theme.folders === 'single') return theme.folderColor || DEFAULT_FOLDER;
  return kind?.color || theme.folderColor || DEFAULT_FOLDER;
}

function newFolder(theme, name, expanded) {
  const kind = theme.folders === 'typed' || theme.folders === 'overlay' ? resolveFolderKind(name) : null;
  const mode = theme.folders;
  const rb = mode === 'rainbow' ? `:r${rainbowBucket(name)}` : '';
  const key = `d:${kind ? kind.id : '-'}:${expanded ? 1 : 0}${rb}`;
  const shape = FOLDER_SHAPE[theme.style] || 'glyph';

  if (shape === 'emoji') {
    const text = kind?.emoji || (expanded ? '📂' : '📁');
    return { key, className: classFor(theme, `emoji-icon${expanded ? ' ith-open' : ''}`), text };
  }

  const color = paletteColor(theme, folderBaseHex(theme, kind, name));
  const ink = inkOn(color);
  const mini = mode === 'overlay' && kind ? kind.glyph : null;
  const sw = strokeFor(theme);
  let body;

  if (shape === 'filled') {
    body = expanded
      ? `<path d="${FOLDER_OPEN_BACK}" fill="currentColor" opacity="0.6"/><path d="${FOLDER_OPEN_FRONT}" fill="currentColor"/>`
      : `<path d="${FOLDER}" fill="currentColor"/>`;
    if (mini) body += use(mini, expanded ? { x: 7.8, y: 10.6, size: 9.4, color: ink, sw: 2.9 } : { x: 7, y: 8.6, size: 10, color: ink, sw: 2.8 });
  } else {
    const glyphName = expanded ? 'folder-open' : (mode === 'typed' && kind?.folderIcon) || 'folder';
    const backdrop = shape === 'duo' ? `<path d="${expanded ? FOLDER_OPEN_BACK : FOLDER}" fill="currentColor" opacity="0.2"/>` : '';
    if (mini) {
      body = `${backdrop}${use(glyphName, { size: 22, sw: sw * 1.05 })}`
        + `<circle cx="17.6" cy="17.4" r="6.4" fill="currentColor"/>${use(mini, { x: 13.4, y: 13.2, size: 8.4, color: ink, sw: 3 })}`;
    } else {
      body = `${backdrop}${use(glyphName, { sw })}`;
    }
  }
  return { key, className: classFor(theme, expanded ? 'ith-open' : ''), html: `${SVG_OPEN}${body}</svg>`, color };
}

/* --------------------------------------------------------------------------
   API
   -------------------------------------------------------------------------- */
/**
 * Descritor do ícone de um arquivo no tema `themeId` (id desconhecido → padrão).
 */
export function describeFileIcon(themeId, fileName = '') {
  const theme = getIconThemeDef(themeId);
  return theme.legacy ? legacyFile(theme, fileName) : newFile(theme, fileName);
}

/** Descritor do ícone de uma pasta. */
export function describeFolderIcon(themeId, folderName = '', expanded = false) {
  const theme = getIconThemeDef(themeId);
  return theme.legacy ? legacyFolder(theme, folderName, !!expanded) : newFolder(theme, folderName, !!expanded);
}

/** Chave de cache (tema + aparência) de um arquivo, sem montar a marcação. */
export function fileIconCacheKey(themeId, fileName = '') {
  const theme = getIconThemeDef(themeId);
  if (theme.legacy) return `${theme.id}|L${legacyFileKey(String(fileName).toLowerCase())}`;
  return `${theme.id}|${resolveFileKind(fileName).key}`;
}

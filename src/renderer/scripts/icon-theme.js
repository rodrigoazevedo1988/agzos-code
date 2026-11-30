/**
 * Temas de ícones do Agzos Code — API usada pelo Explorer, abas, Quick Open,
 * Git e galeria de Configurações.
 *
 * Os temas são dados (icon-themes/registry.js); a marcação é gerada por
 * icon-themes/render.js. Aqui só montamos o <span>: uma vez por tema+aparência,
 * guardado num cache e clonado a cada nó (árvores grandes não recriam SVG).
 *
 * Os 4 temas originais ('lucide-color', 'lucide-minimal', 'badges', 'emoji')
 * mantêm ids e aparência.
 */

import { ICON_THEME_REGISTRY, getIconThemeDef } from '../icon-themes/registry.js';
import {
  describeFileIcon, describeFolderIcon, fileIconCacheKey, legacyFileMeta, legacyFolderMeta,
} from '../icon-themes/render.js';

export {
  FILE_MAP, SPECIAL_FILES, SPECIAL_FOLDERS, EXTRA_SPECIAL_FILES, FOLDER_KINDS, resolveFileKind, resolveFolderKind,
} from '../icon-themes/file-map.js';
export {
  ICON_THEME_REGISTRY, ICON_STYLES, PALETTES, DEFAULT_ICON_THEME, getIconThemeDef, isIconThemeId, normalizeIconThemeId, styleLabel,
} from '../icon-themes/registry.js';
export { describeFileIcon, describeFolderIcon } from '../icon-themes/render.js';

/** Lista { id, label, description, style } de todos os temas (ordem da galeria). */
export const ICON_THEMES = ICON_THEME_REGISTRY.map(({ id, label, description, style }) => ({ id, label, description, style }));

/** Metadados históricos (temas originais). */
export function getFileIconMeta(fileName = '') {
  return legacyFileMeta(fileName);
}

export function getFolderIconMeta(isExpanded, folderName = '') {
  return legacyFolderMeta(isExpanded, folderName);
}

/* --------------------------------------------------------------------------
   DOM + cache
   -------------------------------------------------------------------------- */
const fileCache = new Map(); // tema|aparência → <span> modelo
const folderCache = new Map(); // tema|nome|aberta → <span> modelo
const CACHE_LIMIT = 6000;

function buildSpan(desc) {
  const span = document.createElement('span');
  span.className = desc.className;
  if (desc.html) span.innerHTML = desc.html;
  else if (desc.text !== undefined) span.textContent = desc.text;
  if (desc.color) span.style.color = desc.color;
  if (desc.bg) span.style.backgroundColor = desc.bg;
  return span;
}

function remember(cache, key, make) {
  let tpl = cache.get(key);
  if (!tpl) {
    if (cache.size >= CACHE_LIMIT) cache.clear();
    tpl = make();
    cache.set(key, tpl);
  }
  return tpl.cloneNode(true);
}

export function clearIconCache() {
  fileCache.clear();
  folderCache.clear();
}

export function renderFolderIcon(isExpanded, folderName = '', theme = 'lucide-color') {
  const id = getIconThemeDef(theme).id;
  const key = `${id}|${String(folderName).toLowerCase()}|${isExpanded ? 1 : 0}`;
  return remember(folderCache, key, () => buildSpan(describeFolderIcon(id, folderName, isExpanded)));
}

export function renderFileIcon(fileName = '', theme = 'lucide-color') {
  const id = getIconThemeDef(theme).id;
  return remember(fileCache, fileIconCacheKey(id, fileName), () => buildSpan(describeFileIcon(id, fileName)));
}

export function renderTabIcon(fileName = '', theme = 'lucide-color') {
  const icon = renderFileIcon(fileName, theme);
  icon.classList.add('tab-icon');
  return icon;
}

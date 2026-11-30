/**
 * Aplica um tema de ícones em toda a interface: Explorer, abas, Git, Quick Open
 * e galeria. Usado por Configurações, paleta ("Preferências: Tema de Ícones…")
 * e barra de menus.
 *
 * `persist: false` serve para a prévia ao vivo da paleta (nada vai pro disco).
 */

import { normalizeIconThemeId } from './icon-theme.js';

const State = window.AgzosState;

export async function applyIconTheme(themeId, { persist = true } = {}) {
  const id = normalizeIconThemeId(themeId);
  State.settings.iconTheme = id;
  if (persist) await window.agzos.settings.save(State.settings);
  try {
    const fileTreeMod = await import('./file-tree.js');
    fileTreeMod.refreshTree(true);
  } catch (e) { console.warn('[ícones] explorer:', e); }
  try {
    const tabsMod = await import('./tabs.js');
    tabsMod.renderTabs();
  } catch (e) { console.warn('[ícones] abas:', e); }
  window.dispatchEvent(new CustomEvent('agzos:icon-theme-changed', { detail: { id, persist } }));
  return id;
}

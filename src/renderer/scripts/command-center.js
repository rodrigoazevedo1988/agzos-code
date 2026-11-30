/**
 * Command Center — a barra central do topbar (padrão VS Code).
 *
 * - Fica no centro geométrico da janela; a largura (~40%, 240–640 px) encolhe
 *   para não cobrir os menus à esquerda nem os botões à direita.
 * - Clique abre o Quick Open unificado (command-palette.js), ancorado logo
 *   abaixo da barra, com a mesma largura (positionPalette).
 */

import { commandCenterWidth } from './command-center-utils.js';
import { lucideIcon } from './lucide.js';

const State = window.AgzosState;

const POPUP_MIN_WIDTH = 420;
const EDGE_MARGIN = 16;

/** Pasta aberta (último segmento, local ou ssh://) ou o nome do app. */
function workspaceName() {
  const root = State?.workspaceRoot;
  if (!root) return 'Agzos Code';
  const parts = String(root).replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts.pop() || 'Agzos Code';
}

function updateLabel() {
  const name = document.querySelector('#command-center .cc-name');
  if (name) name.textContent = workspaceName();
}

/** Mede o que ocupa a esquerda/direita do topbar e grava --cc-width. */
export function layoutCommandCenter() {
  const topbar = document.getElementById('topbar');
  const barEl = document.getElementById('command-center');
  if (!topbar || !barEl) return;
  const left = topbar.querySelector('.topbar-left');
  const right = topbar.querySelector('.topbar-right');
  let leftEdge = 0;
  for (const child of left ? left.children : []) {
    // O nome da pasta corta com reticências; não empurra a barra
    if (child.id === 'topbar-workspace' || child.hidden) continue;
    const r = child.getBoundingClientRect();
    if (r.width > 0) leftEdge = Math.max(leftEdge, r.right);
  }
  const rightEdge = right ? right.getBoundingClientRect().left : window.innerWidth;
  const width = commandCenterWidth({ windowWidth: window.innerWidth, leftEdge, rightEdge });
  topbar.style.setProperty('--cc-width', `${width}px`);
  barEl.classList.toggle('cc-narrow', width < 300);
  positionPalette();
}

/**
 * Ancora o popup da paleta logo abaixo da barra (mesma largura, com um mínimo
 * legível). Sem a barra visível, volta ao overlay central de antes.
 */
export function positionPalette() {
  const overlay = document.getElementById('cmd-overlay');
  const palette = overlay?.querySelector('.cmd-palette');
  const barEl = document.getElementById('command-center');
  if (!overlay || !palette) return;
  const r = barEl?.getBoundingClientRect();
  const visible = !!r && r.width > 0 && r.height > 0 && barEl.offsetParent !== null;
  overlay.classList.toggle('cc-anchored', visible);
  if (!visible) {
    palette.style.left = palette.style.top = palette.style.width = '';
    return;
  }
  const maxWidth = window.innerWidth - 2 * EDGE_MARGIN;
  const width = Math.min(maxWidth, Math.max(r.width, POPUP_MIN_WIDTH));
  const center = (r.left + r.right) / 2;
  const left = Math.max(EDGE_MARGIN, Math.min(center - width / 2, window.innerWidth - EDGE_MARGIN - width));
  palette.style.width = `${Math.round(width)}px`;
  palette.style.left = `${Math.round(left)}px`;
  palette.style.top = `${Math.round(r.bottom + 2)}px`;
}

/** Liga a barra: clique/Enter abrem `onOpen`; mantém texto e largura em dia. */
export function setupCommandCenter({ onOpen } = {}) {
  const barEl = document.getElementById('command-center');
  if (!barEl) return;
  const iconHost = barEl.querySelector('.cc-icon');
  if (iconHost && !iconHost.firstChild) iconHost.appendChild(lucideIcon('search', { size: 14, strokeWidth: 1.8 }));
  const isMac = /mac/i.test(navigator.platform || '') || State?.platform === 'darwin';
  if (isMac) {
    const kbd = barEl.querySelector('.cc-kbd');
    if (kbd) kbd.textContent = '⌘P';
    barEl.title = 'Buscar arquivos, comandos e símbolos (⌘P)';
  }
  barEl.addEventListener('click', () => onOpen?.());

  updateLabel();
  const ws = document.getElementById('topbar-workspace');
  if (ws) new MutationObserver(updateLabel).observe(ws, { childList: true, characterData: true, subtree: true });
  window.addEventListener('agzos:workspace-changed', updateLabel);

  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; layoutCommandCenter(); });
  };
  window.addEventListener('resize', schedule);
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(schedule);
    for (const sel of ['#topbar', '#menubar', '.topbar-right', '.topbar-left .topbar-logo']) {
      const el = document.querySelector(sel);
      if (el) ro.observe(el);
    }
  }
  layoutCommandCenter();
}

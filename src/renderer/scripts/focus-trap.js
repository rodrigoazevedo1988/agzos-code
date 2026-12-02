/**
 * Foco preso num diálogo: Tab/Shift+Tab circulam só pelos focáveis visíveis do container.
 * Uso: container.addEventListener('keydown', (e) => trapTab(container, e)).
 */

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])', 'select:not([disabled])',
  'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
].join(',');

export function focusables(container) {
  return [...container.querySelectorAll(FOCUSABLE)]
    .filter((el) => !el.closest('[hidden]') && el.getClientRects().length > 0);
}

export function trapTab(container, e) {
  if (e.key !== 'Tab') return;
  const list = focusables(container);
  if (!list.length) { e.preventDefault(); return; }
  const first = list[0];
  const last = list[list.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || !container.contains(active))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (active === last || !container.contains(active))) {
    e.preventDefault();
    first.focus();
  }
}

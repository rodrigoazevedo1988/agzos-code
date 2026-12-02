/**
 * Sobre o Agzos Code (1.2.5) — modal no tema escolhido.
 *
 * Abre por Ajuda › Sobre (barra de menus in-app e menu nativo, inclusive o item
 * "Sobre" do menu do app no macOS) e pela paleta. Dados vêm do main (app:info);
 * "Verificar atualizações" usa o mesmo updater do menu e mostra o status aqui;
 * "Novidades" mostra o trecho do CHANGELOG da versão atual (app:changelog).
 */

import { formatReleaseDate, formatSupportText, updateStatusFor } from './about-utils.js';
import { sanitizeMarkdown } from './markdown.js';

const STYLE_ID = 'about-modal-style';
let overlay = null;
let lastFocus = null;
let unsubscribeUpdate = null;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.id = STYLE_ID;
    link.rel = 'stylesheet';
    link.href = 'styles/about.css';
    link.onload = () => resolve();
    link.onerror = () => resolve();
    document.head.appendChild(link);
  });
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'text') node.textContent = v;
    else if (k === 'className') node.className = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) if (c) node.appendChild(c);
  return node;
}

/* Marca do Agzos (assets/logo-icon.svg) com traço e preenchimento na cor de destaque do tema. */
const MARK_SVG = `
<svg class="about-mark" viewBox="0 0 305 287" aria-hidden="true" focusable="false">
  <path class="about-mark-fill" d="M277.023 143.111C277.023 215.939 226.055 281.111 154.356 281.111C230.571 281.111 299.001 219.326 299.001 143.111C299.001 66.8958 230.571 5.11111 154.356 5.11111C226.055 5.11111 277.023 70.2832 277.023 143.111Z"/>
  <path class="about-mark-line" pathLength="1" d="M154.356 281.111C226.055 281.111 277.023 215.939 277.023 143.111C277.023 70.2832 226.055 5.11111 154.356 5.11111M154.356 281.111C82.2746 281.111 23.3547 228.886 17.1477 158.417M154.356 281.111C230.571 281.111 299.001 219.326 299.001 143.111C299.001 66.8958 230.571 5.11111 154.356 5.11111M154.356 5.11111C114.617 5.11111 78.8014 21.908 53.6211 48.7894C52.4194 50.0723 53.3452 52.1333 55.1031 52.1333H82.0964H213.358C215.066 52.1333 216.021 54.1032 214.963 55.444L84.7081 220.556C83.6504 221.897 84.6054 223.867 86.3132 223.867H229.203C230.798 223.867 231.779 222.122 230.95 220.76L150.442 88.41C149.693 87.178 147.938 87.0881 147.067 88.2371L109.1 138.304M109.1 138.304C104.186 134.506 97.1244 135.41 93.3265 140.323C89.5286 145.237 90.4328 152.299 95.3462 156.097C100.26 159.894 107.322 158.99 111.12 154.077C114.917 149.163 114.013 142.101 109.1 138.304ZM17.1477 158.417C23.3424 157.979 28.0099 152.603 27.5728 146.409C27.1357 140.214 21.7596 135.546 15.5648 135.983C9.3701 136.421 4.7026 141.797 5.13968 147.991C5.57677 154.186 10.9529 158.854 17.1477 158.417Z"/>
</svg>`;

function focusables(root) {
  return [...root.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')]
    .filter((n) => !n.disabled && !n.closest('[hidden]') && n.offsetParent !== null);
}

export function closeAbout() {
  if (!overlay) return;
  if (unsubscribeUpdate) { unsubscribeUpdate(); unsubscribeUpdate = null; }
  overlay.remove();
  overlay = null;
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  lastFocus = null;
}

function versionRows(info) {
  const rows = [
    ['Electron', info.electron], ['Chromium', info.chrome],
    ['Node.js', info.node], ['V8', info.v8],
    ['Monaco', info.monaco],
  ].filter(([, v]) => v);
  return rows.map(([label, value]) => el('div', { className: 'about-row' }, [
    el('dt', { text: label }),
    el('dd', { text: value }),
  ]));
}

function setStatus(node, status) {
  if (!status) return;
  node.dataset.tone = status.tone;
  node.textContent = status.text;
  node.hidden = false;
}

export async function showAbout() {
  if (overlay) { overlay.querySelector('.about-close')?.focus(); return; }
  lastFocus = document.activeElement;
  const [info] = await Promise.all([window.agzos.app.info(), ensureStyle()]);
  if (overlay) return; // dois cliques seguidos

  const date = formatReleaseDate(info.releaseDate);
  const meta = [info.channel, date && `publicada em ${date}`].filter(Boolean).join(', ');

  overlay = el('div', { className: 'overlay about-overlay', id: 'about-overlay' });
  const dialog = el('div', {
    className: 'about-dialog', role: 'dialog', 'aria-modal': 'true',
    'aria-labelledby': 'about-title', 'aria-describedby': 'about-meta', tabindex: '-1',
  });
  dialog.innerHTML = `
    <header class="about-head">
      <div class="about-brand">${MARK_SVG}</div>
      <div class="about-ident">
        <h2 id="about-title" class="about-name"></h2>
        <p class="about-version" data-testid="about-version"></p>
        <p id="about-meta" class="about-meta"></p>
      </div>
      <button type="button" class="about-close" aria-label="Fechar">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 3.5l9 9m0-9l-9 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      </button>
    </header>
    <section class="about-body" data-view="info">
      <dl class="about-grid"></dl>
      <dl class="about-system">
        <div class="about-row"><dt>Sistema</dt><dd class="about-os"></dd></div>
        <div class="about-row about-data" hidden><dt>Pasta de dados</dt><dd><button type="button" class="about-path"></button></dd></div>
      </dl>
    </section>
    <section class="about-notes" hidden aria-labelledby="about-notes-title">
      <h3 id="about-notes-title" class="about-notes-title"></h3>
      <div class="about-notes-body"></div>
    </section>
    <p class="about-status" role="status" aria-live="polite" hidden></p>
    <footer class="about-actions">
      <button type="button" class="about-btn about-btn-primary" data-act="update">Verificar atualizações</button>
      <button type="button" class="about-btn" data-act="notes" aria-expanded="false">Novidades</button>
      <button type="button" class="about-btn" data-act="copy">Copiar informações</button>
      <button type="button" class="about-btn about-btn-quiet" data-act="close">Fechar</button>
    </footer>
    <p class="about-legal"><span>© 2026 Agzos</span></p>`;
  overlay.appendChild(dialog);

  dialog.querySelector('.about-name').textContent = info.name || 'Agzos Code';
  dialog.querySelector('.about-version').textContent = info.version || '';
  dialog.querySelector('.about-meta').textContent = meta;
  dialog.querySelector('.about-grid').append(...versionRows(info));
  dialog.querySelector('.about-os').textContent = info.os || `${info.platform}/${info.arch}`;
  if (info.userData) {
    const row = dialog.querySelector('.about-data');
    const btn = row.querySelector('.about-path');
    btn.textContent = info.userData;
    btn.title = 'Abrir a pasta de dados';
    btn.addEventListener('click', () => window.agzos.app.openDataFolder?.());
    row.hidden = false;
  }
  if (info.homepage) {
    const link = el('a', { href: info.homepage, className: 'about-link', text: 'Código-fonte no GitHub' });
    link.addEventListener('click', (e) => { e.preventDefault(); window.agzos.app.openExternal(info.homepage); });
    dialog.querySelector('.about-legal').appendChild(link);
  }

  const status = dialog.querySelector('.about-status');
  const body = dialog.querySelector('.about-body');
  const notes = dialog.querySelector('.about-notes');
  const btnUpdate = dialog.querySelector('[data-act="update"]');
  const btnNotes = dialog.querySelector('[data-act="notes"]');
  const btnCopy = dialog.querySelector('[data-act="copy"]');

  // Avisos do updater enquanto o modal está aberto (os toasts do app continuam).
  let checking = false;
  unsubscribeUpdate = window.agzos.update?.onNotice?.((notice) => {
    const s = updateStatusFor(notice);
    if (!s) return;
    setStatus(status, s);
    if (s.tone !== 'busy') { checking = false; btnUpdate.disabled = false; }
  }) || null;

  btnUpdate.addEventListener('click', async () => {
    if (checking) return;
    checking = true;
    btnUpdate.disabled = true;
    setStatus(status, { tone: 'busy', text: 'Verificando atualizações…' });
    let ok = false;
    try { ok = await window.agzos.update.check(); } catch (err) {
      setStatus(status, { tone: 'error', text: `Não foi possível verificar: ${err?.message || err}` });
    }
    if (!overlay) return;
    if (ok === false && checking) {
      setStatus(status, info.isPackaged
        ? { tone: 'error', text: 'Não foi possível verificar agora. Tente de novo em instantes.' }
        : { tone: 'info', text: 'A verificação de atualizações só funciona no app instalado.' });
    }
    if (ok === false || !checking) { checking = false; btnUpdate.disabled = false; }
  });

  let notesLoaded = false;
  btnNotes.addEventListener('click', async () => {
    const showing = !notes.hidden;
    if (showing) {
      notes.hidden = true; body.hidden = false;
      btnNotes.textContent = 'Novidades'; btnNotes.setAttribute('aria-expanded', 'false');
      return;
    }
    if (!notesLoaded) {
      const section = await window.agzos.app.changelog?.().catch(() => null);
      if (!overlay) return;
      if (!section) {
        if (info.homepage) {
          window.agzos.app.openExternal(`${info.homepage}/blob/main/CHANGELOG.md`);
          setStatus(status, { tone: 'info', text: 'As notas da versão foram abertas no navegador.' });
        } else {
          setStatus(status, { tone: 'error', text: 'As notas desta versão não estão disponíveis offline.' });
        }
        return;
      }
      dialog.querySelector('.about-notes-title').textContent = `Novidades da versão ${section.version}`;
      dialog.querySelector('.about-notes-body').innerHTML = sanitizeMarkdown(section.body);
      notesLoaded = true;
    }
    body.hidden = true; notes.hidden = false;
    btnNotes.textContent = 'Voltar'; btnNotes.setAttribute('aria-expanded', 'true');
    notes.scrollTop = 0;
  });

  btnCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(formatSupportText(info));
      setStatus(status, { tone: 'ok', text: 'Informações copiadas. Cole no seu pedido de suporte.' });
    } catch {
      setStatus(status, { tone: 'error', text: 'Não foi possível copiar para a área de transferência.' });
    }
  });

  dialog.querySelector('.about-close').addEventListener('click', closeAbout);
  dialog.querySelector('[data-act="close"]').addEventListener('click', closeAbout);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeAbout(); });

  // Esc fecha; Tab fica preso dentro do diálogo.
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      closeAbout();
      return;
    }
    if (e.key !== 'Tab') return;
    const list = focusables(dialog);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialog || !dialog.contains(active))) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
      e.preventDefault(); first.focus();
    }
  });

  document.body.appendChild(overlay);
  // Foco no próprio diálogo: o leitor de tela anuncia o título; Tab vai aos botões.
  dialog.focus();
}

/**
 * Navegador de pastas remotas (1.2.1) — o "Abrir pasta" do Remote-SSH.
 *
 * openRemoteBrowser({ authority, label, start, home }) abre um modal com:
 * - campo de caminho editável no topo (`/var/www` + Enter navega; "~" = home;
 *   o texto depois da última "/" filtra a lista);
 * - pastas remotas recentes daquele host (abrem direto);
 * - lista de pastas com ícone, ".." para subir;
 * - "Abrir esta pasta" (nesta janela) e "Abrir em nova janela".
 * Permissão negada / pasta inexistente: fica na pasta atual com aviso.
 * Conexão perdida: aviso com "Reconectar" (a faixa global também aparece).
 * SFTP ausente no servidor: fecha e explica (o terminal SSH continua disponível).
 *
 * Listagem via window.agzos.remote.browse (remote:browse no main). Sem innerHTML.
 */

import { toast } from './toast.js';
import { lucideIcon } from './lucide.js';
import { splitBrowseInput, resolveBrowsePath, filterDirs, recentsForHost, browseError } from './remote-browser-utils.js';

const api = () => window.agzos?.remote;
let current = null; // instância aberta (uma por vez)

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function button(cls, icon, text, id) {
  const b = el('button', cls);
  b.type = 'button';
  if (id) b.id = id;
  if (icon) b.append(lucideIcon(icon, { size: 14, strokeWidth: 1.9 }));
  b.append(el('span', null, text));
  return b;
}

async function loadRecents() {
  try {
    const s = await window.agzos.settings.load();
    return Array.isArray(s?.recentFolders) ? s.recentFolders : [];
  } catch {
    return [];
  }
}

const withSlash = (p) => (p === '/' ? '/' : `${p}/`);

export function isRemoteBrowserOpen() {
  return !!current;
}

export function closeRemoteBrowser() {
  current?.close(null);
}

/**
 * Abre o navegador. Resolve com { action: 'open'|'new-window', uri } ou null (cancelado).
 * onOpen(uri) / onOpenNewWindow(uri) fazem a abertura (padrão: remote.js).
 */
export function openRemoteBrowser({ authority, label, start = '~', home = null, onOpen, onOpenNewWindow } = {}) {
  closeRemoteBrowser();
  const host = label || authority;
  return new Promise((resolve) => {
    const state = { cwd: null, home, parent: null, dirs: [], uri: null, active: 0, seq: 0, loading: false, keyed: false };
    const previousFocus = document.activeElement;

    const overlay = el('div', 'remote-browser-overlay');
    const dlg = el('div', 'remote-browser');
    dlg.id = 'remote-browser';
    dlg.dataset.authority = authority;
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', `Abrir pasta em ${host} via SSH`);

    const head = el('div', 'remote-browser-head');
    const hIcon = el('span', 'remote-browser-icon');
    hIcon.append(lucideIcon('server', { size: 16, strokeWidth: 1.9 }));
    const title = el('h2', 'remote-browser-title', `Abrir pasta — SSH: ${host}`);
    const closeBtn = el('button', 'remote-browser-close');
    closeBtn.type = 'button';
    closeBtn.title = 'Fechar (Esc)';
    closeBtn.setAttribute('aria-label', 'Fechar');
    closeBtn.append(lucideIcon('x', { size: 15 }));
    head.append(hIcon, title, closeBtn);

    const input = el('input', 'remote-browser-path');
    input.id = 'remote-browser-path';
    input.type = 'text';
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Caminho no servidor');
    input.placeholder = '/caminho/no/servidor';

    const msg = el('div', 'remote-browser-msg');
    msg.id = 'remote-browser-msg';
    msg.setAttribute('role', 'status');
    msg.hidden = true;

    const body = el('div', 'remote-browser-body');
    const recentWrap = el('div', 'remote-browser-recents');
    recentWrap.hidden = true;
    const list = el('ul', 'remote-browser-list');
    list.id = 'remote-browser-list';
    list.setAttribute('role', 'listbox');
    body.append(recentWrap, list);

    const foot = el('div', 'remote-browser-foot');
    const where = el('span', 'remote-browser-where');
    const cancel = button('git-btn git-btn-ghost', null, 'Cancelar', 'remote-browser-cancel');
    const newWin = button('git-btn git-btn-ghost', 'app-window', 'Abrir em nova janela', 'remote-browser-new-window');
    const openHere = button('git-btn git-btn-primary', 'folder-open', 'Abrir esta pasta', 'remote-browser-open');
    foot.append(where, cancel, newWin, openHere);

    dlg.append(head, input, msg, body, foot);
    overlay.append(dlg);
    document.body.append(overlay);

    function close(result) {
      if (current !== instance) return;
      current = null;
      window.removeEventListener('agzos:remote-state', onState);
      overlay.remove();
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
      resolve(result);
    }
    const instance = { close };
    current = instance;

    function showMsg(text, { kind = 'warn', reconnect = false } = {}) {
      msg.replaceChildren();
      if (!text) { msg.hidden = true; return; }
      msg.hidden = false;
      msg.dataset.kind = kind;
      msg.append(lucideIcon(kind === 'error' ? 'triangle-alert' : 'info', { size: 14 }), el('span', null, text));
      if (reconnect) {
        const b = button('remote-browser-reconnect', 'refresh-cw', 'Reconectar', 'remote-browser-reconnect');
        b.addEventListener('click', async () => {
          b.disabled = true;
          const r = await api()?.reconnect(authority);
          if (r?.ok) { showMsg(''); navigate(state.cwd || start); } else {
            b.disabled = false;
            showMsg(r?.error || `Não foi possível reconectar a ${host}.`, { kind: 'error', reconnect: true });
          }
        });
        msg.append(b);
      }
    }

    function visibleItems() {
      const { dir, filter } = splitBrowseInput(input.value);
      const sameDir = state.cwd && (resolveBrowsePath(dir || '/', state) === state.cwd || dir === '');
      const q = sameDir ? filter : '';
      const items = [];
      if (state.parent && !q) items.push({ name: '..', path: state.parent, up: true });
      for (const d of filterDirs(state.dirs, q)) items.push(d);
      return items;
    }

    function renderList() {
      const items = visibleItems();
      if (state.active >= items.length) state.active = Math.max(0, items.length - 1);
      list.replaceChildren();
      if (state.loading && !state.cwd) {
        list.append(el('li', 'remote-browser-empty', 'Carregando…'));
        return;
      }
      if (!items.length) {
        list.append(el('li', 'remote-browser-empty', state.dirs.length ? 'Nenhuma pasta corresponde ao filtro.' : 'Nenhuma subpasta.'));
        return;
      }
      items.forEach((d, i) => {
        const li = el('li', 'remote-browser-item');
        li.dataset.name = d.name;
        li.setAttribute('role', 'option');
        if (i === state.active) { li.classList.add('active'); li.setAttribute('aria-selected', 'true'); }
        const ic = el('span', 'remote-browser-item-icon');
        ic.append(lucideIcon(d.up ? 'corner-left-up' : 'folder-closed', { size: 15, strokeWidth: 1.8 }));
        li.append(ic, el('span', 'remote-browser-item-name', d.name));
        if (d.up) li.append(el('span', 'remote-browser-item-desc', 'Pasta acima'));
        li.addEventListener('mouseenter', () => {
          state.active = i;
          for (const c of list.children) c.classList.toggle('active', c === li);
        });
        li.addEventListener('click', () => navigate(d.path));
        list.append(li);
      });
      list.children[state.active]?.scrollIntoView?.({ block: 'nearest' });
    }

    async function renderRecents() {
      const recents = recentsForHost(await loadRecents(), authority);
      if (current !== instance) return;
      recentWrap.replaceChildren();
      recentWrap.hidden = !recents.length;
      if (!recents.length) return;
      recentWrap.append(el('div', 'remote-browser-section', 'Recentes neste servidor'));
      for (const r of recents.slice(0, 5)) {
        const b = el('button', 'remote-browser-recent');
        b.type = 'button';
        b.dataset.uri = r.uri;
        b.title = `Abrir ${r.path}`;
        b.append(lucideIcon('folder-open', { size: 14, strokeWidth: 1.8 }), el('span', 'remote-browser-item-name', r.name), el('span', 'remote-browser-item-desc', r.path));
        b.addEventListener('click', () => finish('open', r.uri));
        recentWrap.append(b);
      }
    }

    async function navigate(target) {
      const seq = ++state.seq;
      state.loading = true;
      dlg.classList.add('loading');
      if (!state.cwd) renderList();
      const res = await api()?.browse(authority, target);
      if (seq !== state.seq || current !== instance) return;
      state.loading = false;
      dlg.classList.remove('loading');
      if (!res?.ok) {
        const shown = typeof target === 'string' && target.startsWith('/') ? target : (state.cwd || target);
        const e = browseError(res, { host, path: shown });
        if (!state.cwd && (e.kind === 'sftp' || e.kind === 'lost' || e.kind === 'other')) {
          close(null);
          toast(e.message, 'error', 9000);
          return;
        }
        if (e.kind === 'sftp') {
          showMsg(e.message, { kind: 'error' });
        } else {
          showMsg(e.message, { kind: e.kind === 'lost' ? 'error' : 'warn', reconnect: e.kind === 'lost' });
        }
        if (state.cwd) input.value = withSlash(state.cwd);
        renderList();
        return;
      }
      showMsg('');
      state.cwd = res.path;
      state.home = res.home || state.home;
      state.parent = res.parent;
      state.dirs = Array.isArray(res.dirs) ? res.dirs : [];
      state.uri = res.uri;
      state.active = 0;
      state.keyed = false;
      input.value = withSlash(res.path);
      where.textContent = res.path;
      dlg.dataset.path = res.path;
      renderList();
      input.focus();
    }

    async function finish(action, uri) {
      if (!uri) return;
      close({ action, uri });
      try {
        if (action === 'new-window') {
          if (onOpenNewWindow) await onOpenNewWindow(uri);
          else await api()?.openInNewWindow(uri);
        } else if (onOpen) {
          await onOpen(uri);
        } else {
          const m = await import('./remote.js');
          await m.openRemoteFolder(uri);
        }
      } catch (err) {
        toast(`Não foi possível abrir a pasta remota: ${err?.message || err}`, 'error', 6000);
      }
    }

    function onEnter() {
      const { dir, filter } = splitBrowseInput(input.value);
      const items = visibleItems();
      const typedDir = resolveBrowsePath(dir || '/', state);
      const sameDir = state.cwd && (dir === '' || typedDir === state.cwd);
      if (sameDir && !filter) {
        // Sem filtro: Enter entra no item marcado com as setas; sem marcação, abre esta pasta.
        if (state.keyed && items[state.active]) return navigate(items[state.active].path);
        return finish('open', state.uri);
      }
      if (sameDir && filter && items[state.active]) return navigate(items[state.active].path);
      const target = resolveBrowsePath(input.value, state);
      if (!target) { showMsg('Caminho inválido. Use um caminho absoluto (/var/www), "~" ou "~/pasta".', { kind: 'warn' }); return null; }
      return navigate(target);
    }

    input.addEventListener('input', () => { state.active = 0; state.keyed = false; renderList(); });
    input.addEventListener('keydown', (e) => {
      const items = visibleItems();
      if (e.key === 'Escape') { e.preventDefault(); close(null); } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.keyed = true;
        state.active = items.length ? (state.active + 1) % items.length : 0;
        renderList();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.keyed = true;
        state.active = items.length ? (state.active - 1 + items.length) % items.length : 0;
        renderList();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onEnter();
      } else if (e.key === 'Tab' && !e.shiftKey && items[state.active] && splitBrowseInput(input.value).filter) {
        // Tab completa o nome da pasta marcada.
        e.preventDefault();
        input.value = withSlash(items[state.active].path);
        navigate(items[state.active].path);
      }
    });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(null); } });
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(null); });
    closeBtn.addEventListener('click', () => close(null));
    cancel.addEventListener('click', () => close(null));
    openHere.addEventListener('click', () => finish('open', state.uri));
    newWin.addEventListener('click', () => finish('new-window', state.uri));

    // Queda durante a navegação: aviso no próprio navegador; volta → recarrega.
    function onState(e) {
      const st = e.detail;
      if (!st || st.authority !== authority) return;
      if (st.state === 'lost' || st.state === 'reconnecting') {
        showMsg(`Conexão com ${host} perdida — reconectando…`, { kind: 'error' });
      } else if (st.state === 'failed') {
        showMsg(`Conexão com ${host} perdida.`, { kind: 'error', reconnect: st.code !== 'HOSTKEY_MISMATCH' });
      } else if (st.state === 'connected' && !msg.hidden) {
        showMsg('');
        navigate(state.cwd || start);
      }
    }
    window.addEventListener('agzos:remote-state', onState);

    renderList();
    renderRecents();
    input.focus();
    navigate(start || '~');
  });
}

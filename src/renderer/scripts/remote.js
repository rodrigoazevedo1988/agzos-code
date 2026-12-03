/**
 * Pasta remota via SSH (1.2.0) — lado do renderer.
 *
 * - Diálogos pedidos pelo main (window.agzos.remote.onPrompt): senha/passphrase com
 *   "Lembrar no cofre do sistema" e confirmação de host key desconhecida.
 * - Host key divergente: aviso de possível ataque, só com "Fechar" (sem continuar).
 * - Faixa no topo quando a conexão cai: reconexão automática e botão "Reconectar".
 * - Escolher um host no botão `><` (ssh.js): conecta → navegador de pastas
 *   (remote-browser.js) → abrir aqui ou em nova janela. Título e status bar
 *   mostram `SSH: <host>`. "Desconectar" fecha a pasta e a conexão.
 * - Arquivos remotos abertos: mudança externa conferida por stat a cada 5 s (em paralelo;
 *   30 s com a janela sem foco; na hora ao voltar o foco).
 */

import { toast } from './toast.js';
import { openGitDialog } from './git-dialog.js';
import { isRemotePath, remoteAuthority, remotePathPart, remoteFolderLabel } from './remote-paths.js';

const api = () => window.agzos?.remote;
const State = window.AgzosState;

/* --------------------------------------------------------------------------
   Diálogos pedidos pelo main
   -------------------------------------------------------------------------- */
async function askSecret(p) {
  const isPass = p.secret === 'passphrase';
  // keyboard-interactive (OTP/2FA): título = texto do prompt; eco só se o servidor pedir.
  const isKi = p.secret === 'keyboard-interactive';
  const fields = [
    {
      name: 'value', type: isKi && p.echo ? 'text' : 'password', label: isKi ? 'Resposta' : (isPass ? 'Passphrase' : 'Senha'),
      required: true, autofocus: true,
    },
  ];
  if (p.canRemember !== false) fields.push({ name: 'remember', type: 'checkbox', label: 'Lembrar no cofre do sistema' });
  const res = await openGitDialog({
    id: 'remote-secret-dialog',
    title: p.title || (isPass ? 'Passphrase da chave SSH' : `Senha de ${p.target || 'host'}`),
    icon: 'key-round',
    description: p.message || (isPass ? `Chave ${p.keyPath || ''}` : `Autenticação SSH em ${p.target || 'host'}.`),
    submitLabel: 'Continuar',
    fields,
  });
  if (!res || typeof res.value !== 'string') return null;
  return { value: res.value, remember: !!res.remember };
}

async function askHostKey(p) {
  const where = p.port && p.port !== 22 ? `${p.host}:${p.port}` : p.host;
  const res = await openGitDialog({
    id: 'remote-hostkey-dialog',
    title: 'Host SSH desconhecido',
    icon: 'shield',
    description: `A autenticidade de ${p.label || where} (${where}) não pode ser confirmada. `
      + `Fingerprint da chave ${p.keyType || ''}: ${p.fingerprint}. `
      + 'Confira com o administrador do servidor antes de confiar. Ao confiar, a chave é gravada no ~/.ssh/known_hosts.',
    submitLabel: 'Confiar e conectar',
    fields: [],
  });
  return !!res;
}

/** Host key divergente: só informa e fecha. Não há como seguir por aqui. */
export async function showHostKeyBlocked(message) {
  const p = openGitDialog({
    id: 'remote-hostkey-blocked',
    title: 'Conexão bloqueada: chave do host mudou',
    icon: 'shield-alert',
    description: message,
    submitLabel: 'Fechar',
    danger: true,
    fields: [],
  });
  // Só "Fechar": esconde o segundo botão para não sugerir uma escolha.
  setTimeout(() => {
    const dlg = document.getElementById('remote-hostkey-blocked');
    dlg?.querySelector('.git-btn-ghost')?.remove();
  }, 0);
  await p;
}

async function handlePrompt(payload) {
  if (!payload || typeof payload !== 'object') return null;
  if (payload.kind === 'secret') return askSecret(payload);
  if (payload.kind === 'hostkey') return askHostKey(payload);
  return null;
}

/* --------------------------------------------------------------------------
   Conectar (com mensagens de erro claras)
   -------------------------------------------------------------------------- */
export async function connectRemote(target) {
  const res = await api()?.connect(target);
  if (res?.ok) return res;
  if (res?.code === 'HOSTKEY_MISMATCH') await showHostKeyBlocked(res.error);
  else if (res?.code !== 'CANCELLED' && res?.code !== 'HOSTKEY_REJECTED') toast(res?.error || 'Falha ao conectar.', 'error', 8000);
  return null;
}

/* --------------------------------------------------------------------------
   Faixa "Conexão perdida"
   -------------------------------------------------------------------------- */
const MAX_TRIES = 3;

function bannerFor(st) {
  const area = document.getElementById('editor-area');
  if (!area) return null;
  let bar = document.getElementById('remote-banner');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'remote-banner';
    bar.className = 'remote-banner';
    bar.setAttribute('role', 'alert');
    area.prepend(bar);
  }
  bar.dataset.authority = st.authority;
  return bar;
}

function renderState(st) {
  if (!st || !st.authority) return;
  window.dispatchEvent(new CustomEvent('agzos:remote-state', { detail: st }));
  const current = document.getElementById('remote-banner');
  if (st.state === 'connected' || st.state === 'closed' || st.state === 'connecting') {
    if (current && current.dataset.authority === st.authority) current.remove();
    return;
  }
  const bar = bannerFor(st);
  if (!bar) return;
  const text = document.createElement('span');
  text.className = 'remote-banner-text';
  if (st.state === 'failed') {
    text.textContent = `Conexão com ${st.label} perdida`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'remote-banner-reconnect';
    btn.textContent = 'Reconectar';
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const r = await api()?.reconnect(st.authority);
      if (!r?.ok) {
        btn.disabled = false;
        if (r?.code === 'HOSTKEY_MISMATCH') await showHostKeyBlocked(r.error);
        else toast(r?.error || 'Falha ao reconectar.', 'error', 6000);
      }
    });
    const hint = document.createElement('span');
    hint.className = 'remote-banner-hint';
    hint.textContent = st.error && st.code === 'HOSTKEY_MISMATCH' ? st.error : 'As alterações não salvas continuam no editor.';
    bar.replaceChildren(text, document.createTextNode(' — '), btn, hint);
    if (st.code === 'HOSTKEY_MISMATCH') btn.remove();
  } else {
    const attempt = st.attempt ? ` (tentativa ${st.attempt}/${MAX_TRIES})` : '';
    text.textContent = `Conexão com ${st.label} perdida — reconectando${attempt}…`;
    bar.replaceChildren(text);
  }
}

/* --------------------------------------------------------------------------
   Abrir pasta remota (1.2.1: escolher o host no botão `><` → conecta → navegador)
   -------------------------------------------------------------------------- */
const connected = new Map(); // authority → { label, home, homeUri }

/** Compatibilidade (paleta/testes antigos): o seletor do botão remoto já abre pastas. */
export async function openRemoteFolderFlow() {
  const m = await import('./ssh.js');
  return m.openRemotePicker();
}

/**
 * Conecta (diálogos de host key/senha do main) e abre o navegador de pastas na
 * home do usuário no servidor. target: alias do ~/.ssh/config ou usuario@host[:porta].
 */
export async function connectAndBrowse(target) {
  toast(`Conectando a ${target}…`, 'info', 2000);
  const res = await connectRemote(target);
  if (!res) return null;
  connected.set(res.authority, res);
  return browseRemote(res.authority, res.home || '~');
}

/** Navegador de pastas de um host já conectado nesta janela. */
export async function browseRemote(authority, start = '~') {
  const { openRemoteBrowser } = await import('./remote-browser.js');
  const info = connected.get(authority);
  return openRemoteBrowser({ authority, label: info?.label || authority, start, home: info?.home || null });
}

/**
 * "Abrir outra pasta neste servidor": reconecta se preciso e abre o navegador
 * na pasta-mãe da pasta atual.
 */
export async function browseCurrentServer() {
  const root = State.workspaceRoot;
  if (!isRemotePath(root) || !(await ensureConnectedFor(root))) return null;
  const p = remotePathPart(root) || '/';
  const start = p === '/' ? '/' : (p.replace(/\/+$/, '').replace(/\/[^/]*$/, '') || '/');
  return browseRemote(remoteAuthority(root), start);
}

/** "Desconectar": fecha a pasta remota (abas pedem confirmação) e encerra a conexão. */
export async function disconnectCurrent() {
  const root = State.workspaceRoot;
  if (!isRemotePath(root)) return false;
  const authority = remoteAuthority(root);
  const ft = await import('./file-tree.js');
  if (!(await ft.closeWorkspace())) return false;
  try { await api()?.disconnect(authority); } catch { /* já caiu */ }
  connected.delete(authority);
  toast(`Desconectado de ${remoteFolderLabel(root, connected).host}.`, 'info', 2000);
  return true;
}

/** Garante a conexão desta janela com o host de uma URI ssh:// (recentes, nova janela). */
export async function ensureConnectedFor(uri) {
  const authority = remoteAuthority(uri);
  if (!authority) return false;
  const list = (await api()?.list()) || [];
  if (list.some((c) => c.authority === authority && c.state === 'connected')) return true;
  const res = await connectRemote(authority);
  if (res) connected.set(res.authority, res);
  return !!res;
}

export async function openRemoteFolder(uri) {
  const m = await import('./file-tree.js');
  await m.openWorkspace(uri);
  const cp = await import('./command-palette.js');
  cp.invalidateQuickOpenCache?.();
}

/* --------------------------------------------------------------------------
   Título, status bar e mudança externa (stat a cada 5 s)
   -------------------------------------------------------------------------- */
function syncChrome() {
  const root = State.workspaceRoot;
  const remote = isRemotePath(root);
  document.body.classList.toggle('remote-workspace', remote);
  if (remote) {
    const label = remoteFolderLabel(root, connected);
    const base = document.title.replace(/ — SSH: .*? — Agzos Code$/, ' — Agzos Code');
    document.title = base.endsWith(' — Agzos Code') ? base.replace(/ — Agzos Code$/, ` — SSH: ${label.host} — Agzos Code`) : `${label.folder} — SSH: ${label.host} — Agzos Code`;
  }
  window.dispatchEvent(new CustomEvent('agzos:remote-workspace', { detail: { root, remote } }));
}

const POLL_MS = 5000;
/** Janela sem foco: confere bem menos (a volta do foco confere na hora). */
const POLL_BLURRED_MS = 30_000;
const POLL_PARALLEL = 16;
const baselines = new Map(); // caminho → mtime visto no host
let polling = null;
let lastPoll = 0;

async function statOf(p) {
  try { return await window.agzos.fs.stat(p); } catch { return null; }
}

/**
 * Confere mudança externa nos arquivos remotos abertos. Os stats saem em paralelo
 * (limitado) — antes iam um por vez, e com 10 abas a 80 ms de latência eram
 * ~1,6 s de requisições em fila na mesma sessão SFTP, a cada 5 s. O ativo vai primeiro.
 * Base do primeiro stat: o mtime lido ao abrir (mudança nos primeiros 5 s não se perde).
 */
async function pollExternalChanges() {
  if (polling) return polling;
  polling = (async () => {
    lastPoll = Date.now();
    for (const key of [...baselines.keys()]) if (!State.files.has(key)) baselines.delete(key);
    const active = State.activePath;
    const paths = [...State.files.keys()].filter(isRemotePath)
      .sort((a, b) => (b === active) - (a === active));
    const changed = [];
    let next = 0;
    const worker = async () => {
      while (next < paths.length) {
        const p = paths[next++];
        const st = await statOf(p);
        if (!st) continue;
        const file = State.files.get(p);
        let prev = baselines.get(p);
        if (prev === undefined && file && !file.dirty && file.mtime > 0) prev = file.mtime;
        baselines.set(p, st.mtime);
        if (prev === undefined || prev === st.mtime) continue;
        changed.push(p);
      }
    };
    await Promise.all(Array.from({ length: Math.min(POLL_PARALLEL, paths.length) }, worker));
    if (!changed.length) return;
    const ed = await import('./editor.js');
    for (const p of changed) await ed.handleExternalChange(p);
  })();
  try { return await polling; } finally { polling = null; }
}

function pollTick() {
  if (document.hidden) return;
  const focused = typeof document.hasFocus !== 'function' || document.hasFocus();
  if (!focused && Date.now() - lastPoll < POLL_BLURRED_MS) return;
  pollExternalChanges().catch(() => {});
}

export function setupRemote() {
  const r = api();
  if (!r) return;
  r.onPrompt(handlePrompt);
  r.onState(renderState);
  window.addEventListener('agzos:workspace-changed', syncChrome);
  window.addEventListener('agzos:active-file-changed', () => { if (isRemotePath(State.workspaceRoot)) syncChrome(); });
  // Depois de salvar, o mtime novo do host vira a base (não é mudança externa).
  window.addEventListener('agzos:file-saved', async (e) => {
    const p = e.detail?.path;
    if (!isRemotePath(p)) return;
    const st = await statOf(p);
    if (st) baselines.set(p, st.mtime);
  });
  setInterval(pollTick, POLL_MS);
  // Voltou para a janela (ex.: editou no terminal do host): confere já.
  window.addEventListener('focus', () => {
    if (Date.now() - lastPoll > 1000) pollExternalChanges().catch(() => {});
  });
  window.AgzosRemote = {
    connect: connectRemote,
    openFolder: openRemoteFolder,
    openFlow: openRemoteFolderFlow,
    connectAndBrowse,
    browse: browseRemote,
    pollNow: pollExternalChanges,
  };
  // Janela aberta por "Abrir em nova janela": conecta aqui e abre a pasta.
  r.takePending?.().then(async (uri) => {
    if (uri && await ensureConnectedFor(uri)) await openRemoteFolder(uri);
  }).catch(() => {});
}

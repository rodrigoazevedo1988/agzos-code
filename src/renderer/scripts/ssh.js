/**
 * Botão remoto `><` da status bar, seletor de conexão e comandos da paleta.
 *
 * 1.2.1 (como o Remote-SSH do VS Code): escolher um host conecta (SSH/SFTP,
 * remote.js) e abre o navegador de pastas na home do usuário. O terminal SSH
 * (cliente `ssh` do sistema, createTerminal({ ssh })) é a ação secundária: botão
 * no item do host ou Ctrl+Enter; o perfil "SSH…" do terminal abre o seletor em
 * modo terminal. Com a janela numa pasta remota, as ações do servidor vêm primeiro.
 */

import { toast } from './toast.js';
import { lucideIcon } from './lucide.js';
import { showPicker, registerCommands } from './command-palette.js';
import { openGitDialog } from './git-dialog.js';
import { remotePickerItems, remoteStatus, suggestAlias } from './ssh-utils.js';

const PICKER_TITLE = 'Selecione uma opção para abrir uma conexão remota';
const TARGET_HINT = 'usuario@host ou usuario@host:porta';

const api = () => window.agzos?.ssh;
const terminal = () => import('./terminal.js');

async function loadHosts() {
  try {
    const res = await api()?.hosts();
    return { hosts: Array.isArray(res?.hosts) ? res.hosts : [], sshAvailable: res?.sshAvailable !== false };
  } catch (err) {
    console.warn('[ssh] hosts indisponíveis:', err);
    return { hosts: [], sshAvailable: true };
  }
}

function sshMissingToast() {
  const win = navigator.platform.toLowerCase().includes('win');
  toast(win
    ? 'Cliente SSH não encontrado. Instale o recurso opcional "Cliente OpenSSH" (Configurações > Sistema > Recursos opcionais).'
    : 'Cliente SSH não encontrado. Instale o OpenSSH (ex.: sudo apt install openssh-client).', 'error', 8000);
}

/** Abre um terminal SSH. target: { alias } | { user, host, port }. */
export async function connect(target, { sshAvailable } = {}) {
  if (sshAvailable === undefined) sshAvailable = (await loadHosts()).sshAvailable;
  if (!sshAvailable) { sshMissingToast(); return null; }
  const name = target.alias || target.host;
  const m = await terminal();
  return m.createTerminal({ ssh: target, title: `SSH: ${name}` });
}

async function hasWslProfile() {
  if (!navigator.platform.toLowerCase().includes('win')) return false;
  try {
    const m = await terminal();
    const { profiles } = await m.getTerminalProfiles();
    return profiles.some((p) => p.id === 'wsl');
  } catch {
    return false;
  }
}

const remoteMod = () => import('./remote.js');

/** Pasta remota aberta nesta janela → { authority, label } (ou null). */
function currentRemote() {
  const root = window.AgzosState?.workspaceRoot;
  if (typeof root !== 'string' || !root.startsWith('ssh://')) return null;
  const authority = root.slice(6).split('/')[0];
  return authority ? { authority, label: workspaceHost() || authority } : null;
}

/**
 * Seletor "Selecione uma opção para abrir uma conexão remota".
 * mode 'folder' (padrão, botão `><`): host → conecta → navegador de pastas.
 * mode 'terminal' (perfil "SSH…"): host → terminal SSH.
 */
export async function openRemotePicker({ mode = 'folder' } = {}) {
  const terminalMode = mode === 'terminal';
  const [{ hosts, sshAvailable }, hasWsl] = await Promise.all([loadHosts(), hasWslProfile()]);
  const remote = terminalMode ? null : currentRemote();
  const actions = {
    connect: () => promptConnect({ sshAvailable, mode }),
    add: () => promptAddHost({ sshAvailable, mode }),
    config: () => openSshConfig(),
    wsl: () => terminal().then((m) => m.createTerminal({ profileId: 'wsl' })),
    'remote:open-folder': () => remoteMod().then((m) => m.browseCurrentServer()),
    'remote:new-terminal': () => terminal().then((m) => m.createTerminal()),
    'remote:disconnect': () => remoteMod().then((m) => m.disconnectCurrent()),
  };
  const openTerminal = (alias) => () => connect({ alias }, { sshAvailable });
  const items = remotePickerItems({ hosts, hasWsl, remote, mode }).map((it) => {
    if (!it.host) return { ...it, run: actions[it.id] };
    const alias = it.host.host;
    if (terminalMode) return { ...it, run: openTerminal(alias) };
    return {
      ...it,
      run: () => remoteMod().then((m) => m.connectAndBrowse(alias)),
      buttons: (it.buttons || []).map((b) => ({ ...b, run: openTerminal(alias) })),
    };
  });
  showPicker({ title: terminalMode ? 'Abrir terminal SSH em…' : PICKER_TITLE, items });
}

async function validateTarget(text) {
  const t = await api()?.parseTarget(String(text || ''));
  if (!t) throw new Error(`Formato inválido. Use ${TARGET_HINT} (sem espaços nem caracteres especiais).`);
  return t;
}

export async function promptConnect({ sshAvailable, mode = 'folder' } = {}) {
  const terminalMode = mode === 'terminal';
  let typed = '';
  const target = await openGitDialog({
    id: 'ssh-connect-dialog',
    title: 'Conectar a um host SSH',
    icon: 'chevrons-left-right',
    description: terminalMode
      ? 'Abre um terminal com o cliente ssh do sistema.'
      : 'Conecta por SSH/SFTP e abre o navegador de pastas do servidor.',
    submitLabel: 'Conectar',
    fields: [{ name: 'target', type: 'text', label: 'Destino', placeholder: 'usuario@host:22', required: true, autofocus: true, hint: TARGET_HINT }],
    onSubmit: ({ target: text }) => { typed = String(text || '').trim(); return validateTarget(text); },
  });
  if (!target) return null;
  if (!terminalMode) return remoteMod().then((m) => m.connectAndBrowse(typed));
  return connect(target, { sshAvailable });
}

export async function promptAddHost({ sshAvailable, mode = 'folder' } = {}) {
  const res = await openGitDialog({
    id: 'ssh-add-host-dialog',
    title: 'Adicionar novo host SSH',
    icon: 'chevrons-left-right',
    description: 'Acrescenta um bloco Host ao fim do ~/.ssh/config (o resto do arquivo não é alterado) e conecta.',
    submitLabel: 'Adicionar e conectar',
    fields: [
      { name: 'target', type: 'text', label: 'Destino', placeholder: 'usuario@host:22', required: true, autofocus: true, hint: TARGET_HINT },
      { name: 'alias', type: 'text', label: 'Apelido', placeholder: 'meu-servidor', required: true, hint: 'Letras, números, ".", "_" ou "-".' },
    ],
    onFieldChange: async (name, values, ctl) => {
      if (name !== 'target') return;
      const aliasInput = ctl.field('alias');
      if (!aliasInput || aliasInput.dataset.touched) return;
      const t = await api()?.parseTarget(values.target || '').catch(() => null);
      aliasInput.value = t ? suggestAlias(t) : '';
    },
    onOpen: (ctl) => {
      const aliasInput = ctl.field('alias');
      aliasInput?.addEventListener('input', () => { aliasInput.dataset.touched = '1'; });
    },
    onSubmit: async ({ target: text, alias }) => {
      await validateTarget(text);
      const r = await api()?.addHost({ target: text, alias: String(alias || '').trim() });
      if (!r?.ok) throw new Error(r?.error || 'Não foi possível gravar o ~/.ssh/config.');
      return r;
    },
  });
  if (!res) return null;
  toast(`Host ${res.alias} adicionado ao ~/.ssh/config.`, 'success', 2500);
  if (mode !== 'terminal') return remoteMod().then((m) => m.connectAndBrowse(res.alias));
  return connect({ alias: res.alias }, { sshAvailable });
}

export async function openSshConfig() {
  try {
    const p = await api()?.configPath();
    if (!p) throw new Error('caminho indisponível');
    const m = await import('./editor.js');
    await m.openFile(p);
  } catch (err) {
    toast(`Não foi possível abrir o ~/.ssh/config: ${err.message}`, 'error');
  }
}

let lastTerminal = null;
function workspaceHost() {
  const root = window.AgzosState?.workspaceRoot;
  if (typeof root !== 'string' || !root.startsWith('ssh://')) return null;
  const rest = root.slice(6);
  const authority = rest.split('/')[0];
  const m = /^[^@]+@(\[[^\]]+\]|[^:]+)(?::\d+)?$/.exec(authority);
  return m ? m[1].replace(/^\[|\]$/g, '') : authority;
}

function renderStatus(btn, detail) {
  if (detail !== undefined) lastTerminal = detail;
  const st = remoteStatus(lastTerminal, workspaceHost());
  btn.classList.toggle('connected', st.connected);
  btn.title = st.title;
  btn.setAttribute('aria-label', st.connected ? st.title : 'Abrir uma conexão remota');
  const label = btn.querySelector('.status-remote-label');
  if (label) label.textContent = st.label;
}

export function setupSsh() {
  const btn = document.getElementById('status-remote-host');
  if (btn) {
    if (!btn.querySelector('svg')) btn.prepend(lucideIcon('chevrons-left-right', { size: 13, strokeWidth: 2 }));
    btn.addEventListener('click', () => openRemotePicker());
    renderStatus(btn, null);
    window.addEventListener('agzos:terminal-active', (e) => renderStatus(btn, e.detail));
    window.addEventListener('agzos:workspace-changed', () => renderStatus(btn));
  }
  registerCommands([
    { id: 'ssh.connect', label: 'SSH: Conectar ao Host…', run: () => openRemotePicker() },
    { id: 'ssh.openTerminal', label: 'SSH: Abrir Terminal SSH…', run: () => openRemotePicker({ mode: 'terminal' }) },
    { id: 'ssh.addHost', label: 'SSH: Adicionar Novo Host…', run: () => promptAddHost() },
    { id: 'ssh.openConfig', label: 'SSH: Abrir Configuração SSH', run: () => openSshConfig() },
  ]);
}

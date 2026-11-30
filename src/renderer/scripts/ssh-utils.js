/**
 * Atalho SSH — funções puras (sem DOM/IPC), testadas em test/unit/ssh-picker.test.js.
 */

/** "user@HostName:Port" para a descrição de um host do config ('' se nada além do alias). */
export function hostDescription(h) {
  if (!h) return '';
  if (!h.hostName && !h.user && !h.port) return '';
  const host = h.hostName || h.host;
  return `${h.user ? `${h.user}@` : ''}${host}${h.port ? `:${h.port}` : ''}`;
}

/**
 * Itens do seletor "Selecione uma opção para abrir uma conexão remota".
 * Cada item: { id, label, description?, icon, buttons?, host? } — o chamador põe o `run`.
 *
 * mode 'folder' (botão `><`, padrão): escolher um host conecta e abre o navegador de
 *   pastas; o terminal SSH é o botão secundário do host (Ctrl+Enter). Com a janela
 *   numa pasta remota (`remote` = { authority, label }), as ações do servidor vêm primeiro.
 * mode 'terminal' (perfil "SSH…" do terminal): escolher um host abre o terminal SSH.
 */
export function remotePickerItems({ hosts = [], hasWsl = false, remote = null, mode = 'folder' } = {}) {
  const terminalMode = mode === 'terminal';
  const items = [];
  if (remote && !terminalMode) {
    const name = remote.label || remote.authority;
    items.push(
      { id: 'remote:open-folder', label: 'Abrir outra pasta neste servidor', description: name, icon: 'folder-open' },
      { id: 'remote:new-terminal', label: 'Novo terminal no servidor', description: name, icon: 'square-terminal' },
      { id: 'remote:disconnect', label: 'Desconectar', description: `Fecha a pasta de ${name} e volta para a janela local`, icon: 'unplug' },
    );
  }
  for (const h of hosts) {
    const item = {
      id: `host:${h.host}`,
      label: h.host,
      description: hostDescription(h),
      icon: 'server',
      host: h,
    };
    if (!terminalMode) item.buttons = [{ id: 'terminal', icon: 'square-terminal', title: 'Abrir terminal SSH (Ctrl+Enter)' }];
    items.push(item);
  }
  items.push(
    { id: 'connect', label: 'Conectar a um host…', description: terminalMode ? 'usuario@host[:porta] — abre um terminal' : 'usuario@host[:porta]', icon: 'plug' },
    { id: 'add', label: 'Adicionar novo host SSH…', description: 'Grava no ~/.ssh/config e conecta', icon: 'plus' },
    { id: 'config', label: 'Abrir arquivo de configuração SSH', description: '~/.ssh/config', icon: 'file-cog' },
  );
  if (hasWsl) items.push({ id: 'wsl', label: 'Abrir terminal WSL', description: 'Windows Subsystem for Linux', icon: 'server' });
  return items;
}

/** Apelido sugerido a partir do alvo (primeiro rótulo do hostname; IP fica inteiro). */
export function suggestAlias(target) {
  const host = String(target?.host || '');
  if (!host) return '';
  if (host.includes(':')) return 'ipv6-host';
  if (/^[0-9.]+$/.test(host)) return host;
  return host.split('.')[0] || host;
}

/**
 * Estado do botão remoto da status bar: pasta remota aberta (workspaceHost) tem
 * prioridade; senão, a sessão de terminal SSH ativa.
 */
export function remoteStatus(session, workspaceHost = null) {
  if (workspaceHost) return { connected: true, label: `SSH: ${workspaceHost}`, title: `Pasta remota em ${workspaceHost} via SSH` };
  const ssh = session?.ssh;
  if (!ssh || session.exited) return { connected: false, label: '', title: 'Abrir uma conexão remota' };
  const name = ssh.alias || ssh.host;
  return { connected: true, label: `SSH: ${name}`, title: `Conectado a ${name} via SSH (terminal ativo)` };
}

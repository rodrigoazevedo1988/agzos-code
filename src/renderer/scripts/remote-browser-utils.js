/**
 * Navegador de pastas remotas (1.2.1) — funções puras, testadas em
 * test/unit/remote-browser-utils.test.js. Sem DOM nem IPC.
 */

import { isRemotePath, remoteAuthority, remotePathPart } from './remote-paths.js';

/** Normaliza um caminho POSIX absoluto ("." e ".." resolvidos, sem "/" no fim). */
function normalize(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `/${out.join('/')}`;
}

/**
 * Texto do campo de caminho → { dir, filter }: o que vem até a última "/" é a
 * pasta digitada; o resto filtra a lista (como o "Abrir pasta" do VS Code).
 */
export function splitBrowseInput(value) {
  const v = String(value ?? '');
  const i = v.lastIndexOf('/');
  if (i === -1) return { dir: '', filter: v };
  const dir = i === 0 ? '/' : v.slice(0, i);
  return { dir, filter: v.slice(i + 1) };
}

/**
 * Caminho digitado → caminho absoluto no host. Aceita absoluto, "~", "~/…" e
 * relativo à pasta atual. "~usuario" não é suportado (null). Sem home conhecida,
 * "~…" volta como está e o main resolve.
 */
export function resolveBrowsePath(input, { cwd = '/', home = null } = {}) {
  const v = String(input ?? '').trim();
  if (!v) return null;
  if (v === '~' || v.startsWith('~/')) {
    if (!home) return v.replace(/\/+$/, '') || '~';
    return normalize(`${home}/${v.slice(1)}`);
  }
  if (v.startsWith('~')) return null;
  if (v.startsWith('/')) return normalize(v);
  return normalize(`${cwd || '/'}/${v}`);
}

/** Filtra as pastas pelo texto: começa-com primeiro, depois contém (sem caixa). */
export function filterDirs(dirs, filter) {
  const list = Array.isArray(dirs) ? dirs : [];
  const q = String(filter || '').toLowerCase();
  if (!q) return list.slice();
  const starts = [];
  const contains = [];
  for (const d of list) {
    const n = String(d.name).toLowerCase();
    if (n.startsWith(q)) starts.push(d);
    else if (n.includes(q)) contains.push(d);
  }
  return [...starts, ...contains];
}

/** Pastas recentes (recentFolders) que são deste host, na mesma ordem. */
export function recentsForHost(recents, authority) {
  if (!Array.isArray(recents) || !authority) return [];
  return recents
    .filter((u) => isRemotePath(u) && remoteAuthority(u) === authority)
    .map((uri) => {
      const p = remotePathPart(uri) || '/';
      return { uri, path: p, name: p === '/' ? '/' : p.split('/').filter(Boolean).pop() };
    });
}

const LOST = /NOT_CONNECTED|not connected|no response|connection (lost|reset|closed)|ECONNRESET|socket|Sem conexão/i;

/**
 * Resposta de erro do remote:browse → { kind, message } com texto claro.
 * kind: 'sftp' | 'permission' | 'missing' | 'lost' | 'other'.
 */
export function browseError(res, { host = 'host', path = '' } = {}) {
  const code = res?.code;
  const text = String(res?.error || '');
  if (code === 'SFTP_FAILED' || /subsystem/i.test(text)) {
    return {
      kind: 'sftp',
      message: `O servidor ${host} não oferece SFTP (subsystem request failed). `
        + 'Ative o "Subsystem sftp" no sshd_config do servidor para abrir pastas; o terminal SSH continua disponível.',
    };
  }
  if (code === 'PERMISSION_DENIED' || code === 3 || /permission denied/i.test(text)) {
    return { kind: 'permission', message: `Permissão negada em ${path || 'esta pasta'}.` };
  }
  if (code === 'NO_SUCH_FILE' || code === 2 || /no such file/i.test(text)) {
    return { kind: 'missing', message: `Pasta não encontrada: ${path || '?'}.` };
  }
  if (LOST.test(String(code || '')) || LOST.test(text)) {
    return { kind: 'lost', message: `Conexão com ${host} perdida.` };
  }
  return { kind: 'other', message: text || 'Não foi possível listar a pasta remota.' };
}

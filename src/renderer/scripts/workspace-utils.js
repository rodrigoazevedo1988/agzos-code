/**
 * Workspaces com várias pastas — funções puras (sem DOM/window), testáveis em Node.
 *
 * folders: [{ path, name? }] na ordem do workspace (a primeira é a "pasta principal",
 * a que State.workspaceRoot aponta para os módulos que ainda trabalham com uma raiz).
 */

const WORKSPACE_FILE_RE = /\.(agzos|code)-workspace$/i;

export function isWorkspaceFilePath(p) {
  return typeof p === 'string' && !p.startsWith('ssh://') && WORKSPACE_FILE_RE.test(p);
}

export function workspaceNameFromFile(p) {
  const base = String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
  return base.replace(WORKSPACE_FILE_RE, '') || 'Workspace';
}

function baseName(p) {
  const s = String(p || '').replace(/[\\/]+$/, '');
  return s.split(/[\\/]/).filter(Boolean).pop() || s;
}

/** Nome exibido da pasta: o `name` do arquivo de workspace ou o nome da pasta. */
export function folderLabel(folder) {
  if (!folder) return '';
  return folder.name || baseName(folder.path);
}

function norm(p, caseInsensitive) {
  const s = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  return caseInsensitive ? s.toLowerCase() : s;
}

/** Pasta do workspace que contém `p` (a mais específica), ou null. */
export function rootOf(folders, p, { caseInsensitive = false } = {}) {
  if (!p || !Array.isArray(folders)) return null;
  const target = norm(p, caseInsensitive);
  let best = null;
  for (const f of folders) {
    const r = norm(f.path, caseInsensitive);
    if (!r) continue;
    if ((target === r || target.startsWith(`${r}/`)) && (!best || r.length > norm(best.path, caseInsensitive).length)) best = f;
  }
  return best;
}

/**
 * Pasta "ativa": a do arquivo aberto no editor; sem arquivo (ou fora do workspace),
 * a primeira pasta.
 */
export function activeFolder(folders, activePath, opts) {
  if (!Array.isArray(folders) || !folders.length) return null;
  return rootOf(folders, activePath, opts) || folders[0];
}

/** Caminho relativo à pasta, com o nome da pasta na frente quando há várias. */
export function workspaceRelative(folders, p, opts) {
  const f = rootOf(folders, p, opts);
  if (!f) return p;
  const rel = String(p).slice(String(f.path).replace(/[\\/]+$/, '').length).replace(/^[\\/]+/, '');
  if (!Array.isArray(folders) || folders.length < 2) return rel || p;
  return rel ? `${folderLabel(f)}/${rel.replace(/\\/g, '/')}` : folderLabel(f);
}

/**
 * Junta as listas do Quick Open de cada pasta: relativePath ganha o nome da pasta
 * na frente (como no VS Code) quando há mais de uma. Respeita o limite total.
 */
export function mergeFolderFiles(perFolder, max = Infinity) {
  const multi = perFolder.length > 1;
  const out = [];
  for (const { folder, files } of perFolder) {
    for (const f of Array.isArray(files) ? files : []) {
      if (out.length >= max) return out;
      out.push(multi ? { ...f, relativePath: `${folderLabel(folder)}/${String(f.relativePath || f.name || '').replace(/\\/g, '/')}` } : f);
    }
  }
  return out;
}

/** Chave de cache das raízes (muda quando pastas entram, saem ou mudam de ordem). */
export function foldersKey(folders) {
  return (Array.isArray(folders) ? folders : []).map((f) => f.path).join('\n');
}

/** Rótulo do workspace para título/topbar: "<nome> (Workspace)" ou "Sem título (Workspace)". */
export function workspaceLabel({ name, isWorkspace, file } = {}) {
  if (!isWorkspace) return null;
  if (name) return `${name} (Workspace)`;
  if (file) return `${workspaceNameFromFile(file)} (Workspace)`;
  return 'Sem título (Workspace)';
}

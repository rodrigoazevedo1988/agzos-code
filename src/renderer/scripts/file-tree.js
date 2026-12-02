/**
 * File Tree (sidebar esquerda).
 *
 * Renderiza uma árvore de arquivos e diretórios em lista vertical indentada.
 * Suporta:
 *  - Click → seleciona e abre arquivo
 *  - Double click → abre arquivo / expande pasta
 *  - Twisty → expande/colapsa diretório
 *  - Right-click → context menu (renomear, excluir, novo arquivo, nova pasta…)
 *  - Temas de ícones integrados (Lucide colorido, minimalista, badges e emojis)
 */

import { toast } from './toast.js';
import { updateWindowTitle } from './window-title.js';
import { openFile } from './editor.js';
import { renderFileIcon, renderFolderIcon } from './icon-theme.js';
import { invalidateQuickOpenCache } from './command-palette.js';
import { gitStatusFor } from './git-decorations.js';
import { isRemotePath, parentPath, joinRemote, remoteAuthority, remotePathPart, hostLabel } from './remote-paths.js';
import { isWorkspaceFilePath, folderLabel } from './workspace-utils.js';

const State = window.AgzosState;

const treeHost = () => document.getElementById('file-tree');
const emptyHost = () => document.getElementById('empty-explorer');
const contextMenu = () => document.getElementById('context-menu');

let treeRoot = null; // { name, path, isDirectory, children?, expanded? }
const contextProviders = []; // registerContextMenuItems: (node) => [{ label, run }]
let contextExtraRuns = []; // ações extras do menu aberto agora
const fileBadges = new Map(); // caminho absoluto → texto (setFileBadge)

/* --------------------------------------------------------------------------
   Render
   -------------------------------------------------------------------------- */
export function render() {
  const host = treeHost();
  if (!host) return;
  host.replaceChildren();

  if (!State.workspaceRoot) {
    host.hidden = true;
    const empty = emptyHost();
    if (empty) empty.hidden = false;
    return;
  }
  host.hidden = false;
  const empty = emptyHost();
  if (empty) empty.hidden = true;

  if (!treeRoot) {
    treeRoot = makeTreeRoot();
    const root = treeRoot;
    loadChildren(root).then(() => {
      if (treeRoot === root) render();
    }).catch((e) => console.error('Erro ao ler pasta raiz:', e));
  }

  // Workspace com várias pastas: cada pasta é uma raiz recolhível (nó virtual por cima).
  if (treeRoot.virtual) {
    host.classList.add('multi-root');
    for (const child of treeRoot.children) host.appendChild(buildNode(child, 0));
  } else {
    host.classList.remove('multi-root');
    host.appendChild(buildNode(treeRoot, 0));
  }
}

/** Raiz da árvore: a pasta aberta ou, num workspace, um nó virtual com uma raiz por pasta. */
function makeTreeRoot() {
  const folders = Array.isArray(State.workspaceFolders) ? State.workspaceFolders : [];
  if (State.isWorkspace && folders.length) {
    return {
      virtual: true,
      name: '',
      path: '',
      isDirectory: true,
      expanded: true,
      children: folders.map((f) => ({
        name: folderLabel(f),
        path: f.path,
        isDirectory: true,
        isRoot: true,
        children: null,
        expanded: State.expandedDirs.has(f.path),
      })),
    };
  }
  return {
    name: basename(State.workspaceRoot),
    path: State.workspaceRoot,
    isDirectory: true,
    children: null,
    expanded: true,
  };
}

function buildNode(node, depth) {
  const container = document.createElement('div');
  container.className = 'tree-item';
  container.dataset.path = node.path;
  container.dataset.isDir = String(node.isDirectory);
  if (node.isRoot) container.classList.add('tree-root');

  const row = document.createElement('div');
  row.className = 'tree-node tree-row';
  row.dataset.path = node.path;
  row.dataset.isDir = String(node.isDirectory);
  row.style.paddingLeft = `${6 + depth * 14}px`;
  row.title = node.path;
  if (node.isRoot) row.dataset.root = 'true';
  const gitKind = gitStatusFor(node.path);
  if (gitKind) row.dataset.git = gitKind;
  if (!node.isDirectory) {
    // Arrastar um arquivo para o Agzos IA anexa (o main confere o caminho no guard).
    row.draggable = true;
    row.addEventListener('dragstart', (event) => {
      event.dataTransfer.setData('application/x-agzos-path', node.path);
      event.dataTransfer.setData('text/plain', node.path);
      event.dataTransfer.effectAllowed = 'copy';
    });
  }

  if (State.activePath === node.path && !node.isDirectory) {
    row.classList.add('selected', 'active-file');
  }

  // Twisty (indicador de expansão para pastas, espaçador alinhado para arquivos)
  const twisty = document.createElement('span');
  twisty.className = 'twisty';
  if (node.isDirectory) {
    twisty.textContent = node.expanded ? '▾' : '▸';
    twisty.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleDir(node);
    });
  } else {
    twisty.textContent = '';
  }
  row.appendChild(twisty);

  // Ícone estilizado conforme tema selecionado
  const currentTheme = State.settings?.iconTheme || 'lucide-color';
  let icon;
  try {
    icon = node.isDirectory
      ? renderFolderIcon(node.expanded, node.name, currentTheme)
      : renderFileIcon(node.name, currentTheme);
  } catch (err) {
    // Um ícone com problema não pode impedir a pasta de abrir.
    console.error('[explorer] ícone', node.name, err);
    icon = document.createElement('span');
    icon.className = 'tree-icon';
  }
  row.appendChild(icon);

  // Nome do arquivo ou pasta
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = node.name;
  row.appendChild(name);

  const badgeText = fileBadges.get(node.path);
  if (badgeText) row.appendChild(buildBadge(badgeText));

  // Click na linha
  row.addEventListener('click', (e) => {
    e.stopPropagation();
    if (node.isDirectory) {
      toggleDir(node);
    } else {
      selectAndOpen(node);
    }
  });

  row.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    if (node.isDirectory) {
      toggleDir(node);
    } else {
      openFile(node.path);
    }
  });

  row.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    showContextMenu(e.clientX, e.clientY, node);
  });

  container.appendChild(row);

  // Filhos renderizados verticalmente abaixo do item pai
  if (node.isDirectory && node.expanded && node.children) {
    const childrenContainer = document.createElement('div');
    childrenContainer.className = 'tree-children';
    for (const child of node.children) {
      childrenContainer.appendChild(buildNode(child, depth + 1));
    }
    container.appendChild(childrenContainer);
  }

  return container;
}

function selectAndOpen(node) {
  document.querySelectorAll('.tree-node.selected, .tree-row.selected').forEach((n) => n.classList.remove('selected'));
  const el = treeHost()?.querySelector(`.tree-node[data-path="${cssEscape(node.path)}"], .tree-row[data-path="${cssEscape(node.path)}"]`);
  if (el) el.classList.add('selected');
  openFile(node.path);
}

export function highlightActiveFile(filePath) {
  document.querySelectorAll('.tree-node.selected, .tree-row.selected').forEach((n) => n.classList.remove('selected', 'active-file'));
  if (!filePath) return;
  const el = treeHost()?.querySelector(`.tree-node[data-path="${cssEscape(filePath)}"], .tree-row[data-path="${cssEscape(filePath)}"]`);
  if (el) el.classList.add('selected', 'active-file');
}

async function loadChildren(node) {
  if (node.virtual) {
    // Raízes do workspace: lê só as expandidas; uma pasta com erro não derruba as outras.
    await Promise.all(node.children.filter((child) => child.expanded).map(async (child) => {
      try { await loadChildren(child); } catch (err) {
        child.expanded = false;
        console.error('Erro ao ler pasta do workspace:', child.path, err);
      }
    }));
    return;
  }
  const items = await window.agzos.fs.readDir(node.path);
  node.children = items
    .map((it) => ({
      name: it.name,
      path: it.path,
      isDirectory: it.isDirectory,
      children: null,
      expanded: it.isDirectory && State.expandedDirs.has(it.path),
    }))
    .sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  await Promise.all(node.children.filter((child) => child.expanded).map(async (child) => {
    try {
      await loadChildren(child);
    } catch (err) {
      child.expanded = false;
      State.expandedDirs.delete(child.path);
      console.error('Erro ao ler diretório:', err);
    }
  }));
}

async function toggleDir(node) {
  if (!node.isDirectory || node.loading) return;
  if (node.expanded) {
    node.expanded = false;
    State.expandedDirs.delete(node.path);
    render();
    return;
  }
  const root = treeRoot;
  // Sempre relê o disco ao abrir: arquivos podem ter chegado depois da última leitura.
  {
    node.loading = true;
    try {
      await withTimeout(loadChildren(node), LOAD_TIMEOUT_MS, 'a pasta demorou para responder');
    } catch (err) {
      node.children = null;
      console.error('[explorer] erro ao ler pasta', node.path, err);
      toast(`Não foi possível abrir a pasta ${node.name}: ${err.message}`, 'error', 6000);
      return;
    } finally {
      node.loading = false;
    }
  }
  if (treeRoot !== root) return;
  node.expanded = true;
  State.expandedDirs.add(node.path);
  try {
    render();
  } catch (err) {
    // Antes o erro de desenho sumia em silêncio e o clique parecia não fazer nada.
    node.expanded = false;
    State.expandedDirs.delete(node.path);
    console.error('[explorer] erro ao exibir pasta', node.path, err);
    toast(`Erro ao exibir a pasta ${node.name}: ${err.message}`, 'error', 6000);
    try { render(); } catch { /* mantém a árvore anterior */ }
  }
}

const LOAD_TIMEOUT_MS = 15000;

function normDir(p) {
  return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function findLoadedNode(node, target) {
  if (!node || !node.isDirectory) return null;
  if (normDir(node.path) === target) return node.children ? node : null;
  for (const child of node.children || []) {
    if (!child.isDirectory) continue;
    const t = normDir(child.path);
    if (target === t || target.startsWith(`${t}/`)) return findLoadedNode(child, target);
  }
  return null;
}

/** Mudanças no disco (observador do main): recarrega só as pastas já lidas. */
export async function reloadChangedDirs(dirs) {
  if (!treeRoot || !Array.isArray(dirs)) return;
  const root = treeRoot;
  const nodes = new Set();
  for (const d of dirs) {
    const n = findLoadedNode(root, normDir(d));
    if (n) nodes.add(n);
  }
  if (!nodes.size) return;
  for (const n of nodes) {
    try { await loadChildren(n); } catch (err) { console.warn('[explorer] recarregar', n.path, err); }
  }
  if (treeRoot !== root) return;
  invalidateQuickOpenCache();
  try { render(); } catch (err) { console.error('[explorer] render', err); }
}

if (typeof window !== 'undefined' && window.agzos?.fs?.onChanged) {
  window.agzos.fs.onChanged((dirs) => { reloadChangedDirs(dirs); });
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/* --------------------------------------------------------------------------
   Context menu
   -------------------------------------------------------------------------- */
function showContextMenu(x, y, node) {
  const m = contextMenu();
  if (!m) return;
  m.hidden = false;
  m.style.left = `${x}px`;
  m.style.top = `${y}px`;
  m.dataset.targetPath = node.path;
  m.dataset.targetIsDir = String(node.isDirectory);

  // Itens extras dos módulos (registerContextMenuItems)
  m.querySelectorAll('li[data-extra]').forEach((li) => li.remove());
  contextExtraRuns = [];
  const ul = m.querySelector('ul') || m;
  const info = { path: node.path, name: node.name, isDirectory: node.isDirectory };
  for (const provider of contextProviders) {
    let items = [];
    try { items = provider(info) || []; } catch (err) { console.error('[file-tree] item de menu falhou:', err); }
    for (const item of items) {
      if (!item || typeof item.label !== 'string' || typeof item.run !== 'function') continue;
      const li = document.createElement('li');
      li.dataset.extra = String(contextExtraRuns.length);
      li.textContent = item.label;
      contextExtraRuns.push(item.run);
      ul.appendChild(li);
    }
  }
}

/**
 * Módulos acrescentam itens ao menu de contexto do Explorer.
 * fn(node: { path, name, isDirectory }) → [{ label, run }]
 */
export function registerContextMenuItems(fn) {
  if (typeof fn === 'function') contextProviders.push(fn);
}

function buildBadge(text) {
  const badge = document.createElement('span');
  badge.className = 'tree-badge';
  badge.textContent = text;
  return badge;
}

/** Contador discreto ao lado de um arquivo no Explorer; null/'' remove. */
export function setFileBadge(absPath, text) {
  if (typeof absPath !== 'string' || !absPath) return;
  const value = text == null ? '' : String(text);
  if (value) fileBadges.set(absPath, value);
  else fileBadges.delete(absPath);
  const row = treeHost()?.querySelector(`.tree-row[data-path="${cssEscape(absPath)}"]`);
  if (!row) return;
  row.querySelector('.tree-badge')?.remove();
  if (value) row.appendChild(buildBadge(value));
}

document.addEventListener('click', () => {
  const m = contextMenu();
  if (m) m.hidden = true;
});

const ctx = contextMenu();
if (ctx) {
  ctx.addEventListener('click', async (e) => {
    const extra = e.target.closest?.('li[data-extra]');
    if (extra) {
      const run = contextExtraRuns[Number(extra.dataset.extra)];
      ctx.hidden = true;
      try { await run?.(); } catch (err) { toast(`Erro: ${err.message}`, 'error'); }
      return;
    }
    const action = e.target.dataset.action;
    if (!action) return;
    const m = contextMenu();
    const target = m.dataset.targetPath;
    const isDir = m.dataset.targetIsDir === 'true';
    m.hidden = true;

    try {
      if (action === 'rename') {
        const newName = prompt('Novo nome:', basename(target));
        if (!newName || newName === basename(target)) return;
        const newPath = joinPath(dirname(target), newName);
        await window.agzos.fs.rename(target, newPath);
        // Atualiza paths em State.files
        for (const [p, f] of State.files) {
          if (p === target) State.files.set(newPath, f);
          else if (p.startsWith(target + sep())) {
            const replaced = newPath + p.slice(target.length);
            const v = State.files.get(p);
            State.files.delete(p);
            State.files.set(replaced, { ...v, path: replaced });
          }
        }
        invalidateTree(); toast('Renomeado', 'success'); render();
      } else if (action === 'delete') {
        if (!confirm(`Excluir "${basename(target)}"?`)) return;
        await window.agzos.fs.delete(target);
        invalidateTree(); toast('Excluído', 'success'); render();
      } else if (action === 'new-file') {
        const name = prompt('Nome do arquivo:');
        if (!name) return;
        const parentDir = isDir ? target : dirname(target);
        const newPath = joinPath(parentDir, name);
        await window.agzos.fs.writeFile(newPath, '');
        invalidateTree(); render();
        openFile(newPath);
      } else if (action === 'new-folder') {
        const name = prompt('Nome da pasta:');
        if (!name) return;
        const parentDir = isDir ? target : dirname(target);
        const newPath = joinPath(parentDir, name);
        await window.agzos.fs.mkdir(newPath);
        invalidateTree(); render();
      } else if (action === 'reveal') {
        await window.agzos.fs.reveal(target);
      }
    } catch (err) {
      toast(`Erro: ${err.message}`, 'error');
    }
  });
}

function invalidateTree() {
  treeRoot = null;
  // create/rename/delete mudam a lista de arquivos do Quick Open
  invalidateQuickOpenCache();
}

/* --------------------------------------------------------------------------
   Public API
   -------------------------------------------------------------------------- */
export async function openWorkspace(folderPath) {
  // Arquivo .agzos-workspace/.code-workspace (recentes, paleta): abre como workspace.
  if (isWorkspaceFilePath(folderPath)) {
    const ws = await import('./workspaces.js');
    return ws.openWorkspaceFromFile(folderPath);
  }
  // Workspace sem título com várias pastas: pergunta antes de trocar.
  if (State.workspaceDirty) {
    const ws = await import('./workspaces.js');
    if (!(await ws.confirmLeaveWorkspace())) return;
  }
  // Pasta remota (recentes/nova janela): conecta nesta janela antes de liberar.
  if (isRemotePath(folderPath)) {
    const remote = await import('./remote.js');
    if (!(await remote.ensureConnectedFor(folderPath))) return;
    if (remotePathPart(folderPath) !== '/') folderPath = folderPath.replace(/\/+$/, '');
  }
  const allowed = await window.agzos.workspace.open(folderPath);
  if (!allowed) {
    toast('Abra a pasta pelo diálogo.', 'error');
    return;
  }
  State.workspaceRoot = folderPath;
  // Pasta única: sai do modo workspace (várias pastas).
  State.workspaceFolders = [{ path: folderPath }];
  State.workspaceFile = null;
  State.isWorkspace = false;
  State.workspaceDirty = false;
  State.workspaceLabel = null;
  updateWindowTitle();
  window.dispatchEvent(new CustomEvent('agzos:workspace-changed'));
  State.expandedDirs.add(folderPath);
  treeRoot = {
    name: basename(folderPath),
    path: folderPath,
    isDirectory: true,
    children: null,
    expanded: true,
  };
  const root = treeRoot;
  try {
    await loadChildren(root);
  } catch (err) {
    console.error('Erro ao ler diretório raiz do workspace:', err);
  }
  if (treeRoot !== root) return;
  const topbar = document.getElementById('topbar-workspace');
  if (topbar) {
    topbar.textContent = isRemotePath(folderPath)
      ? `— ${basename(folderPath)} [SSH: ${hostLabel(remoteAuthority(folderPath))}]`
      : `— ${basename(folderPath)}`;
  }
  render();
}

/**
 * Fecha a pasta desta janela (Arquivo › Fechar Pasta). Fecha as abas antes
 * (arquivos sujos pedem confirmação); se alguma ficar aberta, cancela.
 */
export async function closeWorkspace() {
  if (!State.workspaceRoot && !State.workspaceFile) return true;
  if (State.workspaceDirty) {
    const ws = await import('./workspaces.js');
    if (!(await ws.confirmLeaveWorkspace())) return false;
  }
  const { closeAllTabs } = await import('./editor.js');
  await closeAllTabs();
  if (State.files.size > 0) return false;
  State.workspaceRoot = null;
  State.workspaceFolders = [];
  State.workspaceFile = null;
  State.isWorkspace = false;
  State.workspaceDirty = false;
  State.workspaceLabel = null;
  treeRoot = null;
  invalidateQuickOpenCache();
  try { await window.agzos.workspace.close(); } catch {}
  updateWindowTitle();
  window.dispatchEvent(new CustomEvent('agzos:workspace-changed'));
  const topbar = document.getElementById('topbar-workspace');
  if (topbar) topbar.textContent = '— Sem pasta aberta';
  render();
  return true;
}

export function refreshTree(keepState = false) {
  if (!keepState) {
    treeRoot = null;
  }
  render();
}

/** Recolhe todas as pastas, mantendo a raiz aberta. */
export function collapseAllFolders() {
  State.expandedDirs.clear();
  const walk = (node) => {
    for (const child of node.children || []) {
      if (child.isDirectory) { child.expanded = false; walk(child); }
    }
  };
  if (treeRoot) walk(treeRoot);
  render();
}

export function getCurrentDir() {
  return State.workspaceRoot;
}

/* --------------------------------------------------------------------------
   Helpers
   -------------------------------------------------------------------------- */
function basename(p) {
  if (!p) return '';
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}
function dirname(p) {
  if (!p) return '';
  if (isRemotePath(p)) return parentPath(p);
  const parts = p.split(/[\\/]/).filter(Boolean);
  parts.pop();
  return parts.join(sep()) || sep();
}
function joinPath(a, b) {
  if (isRemotePath(a)) return joinRemote(a, b);
  return a.replace(/[\\/]+$/, '') + sep() + b.replace(/^[\\/]+/, '');
}
function sep() { if (isRemotePath(State.workspaceRoot)) return '/'; return navigator.userAgent.includes('Windows') || window.agzos?.app?.info?.()?.platform === 'win32' ? '\\' : '/'; }
function cssEscape(s) {
  return s.replace(/[\\"]/g, '\\$&');
}

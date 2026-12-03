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
import { flattenVisible, visibleWindow, compareEntries, VIRTUAL_MIN_ROWS } from './tree-virtual.js';

const State = window.AgzosState;

const treeHost = () => document.getElementById('file-tree');
const emptyHost = () => document.getElementById('empty-explorer');
const contextMenu = () => document.getElementById('context-menu');

let treeRoot = null; // { name, path, isDirectory, children?, expanded? }
const contextProviders = []; // registerContextMenuItems: (node) => [{ label, run }]
let contextExtraRuns = []; // ações extras do menu aberto agora
const fileBadges = new Map(); // caminho absoluto → texto (setFileBadge)

/* --------------------------------------------------------------------------
   Render (lista plana; virtualizada acima de VIRTUAL_MIN_ROWS linhas)
   -------------------------------------------------------------------------- */
let flatRows = []; // [{ node, depth }] visíveis, na ordem da tela
let rowByPath = new Map(); // caminho → nó (cliques delegados no #file-tree)
let selectedPath = null;
let rowHeight = 0; // medido na primeira linha desenhada (densidade/fonte mudam a altura)
let paintedRange = null; // { first, last } desenhados no modo virtual
let paintQueued = false;

export function render() {
  const host = treeHost();
  if (!host) return;

  if (!State.workspaceRoot) {
    host.replaceChildren();
    flatRows = [];
    rowByPath = new Map();
    host.hidden = true;
    const empty = emptyHost();
    if (empty) empty.hidden = false;
    return;
  }
  host.hidden = false;
  const empty = emptyHost();
  if (empty) empty.hidden = true;
  bindHost(host);

  if (!treeRoot) {
    treeRoot = makeTreeRoot();
    const root = treeRoot;
    loadChildren(root).then(() => {
      if (treeRoot === root) render();
    }).catch((e) => console.error('Erro ao ler pasta raiz:', e));
  }

  host.classList.toggle('multi-root', !!treeRoot.virtual);
  flatRows = flattenVisible(treeRoot);
  rowByPath = new Map(flatRows.map((r) => [r.node.path, r.node]));
  paintedRange = null;
  rowHeight = 0; // densidade/fonte da interface podem ter mudado: mede de novo
  paint(host);
}

/** Desenha as linhas (todas, ou só a janela visível em listas grandes). */
function paint(host = treeHost()) {
  if (!host) return;
  const total = flatRows.length;
  host.classList.toggle('tree-virtual', total > VIRTUAL_MIN_ROWS);
  if (total <= VIRTUAL_MIN_ROWS) {
    const frag = document.createDocumentFragment();
    for (const r of flatRows) frag.appendChild(buildRow(r.node, r.depth));
    host.replaceChildren(frag);
    host.style.paddingTop = '';
    host.style.paddingBottom = '';
    return;
  }
  if (!rowHeight) rowHeight = measureRowHeight(host);
  const sc = scroller(host);
  const listTop = sc ? host.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop : 0;
  const win = visibleWindow({
    count: total,
    rowHeight,
    scrollTop: sc ? sc.scrollTop - listTop : 0,
    viewHeight: sc?.clientHeight || window.innerHeight,
  });
  if (paintedRange && paintedRange.first === win.first && paintedRange.last === win.last) return;
  paintedRange = { first: win.first, last: win.last };
  const frag = document.createDocumentFragment();
  for (let i = win.first; i < win.last; i++) frag.appendChild(buildRow(flatRows[i].node, flatRows[i].depth));
  host.replaceChildren(frag);
  // Espaçadores como padding: a barra de rolagem continua com a altura da lista inteira.
  host.style.paddingTop = `${win.padTop}px`;
  host.style.paddingBottom = `${win.padBottom}px`;
}

function schedulePaint() {
  if (paintQueued || flatRows.length <= VIRTUAL_MIN_ROWS) return;
  paintQueued = true;
  requestAnimationFrame(() => { paintQueued = false; paint(); });
}

function scroller(host) {
  return host.closest('.sidebar-content') || host.parentElement;
}

function measureRowHeight(host) {
  const probe = buildRow({ name: 'x', path: '', isDirectory: false }, 0);
  probe.style.visibility = 'hidden';
  host.appendChild(probe);
  const row = probe.querySelector('.tree-row') || probe;
  const h = row.getBoundingClientRect().height;
  probe.remove();
  return h > 0 ? h : 0;
}

/** Eventos delegados: um ouvinte por tipo no #file-tree, em vez de 4 por linha. */
function bindHost(host) {
  if (host.__agzosTreeBound) return;
  host.__agzosTreeBound = true;
  const nodeOf = (e) => {
    const row = e.target.closest?.('.tree-row');
    return row && host.contains(row) ? rowByPath.get(row.dataset.path) || null : null;
  };
  host.addEventListener('click', (e) => {
    const node = nodeOf(e);
    if (!node) return;
    e.stopPropagation();
    if (node.isDirectory) toggleDir(node);
    else selectAndOpen(node);
  });
  host.addEventListener('dblclick', (e) => {
    const node = nodeOf(e);
    if (!node) return;
    e.stopPropagation();
    if (node.isDirectory) toggleDir(node);
    else openFile(node.path);
  });
  host.addEventListener('contextmenu', (e) => {
    const node = nodeOf(e);
    if (!node) return;
    e.preventDefault();
    e.stopPropagation();
    showContextMenu(e.clientX, e.clientY, node);
  });
  // Pasta remota: mouse parado no arquivo → pré-leitura (o clique abre sem esperar o host).
  let hoverPath = null;
  host.addEventListener('mouseover', (e) => {
    const node = nodeOf(e);
    const p = node && !node.isDirectory && isRemotePath(node.path) ? node.path : null;
    if (p === hoverPath) return;
    hoverPath = p;
    if (p) schedulePrefetch(p);
    else cancelPrefetch();
  });
  host.addEventListener('mouseleave', () => { hoverPath = null; cancelPrefetch(); });
  host.addEventListener('mousedown', () => { hoverPath = null; cancelPrefetch(); }); // clicou: a abertura já lê
  // Arrastar um arquivo para o Agzos IA anexa (o main confere o caminho no guard).
  host.addEventListener('dragstart', (e) => {
    const node = nodeOf(e);
    if (!node || node.isDirectory) return;
    e.dataTransfer.setData('application/x-agzos-path', node.path);
    e.dataTransfer.setData('text/plain', node.path);
    e.dataTransfer.effectAllowed = 'copy';
  });
  const sc = scroller(host);
  sc?.addEventListener('scroll', schedulePaint, { passive: true });
  if (sc && typeof ResizeObserver !== 'undefined') {
    // Painel mostrado de novo / redimensionado: refaz a janela (e a medida da linha).
    new ResizeObserver(() => { paintedRange = null; rowHeight = 0; schedulePaint(); }).observe(sc);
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

/** Uma linha. Raízes de workspace ficam num .tree-item.tree-root (estilo e testes contam com ele). */
function buildRow(node, depth) {
  const row = document.createElement('div');
  row.className = 'tree-node tree-row';
  row.dataset.path = node.path;
  row.dataset.isDir = String(node.isDirectory);
  row.style.paddingLeft = `${6 + depth * 14}px`;
  row.title = node.path;
  if (node.isRoot) row.dataset.root = 'true';
  const gitKind = gitStatusFor(node.path);
  if (gitKind) row.dataset.git = gitKind;
  if (!node.isDirectory) row.draggable = true;

  if (!node.isDirectory && (State.activePath === node.path || selectedPath === node.path)) {
    row.classList.add('selected');
    if (State.activePath === node.path) row.classList.add('active-file');
  }

  // Twisty (indicador de expansão para pastas, espaçador alinhado para arquivos)
  const twisty = document.createElement('span');
  twisty.className = 'twisty';
  twisty.textContent = node.isDirectory ? (node.expanded ? '▾' : '▸') : '';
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

  if (!node.isRoot) return row;
  const container = document.createElement('div');
  container.className = 'tree-item tree-root';
  container.dataset.path = node.path;
  container.dataset.isDir = 'true';
  container.appendChild(row);
  return container;
}

const PREFETCH_HOVER_MS = 120;
let prefetchTimer = null;
function schedulePrefetch(p) {
  cancelPrefetch();
  if (State.files.has(p)) return;
  prefetchTimer = setTimeout(() => {
    prefetchTimer = null;
    if (!State.files.has(p)) window.agzos?.fs?.prefetch?.(p)?.catch?.(() => {});
  }, PREFETCH_HOVER_MS);
}
function cancelPrefetch() {
  if (prefetchTimer) clearTimeout(prefetchTimer);
  prefetchTimer = null;
}

function selectAndOpen(node) {
  selectedPath = node.path;
  document.querySelectorAll('.tree-node.selected, .tree-row.selected').forEach((n) => n.classList.remove('selected'));
  const el = treeHost()?.querySelector(`.tree-row[data-path="${cssEscape(node.path)}"]`);
  if (el) el.classList.add('selected');
  openFile(node.path);
}

export function highlightActiveFile(filePath) {
  selectedPath = filePath || null;
  document.querySelectorAll('.tree-node.selected, .tree-row.selected').forEach((n) => n.classList.remove('selected', 'active-file'));
  if (!filePath) return;
  const el = treeHost()?.querySelector(`.tree-row[data-path="${cssEscape(filePath)}"]`);
  if (el) el.classList.add('selected', 'active-file');
}

/**
 * Lê a pasta (um readDir) e monta node.children, sem descer. Em pasta remota,
 * subpastas já lidas (pré-carga) mantêm os filhos: abrir de novo é instantâneo.
 */
async function fetchChildren(node, { keepLoaded = false } = {}) {
  const items = await window.agzos.fs.readDir(node.path);
  const prev = (keepLoaded || isRemotePath(node.path)) && node.children
    ? new Map(node.children.map((c) => [c.path, c]))
    : null;
  node.children = items
    .map((it) => {
      const old = prev?.get(it.path);
      const keep = old && old.isDirectory && it.isDirectory;
      return {
        name: it.name,
        path: it.path,
        isDirectory: it.isDirectory,
        children: keep ? old.children : null,
        ...(keep && old.loadedAt ? { loadedAt: old.loadedAt } : {}),
        expanded: it.isDirectory && State.expandedDirs.has(it.path),
      };
    })
    .sort(compareEntries);
  node.loadedAt = Date.now();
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
  await fetchChildren(node);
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
  // Pasta remota já pré-carregada: mostra na hora e confere no host em segundo plano.
  if (isRemotePath(node.path) && node.children && node.loadedAt) {
    node.expanded = true;
    State.expandedDirs.add(node.path);
    try { render(); } catch (err) { console.error('[explorer] render', err); }
    revalidateRemote(node, root);
    return;
  }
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
  // Pré-carga das subpastas (remoto) depois de desenhar: não disputa com a pasta aberta.
  setTimeout(() => prefetchRemote(node, root), 0);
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

/* --------------------------------------------------------------------------
   Pasta remota (SSH): pré-carga de 1 nível e revalidação em segundo plano
   -------------------------------------------------------------------------- */
const REMOTE_PREFETCH_MAX = 24; // subpastas pré-carregadas por expansão
const REMOTE_PARALLEL = 4; // pré-carga: leituras simultâneas na mesma sessão SFTP
const EXPAND_PARALLEL = { remote: 6, local: 12 }; // Expandir tudo

/** Roda fn(item) com no máximo `limit` ao mesmo tempo; stop() → true interrompe. */
async function runLimited(items, limit, fn, stop = () => false) {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !stop()) {
      const item = items[next++];
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}

const sameListing = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length
  && a.every((x, i) => x.path === b[i].path && x.isDirectory === b[i].isDirectory);

/** Relê a pasta remota (mostrada do cache) e redesenha só se mudou. */
async function revalidateRemote(node, root) {
  const before = node.children;
  try {
    await fetchChildren(node);
  } catch (err) {
    console.warn('[explorer] revalidar', node.path, err);
    return;
  }
  if (treeRoot !== root) return;
  if (!sameListing(before, node.children)) {
    invalidateQuickOpenCache();
    try { render(); } catch (err) { console.error('[explorer] render', err); }
  }
  prefetchRemote(node, root);
}

/** Pré-carrega as subpastas (1 nível) de uma pasta remota aberta. */
function prefetchRemote(node, root) {
  if (!isRemotePath(node.path) || !node.children) return;
  const dirs = node.children
    .filter((c) => c.isDirectory && !c.children && !HEAVY_DIRS.has(c.name.toLowerCase()))
    .slice(0, REMOTE_PREFETCH_MAX);
  if (!dirs.length) return;
  runLimited(dirs, REMOTE_PARALLEL, async (child) => {
    if (child.children || child.loading) return;
    try { await fetchChildren(child); } catch { /* sem acesso: lê de novo ao abrir */ }
  }, () => treeRoot !== root).catch(() => {});
}

/* --------------------------------------------------------------------------
   Expandir todas as pastas
   -------------------------------------------------------------------------- */
// Pastas pesadas: aparecem, mas "Expandir tudo" não desce nelas.
const HEAVY_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'bower_components', 'vendor', '__pycache__',
  '.venv', 'venv', '.next', '.nuxt', '.cache', '.turbo', '.gradle', '.idea', 'target',
]);
export const EXPAND_ALL_LIMITS = { maxDepth: 12, maxFolders: 1500, maxEntries: 30000 };
let expandAllRun = null;

/**
 * Expande pastas e subpastas a partir da raiz, sem descer em pastas pesadas
 * (node_modules, .git…) nem nas ocultas por files.exclude (o main já filtra).
 * Para nos limites (profundidade, nº de pastas, nº de entradas) e avisa.
 * Leituras em paralelo limitado (remoto: 6 por vez na mesma sessão SFTP).
 * → { folders, entries, limited, errors }
 */
export async function expandAllFolders(limits = {}) {
  if (expandAllRun) return expandAllRun;
  const { maxDepth, maxFolders, maxEntries } = { ...EXPAND_ALL_LIMITS, ...limits };
  const root = treeRoot;
  if (!root) return { folders: 0, entries: 0, limited: false, errors: 0 };
  // Workspace com várias pastas: a raiz é virtual (sem caminho); começa por cada pasta dele.
  const starts = root.virtual ? [...(root.children || [])] : [root];
  const remote = starts.some((n) => isRemotePath(n.path));
  const btn = document.getElementById('btn-expand-folders');
  const run = (async () => {
    btn?.setAttribute('aria-busy', 'true');
    const stats = { folders: 0, entries: 0, limited: false, errors: 0 };
    let level = starts;
    let lastPaint = Date.now();
    const stop = () => treeRoot !== root || stats.limited;
    for (let depth = 0; level.length && !stop(); depth++) {
      const next = [];
      await runLimited(level, remote ? EXPAND_PARALLEL.remote : EXPAND_PARALLEL.local, async (node) => {
        if (stats.folders >= maxFolders || stats.entries >= maxEntries) { stats.limited = true; return; }
        stats.folders++;
        if (!node.children || isRemotePath(node.path)) {
          try {
            // Remoto: relê (pode ter vindo da pré-carga); local: só o que ainda não foi lido.
            await withTimeout(fetchChildren(node), LOAD_TIMEOUT_MS, 'a pasta demorou para responder');
          } catch (err) {
            stats.errors++;
            console.warn('[explorer] expandir', node.path, err);
            return;
          }
        }
        node.expanded = true;
        State.expandedDirs.add(node.path);
        stats.entries += node.children.length;
        if (depth + 1 >= maxDepth) {
          if (node.children.some((c) => c.isDirectory && !HEAVY_DIRS.has(c.name.toLowerCase()))) stats.limited = true;
          return;
        }
        for (const c of node.children) {
          if (c.isDirectory && !HEAVY_DIRS.has(c.name.toLowerCase())) next.push(c);
        }
      }, stop);
      if (treeRoot !== root) return stats;
      // Redesenhar a árvore inteira custa; mostra o progresso no máximo a cada 1,5 s.
      if (Date.now() - lastPaint > 1500) {
        lastPaint = Date.now();
        try { render(); } catch (err) { console.error('[explorer] render', err); }
      }
      level = next;
    }
    if (treeRoot !== root) return stats;
    try { render(); } catch (err) { console.error('[explorer] render', err); }
    if (stats.limited) {
      toast(`Expansão interrompida no limite de segurança (${maxFolders} pastas, ${maxDepth} níveis ou ${maxEntries} itens). Expanda o restante pasta a pasta.`, 'info', 7000);
    }
    if (stats.errors) toast(`${stats.errors} pasta(s) não puderam ser lidas e ficaram recolhidas.`, 'error', 6000);
    return stats;
  })();
  expandAllRun = run;
  try {
    return await run;
  } finally {
    expandAllRun = null;
    btn?.removeAttribute('aria-busy');
  }
}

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
    try {
      // Só a pasta que mudou: subpastas abertas mantêm o que já foi lido (antes a
      // mudança na raiz relia toda pasta expandida, inclusive as de milhares de itens).
      await fetchChildren(n, { keepLoaded: true });
      await Promise.all(n.children.filter((c) => c.expanded && !c.children).map((c) => loadChildren(c).catch(() => {
        c.expanded = false;
        State.expandedDirs.delete(c.path);
      })));
    } catch (err) { console.warn('[explorer] recarregar', n.path, err); }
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

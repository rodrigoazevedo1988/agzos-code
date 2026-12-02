/**
 * Workspaces com várias pastas (como no VS Code).
 *
 * O main guarda as pastas de cada janela e libera cada uma no guard dela
 * (src/main/ipc/workspace.js). Aqui o renderer espelha o estado:
 *   State.workspaceFolders  [{ path, name? }]  (a primeira = State.workspaceRoot)
 *   State.workspaceFile     caminho do .agzos-workspace/.code-workspace ou null
 *   State.isWorkspace       true com arquivo de workspace ou mais de uma pasta
 *   State.workspaceDirty    workspace sem título (ou .code-workspace alterado)
 *   State.workspaceLabel    "Loja (Workspace)" / "Sem título (Workspace)" (título da janela)
 *
 * Comandos: Adicionar Pasta ao Workspace…, Remover Pasta do Workspace, Salvar Workspace
 * Como…, Abrir Workspace a partir de Arquivo…, Fechar Workspace, Novo Terminal na Pasta…
 */

import { toast } from './toast.js';
import { updateWindowTitle } from './window-title.js';
import { registerCommands, invalidateQuickOpenCache, showPicker } from './command-palette.js';
import { registerContextMenuItems } from './file-tree.js';
import {
  isWorkspaceFilePath, workspaceLabel, folderLabel, activeFolder, rootOf,
} from './workspace-utils.js';

const State = window.AgzosState;
if (!Array.isArray(State.workspaceFolders)) State.workspaceFolders = [];

const api = () => window.agzos.workspace;
const caseInsensitive = () => State.platform === 'win32';

export { isWorkspaceFilePath };

export function getWorkspaceFolders() {
  if (State.workspaceFolders?.length) return State.workspaceFolders;
  return State.workspaceRoot ? [{ path: State.workspaceRoot }] : [];
}

export function isMultiRoot() {
  return getWorkspaceFolders().length > 1;
}

/** Pasta do workspace que contém `p` (ou null). */
export function folderOf(p) {
  return rootOf(getWorkspaceFolders(), p, { caseInsensitive: caseInsensitive() });
}

/** Pasta ativa: a do arquivo aberto no editor; senão a primeira. */
export function activeRootPath() {
  return activeFolder(getWorkspaceFolders(), State.activePath, { caseInsensitive: caseInsensitive() })?.path
    || State.workspaceRoot || null;
}

function isRootPath(p) {
  return getWorkspaceFolders().some((f) => f.path === p);
}

/** Pasta única (Abrir Pasta): espelha o estado sem passar pelo main de novo. */
export function setSingleFolderState(folderPath) {
  State.workspaceFolders = folderPath ? [{ path: folderPath }] : [];
  State.workspaceFile = null;
  State.isWorkspace = false;
  State.workspaceDirty = false;
  State.workspaceLabel = null;
}

function updateTopbar() {
  const topbar = document.getElementById('topbar-workspace');
  if (!topbar || !State.isWorkspace) return;
  topbar.textContent = `— ${State.workspaceLabel}`;
}

/** Aplica o estado vindo do main (workspace:*) na interface. */
export async function applyWorkspaceState(st) {
  if (!st || !Array.isArray(st.folders)) return;
  State.workspaceFolders = st.folders.map((f) => ({ ...f }));
  State.workspaceFile = st.file || null;
  State.isWorkspace = !!st.isWorkspace;
  State.workspaceDirty = !!st.dirty;
  State.workspaceLabel = workspaceLabel(st);
  const prevRoot = State.workspaceRoot;
  State.workspaceRoot = st.folders[0]?.path || null;
  for (const f of st.folders) State.expandedDirs?.add?.(f.path);
  invalidateQuickOpenCache();
  updateWindowTitle();
  const ft = await import('./file-tree.js');
  ft.refreshTree(false);
  const topbar = document.getElementById('topbar-workspace');
  if (topbar && !State.isWorkspace) {
    const root = State.workspaceRoot;
    topbar.textContent = root ? `— ${root.split(/[\\/]/).filter(Boolean).pop() || root}` : '— Sem pasta aberta';
  }
  updateTopbar();
  if (!State.workspaceRoot !== !prevRoot || prevRoot !== State.workspaceRoot || State.isWorkspace) {
    window.dispatchEvent(new CustomEvent('agzos:workspace-changed'));
  }
}

/** Workspace sem título com várias pastas: pergunta antes de trocar/fechar. → boolean */
export async function confirmLeaveWorkspace() {
  if (!State.workspaceDirty) return true;
  let ok = true;
  try { ok = !!(await api().confirmClose()); } catch { ok = true; }
  // Já perguntou: não pergunta de novo no mesmo fluxo (trocar/fechar).
  if (ok) State.workspaceDirty = false;
  return ok;
}

/* -------------------------------------------------------------------------- */
/*  Ações                                                                      */
/* -------------------------------------------------------------------------- */
export async function addFolderToWorkspace(folderPath) {
  let p = folderPath;
  if (!p) {
    p = await window.agzos.dialog.openFolder();
    if (!p) return false;
  }
  if (String(p).startsWith('ssh://')) {
    const remote = await import('./remote.js');
    if (!(await remote.ensureConnectedFor(p))) return false;
  }
  // Sem pasta aberta: é o mesmo que Abrir Pasta.
  if (!State.workspaceRoot && !State.workspaceFile) {
    const ft = await import('./file-tree.js');
    await ft.openWorkspace(p);
    return true;
  }
  const st = await api().addFolder(p);
  if (!st) {
    toast('Não foi possível adicionar a pasta ao workspace.', 'error');
    return false;
  }
  await applyWorkspaceState(st);
  toast(`Pasta "${p.split(/[\\/]/).filter(Boolean).pop() || p}" adicionada ao workspace.`, 'success', 1800);
  return true;
}

export async function removeFolderFromWorkspace(folderPath) {
  const folders = getWorkspaceFolders();
  if (!folders.some((f) => f.path === folderPath)) return false;
  if (folders.length === 1 && !State.workspaceFile) {
    const ft = await import('./file-tree.js');
    return ft.closeWorkspace();
  }
  // Fecha as abas dessa pasta (a pasta deixa de ser liberada nesta janela).
  const ed = await import('./editor.js');
  const inside = [...State.files.keys()].filter((p) => folderOf(p)?.path === folderPath);
  for (const p of inside) if (State.files.has(p)) await ed.closeTab(p);
  if (inside.some((p) => State.files.has(p))) return false;
  const st = await api().removeFolder(folderPath);
  if (!st) return false;
  await applyWorkspaceState(st);
  return true;
}

export async function moveFolderInWorkspace(folderPath, delta) {
  const st = await api().moveFolder(folderPath, delta);
  if (st) await applyWorkspaceState(st);
}

export async function saveWorkspaceAs() {
  if (!getWorkspaceFolders().length) {
    toast('Abra uma pasta antes de salvar o workspace.', 'error');
    return false;
  }
  const st = await api().saveAs();
  if (!st) return false;
  if (st.error) { toast(st.error, 'error', 6000); return false; }
  await applyWorkspaceState(st);
  toast(`Workspace salvo em ${st.file}.`, 'success', 2500);
  return true;
}

export async function openWorkspaceFromFile(filePath) {
  if (!(await confirmLeaveWorkspace())) return false;
  const st = await api().openFile(filePath || undefined);
  if (!st) return false;
  if (st.error) { toast(st.error, 'error', 6000); return false; }
  await applyWorkspaceState(st);
  if (st.missing?.length) {
    toast(`Pastas não encontradas e ignoradas: ${st.missing.join(', ')}`, 'info', 7000);
  }
  // Pastas remotas: conecta (pede credenciais se preciso) e adiciona uma a uma.
  if (st.pendingRemote?.length) {
    const remote = await import('./remote.js');
    for (const f of st.pendingRemote) {
      try {
        if (!(await remote.ensureConnectedFor(f.path))) continue;
        const next = await api().addFolder(f.path);
        if (next) await applyWorkspaceState(next);
      } catch (err) {
        console.warn('[workspace] pasta remota', f.path, err);
      }
    }
  }
  invalidateQuickOpenCache();
  return true;
}

export async function closeWorkspaceAll() {
  const ft = await import('./file-tree.js');
  const ok = await ft.closeWorkspace();
  if (ok) setSingleFolderState(null);
  updateWindowTitle();
  return ok;
}

/** Boot: reabre as pastas que esta janela tinha na sessão anterior. */
export async function restoreSession() {
  let st = null;
  try { st = await api()?.restore?.(); } catch { st = null; }
  if (!st) return false;
  if (st.folders?.length || st.file) await applyWorkspaceState(st);
  if (st.skippedRemote?.length) {
    toast(`Pastas remotas não são reabertas sozinhas: ${st.skippedRemote.map(folderLabel).join(', ')}. Use Arquivo › Adicionar Pasta ao Workspace…`, 'info', 7000);
  }
  return true;
}

async function newTerminalInFolder() {
  const folders = getWorkspaceFolders();
  if (!folders.length) { toast('Abra uma pasta primeiro.', 'error'); return; }
  const term = await import('./terminal.js');
  if (folders.length === 1) { await term.createTerminal({ cwd: folders[0].path }); return; }
  showPicker({
    placeholder: 'Pasta do workspace para o novo terminal',
    items: folders.map((f) => ({ label: folderLabel(f), hint: f.path, run: () => term.createTerminal({ cwd: f.path }) })),
  });
}

async function pickFolderToRemove() {
  const folders = getWorkspaceFolders();
  if (!folders.length) { toast('Nenhuma pasta aberta.', 'info', 1500); return; }
  showPicker({
    placeholder: 'Remover qual pasta do workspace?',
    items: folders.map((f) => ({ label: folderLabel(f), hint: f.path, run: () => removeFolderFromWorkspace(f.path) })),
  });
}

/* -------------------------------------------------------------------------- */
/*  Setup                                                                      */
/* -------------------------------------------------------------------------- */
let ready = false;

const ROOT_STYLE = `
#file-tree.multi-root > .tree-root > .tree-row { font-weight: 700; font-size: 11px; letter-spacing: .04em; text-transform: uppercase; }
#file-tree.multi-root > .tree-root + .tree-root { margin-top: 2px; }
`;

export function setupWorkspaces() {
  if (ready) return;
  ready = true;
  if (!document.getElementById('agzos-workspaces-style')) {
    const style = document.createElement('style');
    style.id = 'agzos-workspaces-style';
    style.textContent = ROOT_STYLE;
    document.head.appendChild(style);
  }
  registerCommands([
    { id: 'workspace.addFolder',    label: 'Arquivo: Adicionar Pasta ao Workspace…',          run: (p) => addFolderToWorkspace(typeof p === 'string' ? p : null) },
    { id: 'workspace.removeFolder', label: 'Arquivo: Remover Pasta do Workspace…',            run: (p) => (typeof p === 'string' ? removeFolderFromWorkspace(p) : pickFolderToRemove()) },
    { id: 'workspace.saveAs',       label: 'Arquivo: Salvar Workspace Como…',                 run: saveWorkspaceAs },
    { id: 'workspace.openFile',     label: 'Arquivo: Abrir Workspace a partir de Arquivo…',   run: (p) => openWorkspaceFromFile(typeof p === 'string' ? p : null) },
    { id: 'workspace.close',        label: 'Arquivo: Fechar Workspace',                       run: closeWorkspaceAll },
    { id: 'terminal.newInFolder',   label: 'Terminal: Novo Terminal na Pasta do Workspace…',  run: newTerminalInFolder },
    { id: 'help.workspaces',        label: 'Ajuda: Workspaces com Várias Pastas',             run: () => import('./help-center.js').then((m) => m.openHelp('workspaces')).catch(() => toast('A Central de Ajuda não está disponível nesta versão.', 'info')) },
  ]);

  // Menu de contexto da raiz no Explorer.
  registerContextMenuItems((node) => {
    if (!node?.isDirectory || !isRootPath(node.path)) return [];
    const items = [{ label: 'Adicionar Pasta ao Workspace…', run: () => addFolderToWorkspace(null) }];
    if (!State.isWorkspace) return items;
    const folders = getWorkspaceFolders();
    const i = folders.findIndex((f) => f.path === node.path);
    items.push({ label: 'Remover Pasta do Workspace', run: () => removeFolderFromWorkspace(node.path) });
    if (i > 0) items.push({ label: 'Mover Pasta para Cima', run: () => moveFolderInWorkspace(node.path, -1) });
    if (i >= 0 && i < folders.length - 1) items.push({ label: 'Mover Pasta para Baixo', run: () => moveFolderInWorkspace(node.path, 1) });
    items.push({ label: 'Novo Terminal Nesta Pasta', run: () => import('./terminal.js').then((m) => m.createTerminal({ cwd: node.path })) });
    return items;
  });
}

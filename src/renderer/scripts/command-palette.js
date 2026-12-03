/**
 * Unified Command Palette & Quick Open — busca fuzzy de arquivos e comandos no padrão VS Code.
 *
 * Suporta:
 *  - Ctrl+P: Quick Open (arquivos do workspace)
 *  - Ctrl+Shift+P: Command Palette (comandos de IDE com prefixo '>')
 *  - Alternância dinâmica: digitar '>' muda para comandos, apagar '>' volta para arquivos
 *  - Navegação por teclado (↑, ↓, Enter, Esc)
 */

import { perfLabel } from './labels.js';
import { renderFileIcon, ICON_THEME_REGISTRY, styleLabel } from './icon-theme.js';
import { toast } from './toast.js';
import { lucideIcon } from './lucide.js';
import { isQuickOpenResultCurrent, quickOpenEnterAction } from './ui-utils.js';
import {
  parseQuery, parseLineColumn, clampPosition, markdownSymbols, flattenNavigationTree, symbolKindLabel, QUICK_ACCESS,
} from './command-center-utils.js';
import { positionPalette } from './command-center.js';
import { mergeFolderFiles, foldersKey, workspaceRelative } from './workspace-utils.js';
import { isRemotePath } from './remote-paths.js';

const State = window.AgzosState;

const QUICK_OPEN_TTL_MS = 30000;
// Arquivos pedidos ao main por varredura (o índice local guarda até 100 mil; remoto, 20 mil).
const QUICK_OPEN_MAX_FILES = 100000;

let cachedFiles = null;
let cachedAt = 0;
let lastWorkspaceRoot = null;
let inflightScan = null; // { root, gen, promise }
let cacheGen = 0;
let scanFresh = false; // invalidado por mudança conhecida: o main refaz o índice na próxima varredura
let querySeq = 0; // incrementa a cada busca/abertura; resultados antigos são descartados
let activeIndex = 0;
let currentResults = [];
// 'files' | 'commands' | 'line' | 'symbols' | 'text' | 'help' | 'pick'
let currentMode = 'commands';
let pickItems = []; // itens da lista de escolha (modo 'pick')
let pickHooks = null; // { onActive(item), onCancel() } do seletor atual (ex.: prévia de tema)
let recentFiles = []; // caminhos abertos pela barra, mais recente primeiro
let restoreFocusTo = null; // foco de antes de abrir (volta no Esc)
const RECENT_MAX = 10;
const SYMBOLS_TIMEOUT_MS = 8000;

const PLACEHOLDERS = {
  files: 'Buscar arquivos por nome (digite ? para ver os prefixos)…',
  commands: 'Digite um comando…',
  line: 'Ir para linha[:coluna]…',
  symbols: 'Ir para símbolo no editor…',
  text: 'Buscar texto nos arquivos…',
  help: 'Prefixos da barra',
};

const COMMANDS = [
  // Arquivo & Workspace
  { id: 'file.openFolder',      label: 'Arquivo: Abrir Pasta…',                         hint: 'Ctrl+O',         run: openFolder },
  { id: 'file.openFile',        label: 'Arquivo: Abrir Arquivo…',                       hint: '',               run: openFileDialog },
  { id: 'file.save',            label: 'Arquivo: Salvar',                               hint: 'Ctrl+S',         run: () => import('./editor.js').then((m) => m.saveActive()) },
  { id: 'file.saveAs',          label: 'Arquivo: Salvar Como…',                         hint: 'Ctrl+Shift+S',   run: saveFileAs },
  { id: 'file.closeTab',        label: 'Arquivo: Fechar Editor Atual',                  hint: 'Ctrl+W',         run: () => import('./tabs.js').then((m) => m.closeTab(State.activePath)) },
  { id: 'file.closeAllTabs',    label: 'Arquivo: Fechar Todos os Editores',             hint: 'Ctrl+K Ctrl+W',  run: () => import('./tabs.js').then((m) => m.closeAllTabs()) },

  // Editor & Produtividade
  { id: 'markdown.previewSide', label: 'Markdown: Abrir Pré-visualização ao Lado',     hint: 'Ctrl+Shift+V',   run: () => import('./editor.js').then((m) => m.openMarkdownPreview(State.activePath, 'side')) },
  { id: 'markdown.preview',     label: 'Markdown: Abrir Pré-visualização na Aba Atual', hint: '',               run: () => import('./editor.js').then((m) => m.openMarkdownPreview(State.activePath, 'tab')) },
  { id: 'editor.find',          label: 'Editor: Localizar no Arquivo',                  hint: 'Ctrl+F',         run: () => triggerEditorAction('actions.find') },
  { id: 'editor.replace',       label: 'Editor: Substituir no Arquivo',                 hint: 'Ctrl+H',         run: () => triggerEditorAction('editor.action.startFindReplaceAction') },
  { id: 'editor.gotoLine',      label: 'Editor: Ir para Linha/Coluna…',                 hint: 'Ctrl+G',         run: () => setTimeout(showGoToLine, 0) },
  { id: 'editor.gotoSymbol',    label: 'Editor: Ir para Símbolo no Editor…',            hint: 'Ctrl+Shift+O',   run: () => setTimeout(showGoToSymbol, 0) },
  { id: 'editor.format',        label: 'Editor: Formatar Documento',                    hint: 'Shift+Alt+F',    run: () => triggerEditorAction('editor.action.formatDocument') },
  { id: 'editor.toggleWordWrap',label: 'Editor: Alternar Quebra Automática de Linha',   hint: 'Alt+Z',          run: toggleWordWrap },
  { id: 'editor.zoomIn',        label: 'Editor: Aumentar Fonte (Zoom In)',              hint: 'Ctrl+=',         run: () => zoomFont(1) },
  { id: 'editor.zoomOut',       label: 'Editor: Diminuir Fonte (Zoom Out)',             hint: 'Ctrl+-',         run: () => zoomFont(-1) },
  { id: 'editor.zoomReset',     label: 'Editor: Resetar Zoom da Fonte',                 hint: 'Ctrl+0',         run: () => zoomFont(0) },

  // Visualização & Painéis
  { id: 'view.toggleSidebar',   label: 'Exibir: Alternar Barra Lateral (Sidebar)',      hint: 'Ctrl+B',         run: () => document.body.classList.toggle('sidebar-hidden') },
  { id: 'view.focusExplorer',   label: 'Exibir: Focar no Explorer de Arquivos',         hint: 'Ctrl+Shift+E',   run: () => switchView('explorer') },
  { id: 'explorer.expandAll',   label: 'Explorer: Expandir Todas as Pastas',            hint: '',               run: () => import('./file-tree.js').then((m) => m.expandAllFolders()) },
  { id: 'explorer.collapseAll', label: 'Explorer: Recolher Todas as Pastas',            hint: '',               run: () => import('./file-tree.js').then((m) => m.collapseAllFolders()) },
  { id: 'view.focusSearch',     label: 'Exibir: Focar na Busca no Projeto',             hint: 'Ctrl+Shift+F',   run: () => switchView('search') },
  { id: 'view.focusGit',        label: 'Exibir: Focar no Controle de Versão (Git)',     hint: 'Ctrl+Shift+G',   run: () => switchView('git') },
  { id: 'view.focusModules',    label: 'Exibir: Abrir Módulos Agzos',                   hint: 'Ctrl+Shift+X',   run: () => switchView('modules') },
  { id: 'view.focusAI',         label: 'Exibir: Focar no Chat Agzos IA',                hint: 'Ctrl+Shift+A',   run: () => aiDock()?.show({ focus: true }) },
  { id: 'view.toggleTerminal',  label: 'Exibir: Alternar Terminal Integrado',           hint: 'Ctrl+`',         run: () => import('./terminal.js').then((m) => m.toggleTerminal()) },
  { id: 'view.termMoveRight',   label: 'Exibir: Mover Terminal para a Direita',         hint: '',               run: () => import('./terminal.js').then((m) => m.toggleTerminalPosition('right')) },
  { id: 'view.termMoveBottom',  label: 'Exibir: Mover Terminal para Baixo',             hint: '',               run: () => import('./terminal.js').then((m) => m.toggleTerminalPosition('bottom')) },
  { id: 'view.termMaximize',    label: 'Exibir: Maximizar / Restaurar Terminal',        hint: '',               run: () => import('./terminal.js').then((m) => m.toggleTerminalMaximize()) },
  { id: 'terminal.new',         label: 'Terminal: Novo Terminal',                       hint: 'Ctrl+Shift+`',   run: () => import('./terminal.js').then((m) => m.createTerminal()) },
  { id: 'terminal.newProfile',  label: 'Terminal: Novo Terminal com Perfil…',           hint: '',               run: pickTerminalProfile },
  { id: 'terminal.split',       label: 'Terminal: Dividir Terminal',                    hint: 'Ctrl+Shift+5',   run: () => import('./terminal.js').then((m) => m.splitTerminal()) },
  { id: 'terminal.kill',        label: 'Terminal: Matar Terminal Ativo',                hint: '',               run: () => import('./terminal.js').then((m) => m.killTerminal()) },
  { id: 'terminal.next',        label: 'Terminal: Próximo Terminal',                    hint: 'Ctrl+PageDown',  run: () => import('./terminal.js').then((m) => m.focusNextTerminal(1)) },
  { id: 'terminal.prev',        label: 'Terminal: Terminal Anterior',                   hint: 'Ctrl+PageUp',    run: () => import('./terminal.js').then((m) => m.focusNextTerminal(-1)) },
  { id: 'ports.refresh',        label: 'Portas: Atualizar',                             hint: '',               run: showPorts },
  { id: 'view.termClear',       label: 'Exibir: Limpar Saída do Terminal',              hint: '',               run: () => import('./terminal.js').then((m) => m.clearTerminal()) },

  // Preferências
  { id: 'pref.settings',        label: 'Preferências: Abrir Configurações (UI)',        hint: 'Ctrl+,',         run: () => import('./settings-modal.js').then((m) => m.openSettingsModal()) },
  { id: 'pref.settingsJson',    label: 'Preferências: Abrir Configurações (JSON)',      hint: '',               run: () => import('./settings-modal.js').then((m) => m.openSettingsModal('commonlyUsed', { json: true })) },
  { id: 'pref.importVSCode',    label: 'Preferências: Importar do VS Code / Cursor',    hint: '',               run: importVSCodeDialog },
  { id: 'pref.shortcuts',       label: 'Preferências: Atalhos de Teclado',              hint: 'Ctrl+K Ctrl+S',  run: showShortcutsModal },

  // Temas e Performance
  { id: 'theme.pick',           label: 'Preferências: Tema de Cor…',                    hint: '',               run: (id) => (id ? setTheme(id) : pickColorTheme()) },
  { id: 'theme.toggleMode',     label: 'Preferências: Alternar entre claro e escuro',   hint: '',               run: () => import('./theme-manager.js').then((m) => m.toggleMode()) },
  { id: 'theme.followSystem',   label: 'Preferências: Seguir o tema do sistema (liga/desliga)', hint: '',       run: toggleFollowSystem },
  { id: 'icon.lucideColor',     label: 'Preferências: Ícones Lucide Colorido',          hint: '',               run: () => setIconTheme('lucide-color') },
  { id: 'icon.lucideMinimal',   label: 'Preferências: Ícones Lucide Minimalista',        hint: '',               run: () => setIconTheme('lucide-minimal') },
  { id: 'icon.badges',          label: 'Preferências: Ícones Badges (Seti)',            hint: '',               run: () => setIconTheme('badges') },
  { id: 'icon.emoji',           label: 'Preferências: Ícones Emojis',                   hint: '',               run: () => setIconTheme('emoji') },
  { id: 'pref.iconTheme',       label: 'Preferências: Tema de Ícones…',                 hint: '',               run: () => pickIconTheme() },
  { id: 'perf.economy',         label: 'Performance: Modo Economia',                    hint: '',               run: () => setPerf('economy') },
  { id: 'perf.balanced',        label: 'Performance: Modo Balanceado',                  hint: '',               run: () => setPerf('balanced') },
  { id: 'perf.high',            label: 'Performance: Modo Alta Performance',            hint: '',               run: () => setPerf('high') },

  // Agzos IA
  { id: 'ai.explain',           label: 'Agzos IA: Explicar Código Selecionado',         hint: '',               run: () => triggerAIAction('explain') },
  { id: 'ai.refactor',          label: 'Agzos IA: Refatorar Código Selecionado',        hint: '',               run: () => triggerAIAction('refactor') },
  { id: 'ai.document',          label: 'Agzos IA: Gerar Documentação',                  hint: '',               run: () => triggerAIAction('document') },
  { id: 'ai.tests',             label: 'Agzos IA: Gerar Testes Unitários',              hint: '',               run: () => triggerAIAction('tests') },
  { id: 'ai.togglePanel',       label: 'Agzos IA: Alternar Painel',                     hint: 'Ctrl+L',         run: () => aiDock()?.toggle({ focus: true }) },
  { id: 'ai.compact',           label: 'Agzos IA: Compactar conversa',                  hint: '/compactar',     run: () => { aiDock()?.show?.(); return import('./ai-chat.js').then((m) => m.compactConversation()); } },
  { id: 'ai.agentMode',         label: 'Agzos IA: Alternar modo do agente',             hint: '',               run: () => import('./ai-chat.js').then((m) => m.pickAgentMode()) },
  { id: 'ai.moveLeft',          label: 'Agzos IA: Mover para Esquerda',                 hint: '',               run: () => moveAiDock('left') },
  { id: 'ai.moveRight',         label: 'Agzos IA: Mover para Direita',                  hint: '',               run: () => moveAiDock('right') },
  { id: 'ai.moveBottom',        label: 'Agzos IA: Mover para Embaixo',                  hint: '',               run: () => moveAiDock('bottom') },
  { id: 'ai.configure',         label: 'Agzos IA: Configurar Provedor (Wizard)',        hint: '',               run: () => import('./ai-wizard.js').then((m) => m.openAIWizard({ profileId: State.settings?.ai?.activeProfileId })) },

  // Git & GitHub (git-panel.js)
  { id: 'git.commit',           label: 'Git: Commit',                                   hint: 'Ctrl+Enter',     run: () => gitCommand('commit') },
  { id: 'git.commitPush',       label: 'Git: Commit e Push',                            hint: '',               run: () => gitCommand('commitPush') },
  { id: 'git.push',             label: 'Git: Push',                                     hint: '',               run: () => gitCommand('push') },
  { id: 'git.pull',             label: 'Git: Pull',                                     hint: '',               run: () => gitCommand('pull') },
  { id: 'git.fetch',            label: 'Git: Fetch',                                    hint: '',               run: () => gitCommand('fetch') },
  { id: 'git.sync',             label: 'Git: Sincronizar (Pull + Push)',                hint: '',               run: () => gitCommand('sync') },
  { id: 'git.createBranch',     label: 'Git: Criar Branch…',                            hint: '',               run: () => gitCommand('createBranch') },
  { id: 'git.checkout',         label: 'Git: Trocar Branch…',                           hint: '',               run: () => gitCommand('checkout') },
  { id: 'git.clone',            label: 'Git: Clonar Repositório…',                      hint: '',               run: () => gitCommand('clone') },
  { id: 'git.init',             label: 'Git: Inicializar Repositório',                  hint: '',               run: () => gitCommand('init') },
  { id: 'git.publish',          label: 'Git: Publicar no GitHub…',                      hint: '',               run: () => gitCommand('publish') },
  { id: 'git.pr',               label: 'Git: Criar Pull Request…',                      hint: '',               run: () => gitCommand('pr') },
  { id: 'git.account',          label: 'Git: Conta GitHub do Repositório…',             hint: '',               run: () => gitCommand('account') },

  // Ajuda & Atualizações
  { id: 'help.checkUpdates',    label: 'Ajuda: Verificar Atualizações Agora (OTA)',     hint: '',               run: () => window.agzos.update.check() },
  { id: 'help.about',           label: 'Ajuda: Sobre o Agzos Code',                     hint: '',               run: showAbout },
];

/**
 * Acrescenta comandos à paleta (módulos nativos). Mesmo id substitui o anterior.
 * cmds: [{ id, label, run, hint? }]
 */
export function registerCommands(cmds) {
  for (const cmd of Array.isArray(cmds) ? cmds : [cmds]) {
    if (!cmd || typeof cmd.id !== 'string' || typeof cmd.label !== 'string' || typeof cmd.run !== 'function') continue;
    const entry = { hint: '', ...cmd };
    const i = COMMANDS.findIndex((c) => c.id === cmd.id);
    if (i === -1) COMMANDS.push(entry);
    else COMMANDS[i] = entry;
  }
}

/** Comando registrado com esse id? (barra de menus, testes) */
export function hasCommand(id) {
  return COMMANDS.some((c) => c.id === id);
}

/**
 * Executa um comando da paleta pelo id (barra de menus e atalhos usam a mesma
 * função que a paleta). Devolve false se o id não existe.
 */
export function runCommand(id, ...args) {
  const cmd = COMMANDS.find((c) => c.id === id);
  if (!cmd) {
    console.warn(`[paleta] comando desconhecido: ${id}`);
    return false;
  }
  try {
    const out = cmd.run(...args);
    if (out && typeof out.catch === 'function') out.catch((e) => toast(`Erro: ${e.message}`, 'error'));
  } catch (e) {
    toast(`Erro: ${e.message}`, 'error');
  }
  return true;
}

/**
 * Abre o Quick Open unificado (barra central) com `value` já digitado.
 * O prefixo decide o modo: (nada) arquivos, > comandos, : linha, @ símbolos,
 * % texto, ? ajuda. O popup fica ancorado abaixo da barra (positionPalette).
 */
export function showCommandCenter(value = '') {
  const overlay = document.getElementById('cmd-overlay');
  const input = document.getElementById('cmd-input');
  if (!overlay || !input) return;
  endPick(true);
  openOverlay(overlay);
  currentMode = null;
  input.value = value;
  // Limpa a lista na hora (sem resultados de uma abertura anterior)
  currentResults = [];
  activeIndex = 0;
  const done = updateResults();
  setTimeout(() => {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, 20);
  return done;
}

export async function showQuickOpen() {
  return showCommandCenter('');
}

export function showCommandPalette() {
  showCommandCenter('> ');
}

/** Ctrl+G: a barra com ':' (ir para linha[:coluna] no editor ativo). */
export function showGoToLine() {
  showCommandCenter(':');
}

/** Ctrl+Shift+O: a barra com '@' (símbolos do editor ativo). */
export function showGoToSymbol() {
  showCommandCenter('@');
}

/**
 * Lista de escolha na paleta (ex.: perfis de terminal, conexão remota).
 * items: [{ label, hint?, description?, icon?, badge?, disabled?, id?, run, buttons? }]
 * buttons: [{ id, icon, title, run }] — ícones à direita do item (ação secundária);
 * Ctrl+Enter no item ativo roda o primeiro botão.
 * `title` (opcional) vira o placeholder do campo, como no quick pick do VS Code.
 * `activeId` começa a seleção nesse item; `onActive(item)` roda a cada troca de
 * seleção pelo teclado/busca (prévia ao vivo; clique em botão não dispara) e
 * `onCancel()` quando o seletor fecha sem escolha (Esc, clique fora, outro modo).
 */
export function showPicker({ placeholder = 'Escolha…', title = '', items = [], activeId = null, onActive = null, onCancel = null } = {}) {
  if (title) placeholder = title;
  const overlay = document.getElementById('cmd-overlay');
  const input = document.getElementById('cmd-input');
  if (!overlay || !input) return;
  endPick(true);
  currentMode = 'pick';
  querySeq++;
  pickItems = items.slice();
  pickHooks = onActive || onCancel ? { onActive, onCancel } : null;
  openOverlay(overlay);
  input.placeholder = placeholder;
  input.value = '';
  currentResults = [...pickItems];
  activeIndex = activeId ? Math.max(0, pickItems.findIndex((i) => i.id === activeId)) : 0;
  renderList();
  setTimeout(() => input.focus(), 20);
}

/** Fecha o ciclo do seletor: cancelado → onCancel (ex.: restaura o tema). */
function endPick(cancelled) {
  const hooks = pickHooks;
  pickHooks = null;
  if (cancelled && hooks?.onCancel) {
    try { hooks.onCancel(); } catch (e) { console.warn('[paleta] onCancel', e); }
  }
}

function notifyPickActive() {
  if (currentMode !== 'pick' || !pickHooks?.onActive) return;
  const item = currentResults[activeIndex];
  if (item && !item.info && !item.disabled) {
    try { pickHooks.onActive(item); } catch (e) { console.warn('[paleta] onActive', e); }
  }
}

/** Enter/clique num item do seletor: encerra o ciclo sem cancelar e ativa. */
function runPicked(item) {
  if (currentMode === 'pick' && item && !item.info && !item.disabled) endPick(false);
  activate(item);
}

function openOverlay(overlay) {
  if (overlay.hidden) {
    const active = document.activeElement;
    restoreFocusTo = active && active !== document.body && !overlay.contains(active) ? active : null;
  }
  overlay.hidden = false;
  positionPalette();
  document.getElementById('command-center')?.classList.add('cc-open');
}

async function pickTerminalProfile() {
  const m = await import('./terminal.js');
  const { profiles, defaultId, fallback } = await m.getTerminalProfiles();
  showPicker({
    placeholder: 'Escolha o perfil do novo terminal',
    items: profiles.map((p) => ({
      label: p.label,
      hint: p.id === defaultId && !fallback ? 'padrão' : (p.shell || ''),
      run: () => m.createTerminal({ profileId: p.id }),
    })),
  });
}

async function showPorts() {
  const m = await import('./terminal.js');
  m.selectBottomTab('ports', { focus: false });
  m.setBottomPanelVisible(true);
  m.refreshPorts();
}

/** Fecha o popup. Com `restoreFocus`, devolve o foco a quem o tinha (Esc). */
export function hideCommandPalette({ restoreFocus = true } = {}) {
  endPick(true);
  const overlay = document.getElementById('cmd-overlay');
  if (!overlay || overlay.hidden) return;
  overlay.hidden = true;
  querySeq++;
  document.getElementById('command-center')?.classList.remove('cc-open');
  const target = restoreFocusTo;
  restoreFocusTo = null;
  if (restoreFocus && target?.isConnected && typeof target.focus === 'function') target.focus();
}

export function setupCommandPalette() {
  const overlay = document.getElementById('cmd-overlay');
  const input = document.getElementById('cmd-input');
  if (!overlay || !input) return;

  const iconHost = overlay.querySelector('.cmd-palette-input-icon');
  if (iconHost && !iconHost.firstChild) iconHost.appendChild(lucideIcon('search', { size: 16, strokeWidth: 1.8 }));

  input.addEventListener('input', () => { updateResults(); });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideCommandPalette();
    } else if (e.key === 'ArrowDown') {
      moveActive(1);
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      moveActive(-1);
      e.preventDefault();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && currentMode === 'pick') {
      e.preventDefault();
      const btn = currentResults[activeIndex]?.buttons?.[0];
      if (!btn || typeof btn.run !== 'function') return;
      hideCommandPalette();
      btn.run();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runPicked(currentResults[activeIndex]);
    }
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) hideCommandPalette({ restoreFocus: false });
  });
}

/** Recalcula a lista conforme o texto (e o prefixo) do campo. */
async function updateResults() {
  const overlay = document.getElementById('cmd-overlay');
  const input = document.getElementById('cmd-input');
  if (!overlay || !input) return;
  const val = input.value;
  const seq = ++querySeq;

  if (currentMode === 'pick' && !val.startsWith('>')) {
    const q = val.trim().toLowerCase();
    currentResults = pickItems
      .map((c) => ({ c, score: Math.max(fuzzyScore(c.label, q), c.description ? fuzzyScore(c.description, q) - 1 : -1) }))
      .filter((r) => r.score >= 0)
      .sort((a, b) => b.score - a.score)
      // Com busca a ordem é por relevância: sem os separadores de grupo
      .map((r) => (q && r.c.groupStart ? { ...r.c, groupStart: undefined } : r.c));
    activeIndex = 0;
    renderList();
    notifyPickActive();
    return;
  }

  // Saiu do seletor (ex.: digitou '>'): cancela a prévia
  if (currentMode === 'pick') endPick(true);
  const { mode, term } = parseQuery(val);
  currentMode = mode;
  input.placeholder = PLACEHOLDERS[mode] || '';
  const stale = () => seq !== querySeq || overlay.hidden || input.value !== val;

  if (mode === 'commands') {
    const q = term.toLowerCase();
    currentResults = COMMANDS
      .map((c) => ({ c, score: fuzzyScore(c.label, q) }))
      .filter((r) => r.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.c);
  } else if (mode === 'help') {
    currentResults = helpItems();
  } else if (mode === 'text') {
    currentResults = textItems(term);
  } else if (mode === 'line') {
    const editor = await activeTextEditor();
    if (stale()) return;
    currentResults = lineItems(editor, term);
  } else if (mode === 'symbols') {
    const editor = await activeTextEditor();
    if (stale()) return;
    if (!editor) {
      currentResults = [info('Abra um arquivo no editor para ver os símbolos.')];
    } else {
      currentResults = [info('Lendo símbolos…')];
      activeIndex = 0;
      renderList();
      const symbols = await documentSymbols(editor);
      if (stale()) return;
      currentResults = symbolItems(editor, symbols, term);
    }
  } else {
    // Arquivos (Quick Open). Vazio: atalhos dos modos + recentes na hora.
    const q = term.toLowerCase();
    if (!q) {
      currentResults = [...shortcutItems(), ...recentEntries()];
      activeIndex = firstFileIndex();
      renderList();
    }
    const files = await ensureWorkspaceFilesLoaded();
    // Outra tecla/modo chegou enquanto varria o disco: descarta este resultado
    if (!isQuickOpenResultCurrent({
      seq, currentSeq: querySeq, mode: currentMode, value: val, currentValue: input.value, visible: !overlay.hidden,
    })) return;
    if (!q) {
      const recent = recentEntries();
      const seen = new Set(recent.map((f) => f.path));
      const rest = files.filter((f) => !seen.has(f.path)).slice(0, Math.max(0, 50 - recent.length));
      if (rest.length && recent.length) rest[0] = { ...rest[0], groupStart: 'arquivos' };
      currentResults = [...shortcutItems(), ...recent, ...rest];
      activeIndex = firstFileIndex();
      renderList();
      return;
    }
    currentResults = rankFiles(files, q, 50);
  }

  activeIndex = firstSelectableIndex();
  renderList();
}

/* --------------------------------------------------------------------------
   Itens de cada modo
   -------------------------------------------------------------------------- */
const info = (label) => ({ label, info: true });

/** Troca o texto do campo (atalhos e ajuda) sem fechar o popup. */
function setQuery(value) {
  const input = document.getElementById('cmd-input');
  if (!input) return;
  input.value = value;
  input.focus();
  input.setSelectionRange(value.length, value.length);
  updateResults();
}

function shortcutItems() {
  return QUICK_ACCESS.map((q) => ({
    kind: 'shortcut', label: q.label, prefix: q.prefix, hint: q.hint, icon: q.icon, keepOpen: true,
    run: () => setQuery(q.prefix),
  }));
}

function helpItems() {
  return QUICK_ACCESS.filter((q) => q.mode !== 'help').map((q) => ({
    kind: 'help', label: q.label, prefix: q.prefix || '…', hint: q.hint, icon: q.icon, keepOpen: true,
    run: () => setQuery(q.prefix),
  }));
}

function textItems(term) {
  if (!term.trim()) return [info('Digite o texto a buscar nos arquivos.')];
  return [{
    kind: 'action', icon: 'search', label: `Buscar “${term}” nos arquivos`, hint: 'Ctrl+Shift+F',
    run: () => openTextSearch(term),
  }];
}

function openTextSearch(term) {
  switchView('search');
  const input = document.getElementById('search-text');
  if (!input) return;
  input.value = term;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
}

async function activeTextEditor() {
  const editorMod = await import('./editor.js');
  const editor = editorMod.getActiveEditor();
  return editor?.getModel() ? editor : null;
}

function revealIn(editor, lineNumber, column) {
  editor.setPosition({ lineNumber, column });
  editor.revealPositionInCenter({ lineNumber, column });
  editor.focus();
}

function lineItems(editor, term) {
  if (!editor) return [info('Abra um arquivo no editor para ir para uma linha.')];
  const model = editor.getModel();
  const lineCount = model.getLineCount();
  const target = parseLineColumn(term);
  if (!target) {
    const pos = editor.getPosition();
    const where = pos ? `Linha atual: ${pos.lineNumber}, coluna ${pos.column}. ` : '';
    return [info(`${where}Digite um número de linha entre 1 e ${lineCount} (linha:coluna para a coluna).`)];
  }
  const pos = clampPosition(target, lineCount, (n) => model.getLineMaxColumn(n));
  const label = target.column ? `Ir para a linha ${pos.lineNumber}, coluna ${pos.column}` : `Ir para a linha ${pos.lineNumber}`;
  return [{ kind: 'action', icon: 'hash', label, run: () => revealIn(editor, pos.lineNumber, pos.column) }];
}

/**
 * Símbolos do modelo ativo: worker TS (getNavigationTree) para JS/TS, títulos
 * em Markdown. Outras linguagens (ou falha do worker) → lista vazia.
 */
async function documentSymbols(editor) {
  const model = editor.getModel();
  const lang = model.getLanguageId();
  if (lang === 'markdown') {
    return markdownSymbols(model.getValue()).map((s) => ({ ...s, lineNumber: s.line, column: 1, container: '' }));
  }
  if (lang !== 'typescript' && lang !== 'javascript') return [];
  const ts = window.monaco?.languages?.typescript;
  const getWorker = lang === 'typescript' ? ts?.getTypeScriptWorker : ts?.getJavaScriptWorker;
  if (typeof getWorker !== 'function') return [];
  try {
    const tree = await Promise.race([
      (async () => {
        const worker = await (await getWorker())(model.uri);
        return worker.getNavigationTree(model.uri.toString());
      })(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('tempo esgotado')), SYMBOLS_TIMEOUT_MS)),
    ]);
    if (model.isDisposed()) return [];
    return flattenNavigationTree(tree).map((s) => {
      const p = model.getPositionAt(s.offset);
      return { ...s, lineNumber: p.lineNumber, column: p.column };
    }).sort((a, b) => a.lineNumber - b.lineNumber || a.column - b.column);
  } catch (e) {
    console.warn('[barra] símbolos indisponíveis:', e?.message || e);
    return [];
  }
}

function symbolItems(editor, symbols, term) {
  if (!symbols.length) return [info('Sem símbolos neste arquivo.')];
  const q = term.toLowerCase();
  const items = symbols
    .map((s) => ({ s, score: fuzzyScore(s.name, q) }))
    .filter((r) => r.score >= 0)
    .sort((a, b) => (q ? b.score - a.score : 0) || a.s.lineNumber - b.s.lineNumber)
    .map(({ s }) => ({
      kind: 'symbol', icon: symbolIcon(s.kind), label: s.name,
      description: [symbolKindLabel(s.kind), s.container].filter(Boolean).join(' · '),
      hint: `${s.lineNumber}`,
      run: () => revealIn(editor, s.lineNumber, s.column),
    }));
  return items.length ? items : [info('Nenhum símbolo encontrado.')];
}

function symbolIcon(kind) {
  if (/^h\d$/.test(kind)) return 'heading';
  if (kind === 'class' || kind === 'local class') return 'box';
  if (kind === 'interface' || kind === 'type') return 'braces';
  if (kind === 'method' || kind === 'function' || kind === 'local function' || kind === 'constructor') return 'square-function';
  if (kind === 'property' || kind === 'getter' || kind === 'setter') return 'wrench';
  if (kind === 'enum' || kind === 'enum member') return 'list';
  return 'variable';
}

/** Recentes: os abertos pela barra + os editores abertos (aba ativa primeiro). */
function recentEntries() {
  const open = [...(State.files?.keys?.() || [])];
  const paths = [];
  for (const p of [State.activePath, ...recentFiles, ...open]) {
    if (typeof p !== 'string' || !p || paths.includes(p)) continue;
    if (/^untitled:|^agzos-untitled:|^Sem título/i.test(p)) continue;
    if (!State.files?.has?.(p) && !recentFiles.includes(p)) continue;
    paths.push(p);
    if (paths.length >= RECENT_MAX) break;
  }
  return paths.map((p, i) => ({
    name: p.split(/[\\/]/).pop(),
    path: p,
    relativePath: relativeToWorkspace(p),
    ...(i === 0 ? { groupStart: 'abertos recentemente' } : {}),
  }));
}

function relativeToWorkspace(p) {
  if (State.workspaceFolders?.length > 1) return workspaceRelative(State.workspaceFolders, p) || p;
  const root = State.workspaceRoot;
  if (root && p.startsWith(root)) return p.slice(root.length).replace(/^[\\/]+/, '') || p;
  return p;
}

function noteRecentFile(p) {
  recentFiles = [p, ...recentFiles.filter((x) => x !== p)].slice(0, RECENT_MAX);
}

function openFromPalette(p) {
  noteRecentFile(p);
  return import('./editor.js').then((m) => m.openFile(p));
}

function firstSelectableIndex(from = 0) {
  const i = currentResults.findIndex((it, idx) => idx >= from && !it.info && !it.disabled);
  return i === -1 ? 0 : i;
}

function firstFileIndex() {
  const i = currentResults.findIndex((it) => it.path);
  return i === -1 ? firstSelectableIndex() : i;
}

function moveActive(delta) {
  const n = currentResults.length;
  if (!n) return;
  let i = activeIndex;
  for (let step = 0; step < n; step++) {
    i = (i + delta + n) % n;
    if (!currentResults[i].info) break;
  }
  activeIndex = i;
  renderList();
  notifyPickActive();
}

/** Enter/clique num item: abre arquivo, roda comando ou troca de modo. */
function activate(item) {
  if (!item || item.info || item.disabled) return;
  if (item.keepOpen) {
    item.run();
    return;
  }
  const action = quickOpenEnterAction(item.path ? 'files' : 'commands', item);
  if (!action) return;
  hideCommandPalette({ restoreFocus: false });
  if (action === 'run') runItem(item);
  else openFromPalette(item.path);
}

function runItem(item) {
  try {
    const out = item.run();
    if (out && typeof out.catch === 'function') out.catch((e) => toast(`Erro: ${e.message}`, 'error'));
  } catch (e) {
    toast(`Erro: ${e.message}`, 'error');
  }
}

function openFilesAsEntries() {
  return [...State.files.keys()].map((p) => ({
    name: p.split(/[\\/]/).pop(),
    path: p,
    relativePath: p,
  }));
}

/**
 * Lista de arquivos do workspace para o Quick Open. Cache por raiz com TTL de
 * 30s; varreduras simultâneas compartilham a mesma promise (sem corrida).
 */
function ensureWorkspaceFilesLoaded() {
  // Workspace com várias pastas: a chave do cache inclui todas as raízes.
  const multi = State.workspaceFolders?.length > 1;
  const root = multi ? foldersKey(State.workspaceFolders) : State.workspaceRoot;
  if (!root || !window.agzos.fs?.findFiles) return Promise.resolve(openFilesAsEntries());

  const fresh = cachedFiles && root === lastWorkspaceRoot && Date.now() - cachedAt < QUICK_OPEN_TTL_MS;
  if (fresh) return Promise.resolve(cachedFiles);
  if (inflightScan && inflightScan.root === root && inflightScan.gen === cacheGen) return inflightScan.promise;

  const gen = cacheGen;
  const opts = scanFresh ? { fresh: true } : undefined;
  scanFresh = false;
  const promise = (async () => {
    let files;
    try {
      files = multi
        ? await findFilesInFolders(State.workspaceFolders, QUICK_OPEN_MAX_FILES, opts)
        : await window.agzos.fs.findFiles(root, QUICK_OPEN_MAX_FILES, opts);
    } catch (err) {
      console.error('Falha ao varrer arquivos para Quick Open:', err);
      files = [];
    }
    if (!Array.isArray(files)) files = [];
    // Só grava no cache se ninguém invalidou nem trocou de raiz durante a varredura
    if (gen === cacheGen && (multi ? foldersKey(State.workspaceFolders) : State.workspaceRoot) === root) {
      cachedFiles = files;
      cachedAt = Date.now();
      lastWorkspaceRoot = root;
    }
    return files;
  })();
  inflightScan = { root, gen, promise };
  promise.finally(() => {
    if (inflightScan?.promise === promise) inflightScan = null;
  });
  return promise;
}

/** Quick Open em workspace com várias pastas: varre cada uma e junta (nome da pasta na frente). */
async function findFilesInFolders(folders, max, opts) {
  const per = Math.max(200, Math.ceil(max / folders.length));
  const perFolder = await Promise.all(folders.map(async (folder) => {
    try { return { folder, files: await window.agzos.fs.findFiles(folder.path, per, opts) }; } catch (err) {
      console.warn('[quick open] pasta do workspace', folder.path, err);
      return { folder, files: [] };
    }
  }));
  return mergeFolderFiles(perFolder, max);
}

/**
 * Pasta local aberta: monta a lista do Quick Open em segundo plano (ocioso), para o
 * primeiro Ctrl+P não esperar a varredura. Pasta remota fica para quando pedir.
 */
function prewarmQuickOpen() {
  const folders = State.workspaceFolders?.length ? State.workspaceFolders : [{ path: State.workspaceRoot }];
  if (!State.workspaceRoot || folders.some((f) => !f?.path || isRemotePath(f.path))) return;
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1000));
  idle(() => { ensureWorkspaceFilesLoaded().catch(() => {}); }, { timeout: 4000 });
}
if (typeof window !== 'undefined') window.addEventListener('agzos:workspace-changed', prewarmQuickOpen);

export function invalidateQuickOpenCache() {
  scanFresh = true;
  cachedFiles = null;
  cachedAt = 0;
  cacheGen++;
  inflightScan = null;
}

function renderList() {
  const list = document.getElementById('cmd-list');
  if (!list) return;
  list.innerHTML = '';

  if (currentResults.length === 0) {
    const li = document.createElement('li');
    li.className = 'cmd-item-info';
    li.textContent = currentMode === 'files' ? 'Nenhum arquivo encontrado.'
      : currentMode === 'pick' ? 'Nenhuma opção encontrada.' : 'Nenhum comando encontrado.';
    list.appendChild(li);
    return;
  }

  const iconTheme = State.settings?.iconTheme || 'lucide-color';

  currentResults.forEach((item, idx) => {
    const li = document.createElement('li');
    if (idx === activeIndex && !item.info) li.classList.add('active');

    if (item.info) {
      li.className = 'cmd-item-info';
      li.textContent = item.label;
      list.appendChild(li);
      return;
    }

    if (item.kind) {
      renderRichItem(li, item);
    } else if (currentMode === 'pick' && (item.icon || item.description || item.badge || item.disabled || item.buttons)) {
      renderPickItem(li, item);
      if (item.groupStart) li.dataset.group = item.groupStart;
    } else if (!item.path) {
      const label = document.createElement('span');
      label.textContent = item.label;
      const hint = document.createElement('span');
      hint.className = 'kbd-hint';
      hint.textContent = item.hint || '';
      li.appendChild(label);
      li.appendChild(hint);
    } else {
      li.classList.add('cmd-item-file');

      const iconEl = renderFileIcon(item.name, iconTheme);
      iconEl.style.marginRight = '8px';
      li.appendChild(iconEl);

      const infoWrap = document.createElement('div');
      infoWrap.className = 'cmd-file-info';

      const nameEl = document.createElement('span');
      nameEl.className = 'cmd-file-name';
      nameEl.textContent = item.name;

      const pathEl = document.createElement('span');
      pathEl.className = 'cmd-file-path';
      pathEl.textContent = item.relativePath;

      infoWrap.appendChild(nameEl);
      infoWrap.appendChild(pathEl);
      li.appendChild(infoWrap);
      if (item.groupStart) appendGroup(li, item.groupStart);
    }
    if (item.groupStart) li.classList.add('cmd-group-start');

    li.addEventListener('click', () => runPicked(item));
    li.addEventListener('mouseenter', () => {
      activeIndex = idx;
      updateActiveVisual(list, activeIndex);
    });

    list.appendChild(li);
  });

  // Garante scroll visível para o item ativo
  const activeEl = list.children[activeIndex];
  if (activeEl) {
    activeEl.scrollIntoView({ block: 'nearest' });
  }
}

function appendGroup(li, text) {
  const g = document.createElement('span');
  g.className = 'cmd-group';
  g.textContent = text;
  li.appendChild(g);
}

/** Atalhos, ajuda, símbolos e ações da barra: ícone, prefixo, rótulo, detalhe, atalho. */
function renderRichItem(li, item) {
  li.classList.add(`cmd-item-${item.kind}`);
  if (item.kind === 'help') li.classList.add('cmd-item-shortcut');
  if (item.icon) {
    const ic = document.createElement('span');
    ic.className = 'cmd-item-icon';
    ic.appendChild(lucideIcon(item.icon, { size: 14, strokeWidth: 1.8 }));
    li.appendChild(ic);
  }
  const label = document.createElement('span');
  label.className = 'cmd-item-label';
  label.textContent = item.label;
  li.appendChild(label);
  if (item.prefix) {
    const pre = document.createElement('span');
    pre.className = 'cmd-prefix';
    pre.textContent = item.prefix;
    li.appendChild(pre);
  }
  if (item.description) {
    const desc = document.createElement('span');
    desc.className = 'cmd-item-desc';
    desc.textContent = item.description;
    li.appendChild(desc);
  }
  const hint = document.createElement('span');
  hint.className = 'kbd-hint';
  hint.textContent = item.hint || '';
  li.appendChild(hint);
}

/** Item rico do seletor: ícone, rótulo, descrição, selo e estado desabilitado. */
function renderPickItem(li, item) {
  li.classList.add('cmd-item-pick');
  if (item.id) li.dataset.pickId = item.id;
  if (item.disabled) {
    li.classList.add('disabled');
    li.setAttribute('aria-disabled', 'true');
  }
  if (item.icon) {
    const ic = document.createElement('span');
    ic.className = 'cmd-pick-icon';
    ic.appendChild(lucideIcon(item.icon, { size: 15, strokeWidth: 1.8 }));
    li.appendChild(ic);
  }
  const label = document.createElement('span');
  label.className = 'cmd-pick-label';
  label.textContent = item.label;
  li.appendChild(label);
  if (item.description) {
    const desc = document.createElement('span');
    desc.className = 'cmd-pick-desc';
    desc.textContent = item.description;
    li.appendChild(desc);
  }
  const tail = document.createElement('span');
  tail.className = item.badge ? 'cmd-pick-badge' : 'kbd-hint';
  tail.textContent = item.badge || item.hint || '';
  li.appendChild(tail);
  for (const b of Array.isArray(item.buttons) ? item.buttons : []) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cmd-pick-btn';
    btn.dataset.pickButton = b.id || '';
    btn.title = b.title || '';
    btn.setAttribute('aria-label', b.title || b.id || '');
    btn.appendChild(lucideIcon(b.icon || 'circle', { size: 14, strokeWidth: 1.8 }));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (item.disabled || typeof b.run !== 'function') return;
      hideCommandPalette();
      b.run();
    });
    li.appendChild(btn);
  }
}

function updateActiveVisual(list, idx) {
  Array.from(list.children).forEach((child, i) => {
    child.classList.toggle('active', i === idx);
  });
}

/**
 * Os `limit` melhores arquivos para a consulta (já em minúsculas). Projetos grandes
 * têm dezenas de milhares de arquivos: minúsculas guardadas no próprio item (uma vez)
 * e só o que casa entra na ordenação.
 */
function rankFiles(files, q, limit) {
  const hits = [];
  for (const file of files) {
    const lc = file.__lc || (file.__lc = { name: file.name.toLowerCase(), rel: String(file.relativePath || file.name).toLowerCase() });
    const rel = fuzzyScoreLower(lc.rel, q);
    if (rel < 0) continue; // o nome é parte do caminho: sem casar no caminho, não casa no nome
    const score = Math.max(fuzzyScoreLower(lc.name, q) * 1.5, rel);
    hits.push({ file, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit).map((h) => h.file);
}

function fuzzyScoreLower(text, query) {
  let i = 0, j = 0, score = 0, lastMatch = -1;
  while (i < text.length && j < query.length) {
    if (text.charCodeAt(i) === query.charCodeAt(j)) {
      score += (lastMatch === i - 1) ? 3 : 1;
      lastMatch = i;
      j++;
    }
    i++;
  }
  return j === query.length ? score : -1;
}

function fuzzyScore(text, query) {
  if (!query) return 1;
  text = text.toLowerCase();
  let i = 0, j = 0, score = 0, lastMatch = -1;
  while (i < text.length && j < query.length) {
    if (text[i] === query[j]) {
      score += (lastMatch === i - 1) ? 3 : 1;
      lastMatch = i;
      j++;
    }
    i++;
  }
  return j === query.length ? score : -1;
}

/* --------------------------------------------------------------------------
   Ações de Comandos
   -------------------------------------------------------------------------- */
async function openFolder() {
  const p = await window.agzos.dialog.openFolder();
  if (p) {
    const mod = await import('./file-tree.js');
    await mod.openWorkspace(p);
    invalidateQuickOpenCache();
  }
}

async function openFileDialog() {
  const p = await window.agzos.dialog.openFile();
  if (p) {
    const mod = await import('./editor.js');
    await mod.openFile(p);
  }
}

export async function saveFileAs() {
  const editorMod = await import('./editor.js');
  const source = State.activePath;
  const untitled = editorMod.isUntitled(source);
  const defaultPath = !source || untitled
    ? (State.workspaceRoot ? `${State.workspaceRoot}/sem-titulo.txt` : 'sem-titulo.txt')
    : source;
  const targetPath = await window.agzos.dialog.saveFile(defaultPath);
  if (targetPath) {
    const editor = editorMod.getActiveEditor();
    if (editor) {
      await window.agzos.fs.writeFile(targetPath, editor.getValue());
      invalidateQuickOpenCache();
      // Arquivo sem título salvo: a aba "Sem título" dá lugar ao arquivo novo
      if (untitled) editorMod.discardFile(source);
      await editorMod.openFile(targetPath);
      toast('Arquivo salvo com sucesso.', 'success', 1500);
    }
  }
}

async function triggerEditorAction(actionId) {
  const editorMod = await import('./editor.js');
  const editor = editorMod.getActiveEditor();
  if (editor) {
    editor.focus();
    const action = editor.getAction(actionId);
    if (action) action.run();
  }
}

async function toggleWordWrap() {
  const curr = State.settings?.editor?.wordWrap || 'off';
  const next = curr === 'on' ? 'off' : 'on';
  State.settings.editor = State.settings.editor || {};
  State.settings.editor.wordWrap = next;
  await window.agzos.settings.save(State.settings);
  const editorMod = await import('./editor.js');
  editorMod.applyEditorSettings(State.settings);
  toast(`Quebra de linha: ${next.toUpperCase()}`, 'info', 1200);
}

async function zoomFont(delta) {
  const curr = State.settings?.fontSize || 14;
  const next = delta === 0 ? 14 : Math.max(8, Math.min(32, curr + delta));
  State.settings.fontSize = next;
  await window.agzos.settings.save(State.settings);
  const editorMod = await import('./editor.js');
  editorMod.applyFontSize(next);
  toast(`Tamanho da fonte: ${next}px`, 'info', 1000);
}

// Dock do Agzos IA (ai-dock.js expõe window.AgzosAiDock no boot)
const aiDock = () => window.AgzosAiDock || null;

function moveAiDock(position) {
  const dock = aiDock();
  if (!dock) return;
  dock.setPosition(position, { show: true });
  dock.focusInput();
}

function gitCommand(id) {
  return import('./git-panel.js').then((m) => m.runGitCommand(id));
}

function switchView(view) {
  const btn = document.querySelector(`.activity-btn[data-view="${view}"]`);
  if (btn) btn.click();
}

async function triggerAIAction(actionKey) {
  const editorMod = await import('./editor.js');
  const editor = editorMod.getActiveEditor();
  if (editor) {
    const action = editor.getAction(`agzos-ai.${actionKey}`);
    if (action) action.run();
  }
}

async function setTheme(theme) {
  const m = await import('./theme-manager.js');
  await m.setTheme(theme);
}

/** Tema de Cor…: lista navegável com prévia ao vivo; Enter confirma, Esc restaura. */
async function pickColorTheme() {
  const m = await import('./theme-manager.js');
  const Themes = window.AgzosThemes;
  const current = m.currentTheme().id;
  showPicker({
    title: 'Tema de cor (↑/↓ mostram a prévia, Enter aplica, Esc volta)',
    activeId: current,
    items: Themes.THEMES.map((t) => ({
      id: t.id,
      label: t.label,
      description: t.description || '',
      icon: t.mode === 'dark' ? 'moon' : 'sun',
      badge: t.id === current ? 'atual' : '',
      run: () => m.setTheme(t.id),
    })),
    onActive: (item) => m.previewTheme(item.id),
    onCancel: () => m.restorePreview(),
  });
}

async function toggleFollowSystem() {
  const m = await import('./theme-manager.js');
  const on = !m.getAppearance().followSystem;
  await m.setAppearance({ followSystem: on });
  toast(on ? 'Tema: seguindo o sistema' : 'Tema: não segue mais o sistema', 'info', 1500);
}

async function setPerf(mode) {
  document.body.classList.remove('perf-economy', 'perf-high');
  if (mode === 'economy') document.body.classList.add('perf-economy');
  if (mode === 'high') document.body.classList.add('perf-high');
  const statusEl = document.getElementById('status-perf');
  if (statusEl) statusEl.textContent = perfLabel(mode);
  State.settings.performanceMode = mode;
  await window.agzos.settings.save(State.settings);
}

async function setIconTheme(theme) {
  const { applyIconTheme } = await import('./icon-theme-apply.js');
  const id = await applyIconTheme(theme);
  const label = ICON_THEME_REGISTRY.find((t) => t.id === id)?.label || id;
  toast(`Tema de ícones: ${label}`, 'info', 1500);
}

/** "Preferências: Tema de Ícones…": prévia ao vivo ao navegar; Enter confirma, Esc restaura. */
function pickIconTheme() {
  const original = State.settings?.iconTheme || 'lucide-color';
  let previewed = original;
  const preview = (id) => {
    if (!id || id === previewed) return;
    previewed = id;
    import('./icon-theme-apply.js').then((m) => m.applyIconTheme(id, { persist: false }));
  };
  showPicker({
    title: 'Tema de ícones (setas pré-visualizam, Enter aplica, Esc cancela)',
    activeId: original,
    items: ICON_THEME_REGISTRY.map((t) => ({
      id: t.id,
      label: t.label,
      description: styleLabel(t.style),
      badge: t.id === original ? 'atual' : '',
      run: () => { previewed = t.id; return setIconTheme(t.id); },
    })),
    onActive: (item) => preview(item?.id),
    onCancel: () => {
      if (previewed === original) return;
      previewed = original;
      import('./icon-theme-apply.js').then((m) => m.applyIconTheme(original, { persist: false }));
    },
  });
}

async function importVSCodeDialog() {
  try {
    // IPC devolve { ok, imported: string[], path } ou { ok: false, reason, error?, path }
    const res = await window.agzos.settings.importVSCode();
    if (!res?.ok) {
      const why = res?.reason === 'parse_error' ? `erro ao ler ${res.path}: ${res.error || ''}` : 'settings.json do VS Code não encontrado';
      toast(`Importação não realizada: ${why}`, 'info', 4000);
      return;
    }
    // O main gravou no disco: recarrega para o próximo save não sobrescrever a importação
    Object.assign(State.settings, await window.agzos.settings.load());
    const mod = await import('./settings-modal.js');
    await mod.applySettingsLive();
    const n = res.imported?.length || 0;
    toast(n ? `Importadas ${n} configurações: ${res.imported.join(', ')}` : 'Nenhuma configuração compatível encontrada no VS Code.', n ? 'success' : 'info', 3500);
  } catch (e) {
    toast(`Erro na importação: ${e.message}`, 'error');
  }
}

export function showShortcutsModal() {
  const shortcuts = [
    { key: 'Ctrl + P', desc: 'Barra central: arquivos (> comandos, : linha, @ símbolo, % texto, ? ajuda)' },
    { key: 'Ctrl + Shift + P', desc: 'Command Palette: Todos os comandos e atalhos' },
    { key: 'Ctrl + ,', desc: 'Preferências: Abrir Configurações' },
    { key: 'Ctrl + F', desc: 'Editor: Localizar no arquivo ativo' },
    { key: 'Ctrl + H', desc: 'Editor: Substituir no arquivo ativo' },
    { key: 'Ctrl + G', desc: 'Barra central: Ir para Linha/Coluna (:)' },
    { key: 'Ctrl + Shift + O', desc: 'Barra central: Ir para Símbolo no Editor (@)' },
    { key: 'Shift + Alt + F', desc: 'Editor: Formatar documento' },
    { key: 'Alt + Z', desc: 'Editor: Alternar quebra de linha (Word Wrap)' },
    { key: 'Ctrl + N', desc: 'Arquivo: Novo arquivo de texto (sem título)' },
    { key: 'Ctrl + Shift + N', desc: 'Arquivo: Nova janela' },
    { key: 'Ctrl + O', desc: 'Arquivo: Abrir pasta' },
    { key: 'Ctrl + Shift + V', desc: 'Markdown: Abrir pré-visualização ao lado' },
    { key: 'Ctrl + S', desc: 'Arquivo: Salvar alterações' },
    { key: 'Ctrl + Shift + S', desc: 'Arquivo: Salvar como' },
    { key: 'Ctrl + W', desc: 'Arquivo: Fechar editor/aba ativa' },
    { key: 'Ctrl + \\', desc: 'Exibir: Dividir o editor para a direita' },
    { key: 'Ctrl + 1 / 2 / 3', desc: 'Exibir: Focar no 1º / 2º / 3º grupo de editores' },
    { key: 'Shift + Alt + 0', desc: 'Exibir: Inverter layout do editor (linhas ↔ colunas)' },
    { key: 'Ctrl + Shift + Q', desc: 'Exibir: Abrir Visualização…' },
    { key: 'Ctrl + K  Ctrl + W', desc: 'Arquivo: Fechar todos os editores' },
    { key: 'Ctrl + K  Ctrl + S', desc: 'Preferências: Atalhos de Teclado' },
    { key: "Ctrl + ` / Ctrl + '", desc: 'Exibir: Alternar Terminal Integrado' },
    { key: 'Ctrl + Shift + `', desc: 'Terminal: Novo terminal' },
    { key: 'Ctrl + Shift + 5', desc: 'Terminal: Dividir terminal' },
    { key: 'Ctrl + PageUp / PageDown', desc: 'Terminal: Terminal anterior / próximo (foco no terminal)' },
    { key: 'Ctrl + B', desc: 'Exibir: Alternar Barra Lateral' },
    { key: 'Ctrl + Shift + E', desc: 'Exibir: Focar no Explorer de Arquivos' },
    { key: 'Ctrl + Shift + F', desc: 'Exibir: Focar na Busca no Projeto' },
    { key: 'Ctrl + Shift + G', desc: 'Exibir: Focar no Controle de Versão (Git)' },
    { key: 'Ctrl + Shift + X', desc: 'Exibir: Abrir Módulos Agzos' },
    { key: 'Ctrl + Shift + A', desc: 'Agzos IA: Abrir e focar no Chat de IA' },
    { key: 'Ctrl + = / -', desc: 'Zoom: Aumentar / diminuir tamanho da fonte' },
    { key: 'Ctrl + Shift + B', desc: 'Terminal: Executar tarefa de build (npm run build)' },
    { key: 'F11', desc: 'Exibir: Tela cheia' },
    { key: 'Alt', desc: 'Barra de menus: focar (Alt + letra sublinhada abre o menu)' },
    { key: 'Ctrl + Shift + I', desc: 'Ajuda: Ferramentas de desenvolvedor' },
    { key: 'Ctrl + Q', desc: 'Arquivo: Sair' },
  ];

  let modalEl = document.getElementById('shortcuts-modal-overlay');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'shortcuts-modal-overlay';
    modalEl.className = 'overlay';
    document.body.appendChild(modalEl);
  }

  modalEl.innerHTML = `
    <div class="cmd-palette" style="width: 550px; padding: 18px 24px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; border-bottom:1px solid var(--line); padding-bottom:10px;">
        <h3 style="margin:0; font-size:16px;">Atalhos de Teclado</h3>
        <button id="btn-close-shortcuts" class="icon-btn" style="cursor:pointer; font-size:16px; background:none; border:none; color:var(--fg-mute);">✕</button>
      </div>
      <div style="max-height:60vh; overflow-y:auto; display:flex; flex-direction:column; gap:8px;">
        ${shortcuts.map((s) => `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 8px; border-bottom:1px solid var(--line-2);">
            <span style="font-size:13px; color:var(--fg);">${s.desc}</span>
            <kbd style="background:var(--bg-soft2); border:1px solid var(--line); border-radius:4px; padding:2px 8px; font-size:11px; font-family:monospace; color:var(--fg-dim);">${s.key}</kbd>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  modalEl.hidden = false;
  const closeBtn = document.getElementById('btn-close-shortcuts');
  if (closeBtn) closeBtn.onclick = () => { modalEl.hidden = true; };
  modalEl.onclick = (e) => { if (e.target === modalEl) modalEl.hidden = true; };
}

// Sobre: modal no tema escolhido (about-modal.js).
function showAbout() {
  return import('./about-modal.js').then((m) => m.showAbout());
}

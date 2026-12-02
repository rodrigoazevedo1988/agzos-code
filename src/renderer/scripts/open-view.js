/**
 * Exibir › Abrir Visualização… — seletor rápido com todas as visualizações do
 * app (registro em view-registry.js). Aqui ficam as visualizações nativas;
 * outros recursos registram as suas com registerView() (ex.: o depurador).
 */

import { registerView, viewPickerItems } from './view-registry.js';
import { runCommand, showPicker } from './command-palette.js';
import { listModules, openModule } from './modules-hub.js';

let registered = false;

const cmd = (id, ...args) => () => runCommand(id, ...args);

/** Visualizações nativas do Agzos Code. */
export function registerBuiltinViews() {
  if (registered) return;
  registered = true;
  const views = [
    // Barra lateral
    { id: 'workbench.explorer', label: 'Explorer', group: 'sidebar', icon: 'files', hint: 'Ctrl+Shift+E', order: 10, open: cmd('view.focusExplorer') },
    { id: 'workbench.search', label: 'Busca', group: 'sidebar', icon: 'search', hint: 'Ctrl+Shift+F', order: 20, open: cmd('search.findInFiles') },
    { id: 'workbench.scm', label: 'Controle do Código-Fonte (Git)', group: 'sidebar', icon: 'git-branch', hint: 'Ctrl+Shift+G', order: 30, open: cmd('view.focusGit') },
    { id: 'workbench.modules', label: 'Módulos Agzos', group: 'sidebar', icon: 'blocks', hint: 'Ctrl+Shift+X', order: 40, open: cmd('view.focusModules') },
    { id: 'workbench.ai', label: 'Agzos IA', group: 'sidebar', icon: 'sparkles', hint: 'Ctrl+Shift+A', order: 50, open: cmd('view.focusAI') },
    // Painel
    { id: 'panel.terminal', label: 'Terminal', group: 'panel', icon: 'square-terminal', hint: 'Ctrl+`', order: 10, open: cmd('view.showTerminal') },
    { id: 'panel.ports', label: 'Portas', group: 'panel', icon: 'radio-tower', order: 20, open: cmd('ports.refresh') },
    { id: 'panel.output', label: 'Saída (Output)', group: 'panel', icon: 'scroll-text', order: 30, open: cmd('view.output') },
    { id: 'panel.problems', label: 'Problemas', group: 'panel', icon: 'circle-alert', order: 40, open: cmd('view.problems') },
    // Editor
    { id: 'editor.settings', label: 'Configurações', group: 'editor', icon: 'settings', hint: 'Ctrl+,', order: 10, open: cmd('pref.settings') },
    { id: 'editor.shortcuts', label: 'Atalhos de Teclado', group: 'editor', icon: 'keyboard', hint: 'Ctrl+K Ctrl+S', order: 20, open: cmd('pref.shortcuts') },
    { id: 'editor.welcome', label: 'Boas-vindas', group: 'editor', icon: 'house', order: 30, open: cmd('help.welcome') },
    { id: 'editor.timeline', label: 'Linha do Tempo do Arquivo', group: 'editor', icon: 'file-clock', hint: 'Ctrl+Alt+H', order: 40, open: cmd('history.timeline') },
  ];
  for (const v of views) registerView(v);
}

/** Módulos do hub entram no seletor sob "Módulos Agzos" (lidos na hora de abrir). */
function syncModuleViews() {
  for (const m of listModules()) {
    if (m.comingSoon || typeof m.open !== 'function') continue;
    registerView({
      id: `module.${m.id}`,
      label: m.label,
      group: 'modules',
      icon: m.icon || 'blocks',
      open: () => openModule(m.id),
    });
  }
}

/** Abre o seletor "Abrir Visualização…". */
export function showOpenViewPicker() {
  registerBuiltinViews();
  syncModuleViews();
  showPicker({
    placeholder: 'Abrir visualização (digite para buscar)…',
    items: viewPickerItems(),
  });
}

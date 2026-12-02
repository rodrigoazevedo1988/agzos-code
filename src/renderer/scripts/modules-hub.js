/**
 * Hub "Módulos Agzos" (activity bar, Ctrl+Shift+X): lista de cards dos módulos
 * nativos. Cada módulo se registra com registerModule(); clicar no card chama
 * open(container), que monta a view do módulo dentro do painel, com "← Módulos" no topo.
 *
 * API:
 *   registerModule({ id, label, icon, description, comingSoon = false, open(container) })
 *   openModule(id) → boolean · showModulesHub() · listModules()
 */

import { lucideIcon } from './lucide.js';

const State = window.AgzosState;

// Ordem fixa dos cards; módulos desconhecidos vêm depois, na ordem de registro.
const ORDER = ['broom', 'envVault', 'snippets', 'sandbox', 'gitSlider'];

const modules = new Map(); // id → def
let currentId = null; // módulo aberto (null = lista de cards)
let showView = () => {}; // troca a sidebar para a view "modules" (injetado pelo app.js)

const host = () => document.getElementById('panel-modules');

export function registerModule(def) {
  if (!def || typeof def.id !== 'string' || !def.id) throw new Error('registerModule: id obrigatório');
  modules.set(def.id, {
    label: def.id,
    icon: 'blocks',
    description: '',
    comingSoon: false,
    open: null,
    ...def,
  });
  if (currentId === null) renderHub();
}

/** Módulos registrados (cópias), na ordem de registro — usado por "Abrir Visualização…". */
export function listModules() {
  return [...modules.entries()].map(([id, def]) => ({ ...def, id }));
}

/** Abre a view de um módulo no painel. Card "Em breve" ou id desconhecido → false. */
export function openModule(id) {
  const def = modules.get(id);
  if (!def || def.comingSoon || typeof def.open !== 'function') return false;
  showView();
  const el = host();
  if (!el) return false;
  currentId = id;
  el.replaceChildren();

  const header = document.createElement('div');
  header.className = 'modules-header';
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'modules-back';
  back.textContent = '← Módulos';
  back.title = 'Voltar para a lista de módulos';
  back.addEventListener('click', () => showModulesHub());
  const title = document.createElement('span');
  title.className = 'modules-header-title';
  title.textContent = def.label;
  header.append(back, title);

  const view = document.createElement('div');
  view.className = 'module-view';
  view.dataset.module = id;
  el.append(header, view);
  try {
    def.open(view);
  } catch (err) {
    console.error(`[módulos] falha ao abrir ${id}:`, err);
    view.textContent = `Não foi possível abrir ${def.label}: ${err.message}`;
  }
  return true;
}

/** Módulos registrados, na ordem dos cards (para o modal expandido, modules-gallery.js). */
export function listModules() {
  return sortedModules();
}

/** true se o módulo não foi desabilitado em settings.modules. */
export function isModuleEnabled(id) {
  return isEnabled(id);
}

/** Volta para a lista de cards (e mostra o painel do hub). */
export function showModulesHub() {
  showView();
  currentId = null;
  renderHub();
}

function isEnabled(id) {
  const cfg = State.settings?.modules?.[id];
  return !cfg || cfg.enabled !== false;
}

function sortedModules() {
  const rank = (id) => {
    const i = ORDER.indexOf(id);
    return i === -1 ? ORDER.length : i;
  };
  return [...modules.values()]
    .map((def, i) => ({ def, i }))
    .sort((a, b) => (rank(a.def.id) - rank(b.def.id)) || (a.i - b.i))
    .map(({ def }) => def);
}

function renderHub() {
  const el = host();
  if (!el || currentId !== null) return;
  el.replaceChildren();

  const intro = document.createElement('p');
  intro.className = 'modules-intro';
  intro.textContent = 'Utilidades nativas do Agzos Code, sem extensões.';
  el.appendChild(intro);

  const list = document.createElement('div');
  list.className = 'modules-list';
  for (const def of sortedModules()) list.appendChild(buildCard(def));
  el.appendChild(list);
}

function buildCard(def) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'module-card';
  card.dataset.module = def.id;
  if (def.comingSoon) {
    card.classList.add('coming-soon');
    card.setAttribute('aria-disabled', 'true');
  }

  const icon = document.createElement('span');
  icon.className = 'module-card-icon';
  icon.appendChild(lucideIcon(def.icon || 'blocks', { size: 20, strokeWidth: 1.8 }));

  const body = document.createElement('span');
  body.className = 'module-card-body';
  const name = document.createElement('span');
  name.className = 'module-card-name';
  name.textContent = def.label;
  const desc = document.createElement('span');
  desc.className = 'module-card-desc';
  desc.textContent = def.description || '';
  body.append(name, desc);

  const status = document.createElement('span');
  status.className = 'module-card-status';
  if (def.comingSoon) {
    status.textContent = 'Em breve';
  } else if (isEnabled(def.id)) {
    status.textContent = 'Habilitado';
    status.classList.add('on');
  } else {
    status.textContent = 'Desabilitado';
    status.classList.add('off');
  }

  card.append(icon, body, status);
  card.addEventListener('click', () => {
    if (def.comingSoon) return;
    openModule(def.id);
  });
  return card;
}

/** Chamado pelo app.js no boot. */
export function setupModulesHub({ switchSidebarView } = {}) {
  if (typeof switchSidebarView === 'function') showView = () => switchSidebarView('modules');
  // Snippets: card ativo registrado por snippets.js (setupSnippets).
  registerModule({
    id: 'sandbox',
    label: 'Sandbox de Componentes',
    icon: 'layout-template',
    description: 'Pré-visualize componentes React/Next isolados.',
    comingSoon: true,
  });
  // Estado habilitado/desabilitado muda nas Configurações (settings-modal.js).
  window.addEventListener('agzos:modules-settings', () => renderHub());
  renderHub();
  setupExpandButton();
}

/**
 * Botão "Expandir" no cabeçalho da lateral: abre o modal grande dos módulos.
 * Só aparece com o painel do hub visível (segue o atributo hidden do #panel-modules,
 * que o switchSidebarView do app.js controla).
 */
function setupExpandButton() {
  const header = document.querySelector('#sidebar .sidebar-header');
  const panel = host();
  if (!header || !panel || document.getElementById('modules-actions')) return;
  const actions = document.createElement('div');
  actions.className = 'sidebar-actions';
  actions.id = 'modules-actions';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'icon-btn';
  btn.id = 'btn-modules-expand';
  btn.title = 'Expandir Módulos Agzos';
  btn.setAttribute('aria-label', 'Expandir Módulos Agzos');
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.appendChild(lucideIcon('maximize-2', { size: 15 }));
  btn.addEventListener('click', () => import('./modules-gallery.js').then((m) => m.openModulesGallery({ select: currentId })));
  actions.appendChild(btn);
  header.appendChild(actions);
  const sync = () => { actions.hidden = panel.hidden; };
  new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  sync();
}

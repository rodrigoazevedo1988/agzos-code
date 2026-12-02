/**
 * Registro de visualizações — puro (sem DOM), testável em Node.
 *
 * Alimenta "Exibir › Abrir Visualização…": cada recurso do app registra as suas
 * visualizações e o seletor lista todas, agrupadas.
 *
 *   import { registerView } from './view-registry.js';
 *   const off = registerView({
 *     id: 'debug.run',            // único; registrar de novo substitui
 *     label: 'Executar e Depurar',
 *     group: 'sidebar',           // 'sidebar' | 'panel' | 'editor' | 'modules' | grupo registrado
 *     icon: 'bug',                // nome do ícone Lucide (opcional)
 *     hint: 'Ctrl+Shift+D',       // atalho mostrado à direita (opcional)
 *     order: 50,                  // ordem dentro do grupo (opcional; depois vem o rótulo)
 *     keywords: 'debug depurar',  // termos extras da busca (opcional)
 *     when: () => true,           // some do seletor quando devolve false (opcional)
 *     open: () => { … },          // abre/foca a visualização
 *   });
 *   off(); // remove
 *
 *   registerGroup({ id: 'debug', label: 'Depuração', order: 15 }) cria um grupo novo.
 */

const DEFAULT_GROUPS = [
  { id: 'sidebar', label: 'Barra Lateral', order: 10 },
  { id: 'panel', label: 'Painel', order: 20 },
  { id: 'editor', label: 'Editor', order: 30 },
  { id: 'modules', label: 'Módulos Agzos', order: 40 },
  { id: 'other', label: 'Outras', order: 90 },
];

export function createViewRegistry() {
  const groups = new Map(DEFAULT_GROUPS.map((g) => [g.id, { ...g }]));
  const views = new Map();
  let seq = 0;

  function registerGroup(def) {
    if (!def || typeof def.id !== 'string' || !def.id) throw new Error('registerGroup: id obrigatório');
    groups.set(def.id, { order: 50, label: def.id, ...groups.get(def.id), ...def });
  }

  function registerView(def) {
    if (!def || typeof def.id !== 'string' || !def.id) throw new Error('registerView: id obrigatório');
    if (typeof def.label !== 'string' || !def.label) throw new Error('registerView: label obrigatório');
    if (typeof def.open !== 'function') throw new Error('registerView: open() obrigatório');
    const prev = views.get(def.id);
    const entry = { order: 100, ...def, seq: prev ? prev.seq : seq++ };
    views.set(def.id, entry);
    return () => { if (views.get(def.id) === entry) views.delete(def.id); };
  }

  const groupOf = (v) => (groups.has(v.group) ? v.group : 'other');

  function listViews() {
    return [...views.values()]
      .map((v) => ({ ...v, group: groupOf(v) }))
      .sort((a, b) => (groups.get(a.group).order - groups.get(b.group).order)
        || (a.order - b.order)
        || (a.seq - b.seq));
  }

  function openView(id) {
    const v = views.get(id);
    if (!v) return false;
    v.open();
    return true;
  }

  /** Itens para o showPicker da paleta (com o nome do grupo no primeiro de cada). */
  function pickerItems() {
    const items = [];
    let lastGroup = null;
    for (const v of listViews()) {
      try { if (typeof v.when === 'function' && !v.when()) continue; } catch { continue; }
      const groupLabel = groups.get(v.group).label;
      items.push({
        id: v.id,
        label: v.label,
        description: groupLabel,
        ...(v.icon ? { icon: v.icon } : {}),
        ...(v.hint ? { hint: v.hint } : {}),
        ...(v.keywords ? { keywords: v.keywords } : {}),
        ...(v.group !== lastGroup ? { groupStart: groupLabel } : {}),
        run: () => v.open(),
      });
      lastGroup = v.group;
    }
    return items;
  }

  return { registerGroup, registerView, listViews, openView, pickerItems };
}

// Registro do app (singleton)
const app = createViewRegistry();
export const registerView = app.registerView;
export const registerGroup = app.registerGroup;
export const listViews = app.listViews;
export const openView = app.openView;
export const viewPickerItems = app.pickerItems;

// Acesso sem import (ex.: debug.js): window.AgzosViews.registerView({ id, label, group, icon, open })
if (typeof window !== 'undefined') {
  window.AgzosViews = { registerView, registerGroup, listViews, openView };
}

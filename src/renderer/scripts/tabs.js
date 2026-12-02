/**
 * Tabs — abas de arquivos abertos, uma faixa por grupo de editor.
 * Arrastar uma aba move para outro grupo (Ctrl/Alt: copia) ou, solta na borda
 * de um grupo, divide o editor (editor-groups.js trata o soltar).
 */

import { openFile, closeTab, closeAllTabs } from './editor.js';
import { renderTabIcon } from './icon-theme.js';
import { getGroups, focusedGroup, TAB_MIME } from './editor-groups.js';

export { closeTab, closeAllTabs };

const State = window.AgzosState;

export function renderTabs() {
  const groups = getGroups();
  if (!groups.length) return;
  for (const g of groups) renderGroupTabs(g);
}

function renderGroupTabs(group) {
  const host = group.tabsEl;
  if (!host) return;
  host.replaceChildren();
  for (const path of group.tabs) {
    const file = State.files.get(path);
    if (!file) continue;
    const tab = document.createElement('div');
    tab.className = 'tab' + (file.dirty ? ' dirty' : '') + (group.active === path ? ' active' : '');
    tab.dataset.path = path;
    tab.dataset.group = String(group.id);
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(group.active === path));
    tab.draggable = true;

    const icon = renderTabIcon(basename(path), State.settings?.iconTheme);
    tab.appendChild(icon);

    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = basename(path);
    label.title = path;
    tab.appendChild(label);

    const close = document.createElement('span');
    close.className = 'close';
    close.textContent = '×';
    close.title = 'Fechar';
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      closeTab(path, { groupId: group.id });
    });
    tab.appendChild(close);

    tab.addEventListener('click', () => {
      if (!(focusedGroup() === group && group.active === path && State.activePath === path)) openFile(path, { groupId: group.id });
    });

    tab.addEventListener('mousedown', (e) => {
      if (e.button === 1) { // middle click
        e.preventDefault();
        closeTab(path, { groupId: group.id });
      }
    });

    tab.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData(TAB_MIME, JSON.stringify({ path, group: group.id }));
      e.dataTransfer.effectAllowed = 'copyMove';
      tab.classList.add('dragging');
      document.body.classList.add('eg-dragging-tab');
    });
    tab.addEventListener('dragend', () => {
      tab.classList.remove('dragging');
      document.body.classList.remove('eg-dragging-tab');
    });

    host.appendChild(tab);
  }
  group.el?.classList.toggle('is-empty', group.tabs.length === 0);
}

export function focusTab(filePath) {
  renderTabs();
  const host = focusedGroup()?.tabsEl || document;
  const el = host.querySelector(`.tab[data-path="${cssEscape(filePath)}"]`);
  if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function basename(p) {
  if (!p) return '';
  if (p.startsWith('untitled:')) return p.slice('untitled:'.length);
  return p.split(/[\\/]/).filter(Boolean).pop() || p;
}
function cssEscape(s) { return s.replace(/[\\"]/g, '\\$&'); }

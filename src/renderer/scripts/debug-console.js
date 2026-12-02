/**
 * Console de Depuração — aba do painel inferior (ao lado de TERMINAL/PORTAS/OUTPUT/PROBLEMAS).
 *
 *  - Saída do programa (stdout/stderr, console.*, logpoints) e mensagens da sessão
 *  - REPL: avalia no frame pausado (ou no escopo global com o programa rodando)
 *  - Autocompletar simples (Tab / Ctrl+Espaço), histórico (↑/↓), objetos expansíveis
 * A aba e o painel são montados aqui (sem mexer no index.html). Só textContent.
 */

import { lucideIcon } from './lucide.js';
import { evaluate, completions, isActive, getDebugState } from './debug.js';
import { variableNode } from './debug-view.js';

const MAX_ENTRIES = 5000;
const HISTORY_MAX = 100;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export function setupDebugConsole() {
  const strip = document.querySelector('#bottom-panel .bottom-tab-strip');
  const contentHost = document.querySelector('#bottom-panel .bottom-content');
  if (!strip || !contentHost) return { append() {}, startSession() {}, endSession() {}, focus() {} };

  /* Aba */
  const tab = el('button', 'bottom-tab', 'CONSOLE DE DEPURAÇÃO');
  tab.dataset.tab = 'debug-console';
  tab.setAttribute('role', 'tab');
  tab.setAttribute('aria-selected', 'false');
  const problems = strip.querySelector('.bottom-tab[data-tab="problems"]');
  if (problems?.nextSibling) strip.insertBefore(tab, problems.nextSibling); else strip.append(tab);
  tab.addEventListener('click', () => import('./terminal.js').then((m) => m.selectBottomTab('debug-console')));

  /* Ações da aba (limpar) */
  const actions = el('div', 'panel-actions');
  actions.dataset.for = 'debug-console';
  const clearBtn = el('button', 'icon-btn');
  clearBtn.type = 'button';
  clearBtn.id = 'btn-debug-console-clear';
  clearBtn.title = 'Limpar Console';
  clearBtn.setAttribute('aria-label', 'Limpar Console de Depuração');
  clearBtn.append(lucideIcon('ban', { size: 16, strokeWidth: 1.8 }));
  actions.append(clearBtn, Object.assign(el('span', 'panel-actions-sep'), { ariaHidden: 'true' }));
  const spacer = document.querySelector('#bottom-panel .bottom-spacer');
  spacer?.after(actions);

  /* Painel */
  const pane = el('div', 'bottom-pane');
  pane.id = 'pane-debug-console';
  const out = el('div', 'dc-output');
  out.id = 'debug-console-output';
  out.setAttribute('role', 'log');
  out.setAttribute('aria-live', 'polite');
  out.append(el('div', 'dc-line dc-info', 'O Console de Depuração mostra a saída do programa. Com a depuração ativa, digite expressões abaixo.'));
  const inputRow = el('div', 'dc-input-row');
  const prompt = el('span', 'dc-prompt');
  prompt.append(lucideIcon('chevron-right', { size: 14, strokeWidth: 2 }));
  const input = el('textarea', 'dc-input');
  input.id = 'debug-console-input';
  input.rows = 1;
  input.spellcheck = false;
  input.placeholder = 'Avaliar expressão (Enter). Shift+Enter: nova linha. Tab: completar.';
  input.setAttribute('aria-label', 'Expressão para avaliar no Console de Depuração');
  const suggest = el('ul', 'dc-suggest');
  suggest.setAttribute('role', 'listbox');
  suggest.hidden = true;
  inputRow.append(prompt, input, suggest);
  pane.append(out, inputRow);
  contentHost.append(pane);

  /* Saída */
  let stickToBottom = true;
  out.addEventListener('scroll', () => { stickToBottom = out.scrollTop + out.clientHeight >= out.scrollHeight - 8; });
  let lastLine = null; // continua a linha parcial (texto sem \n)
  function trim() {
    while (out.childElementCount > MAX_ENTRIES) out.firstElementChild.remove();
  }
  function scroll() {
    if (stickToBottom) out.scrollTop = out.scrollHeight;
  }

  function append({ category = 'stdout', text = '' }) {
    if (!text) return;
    const cls = { stdout: 'dc-stdout', stderr: 'dc-stderr', console: 'dc-stdout', info: 'dc-info', error: 'dc-stderr' }[category] || 'dc-stdout';
    let rest = String(text);
    while (rest) {
      const nl = rest.indexOf('\n');
      const piece = nl >= 0 ? rest.slice(0, nl) : rest;
      if (lastLine && lastLine.dataset.cls === cls) {
        lastLine.textContent += piece;
      } else if (piece || nl >= 0) {
        const line = el('div', `dc-line ${cls}`, piece);
        line.dataset.cls = cls;
        out.append(line);
        lastLine = line;
      }
      if (nl >= 0) { lastLine = null; rest = rest.slice(nl + 1); } else rest = '';
    }
    trim();
    scroll();
  }

  function appendNode(node) {
    lastLine = null;
    out.append(node);
    trim();
    scroll();
  }

  function startSession(ev) {
    lastLine = null;
    const sep = el('div', 'dc-line dc-session', `${ev.noDebug ? 'Executando' : 'Depurando'}: ${ev.name}`);
    appendNode(sep);
  }

  function endSession() { lastLine = null; }

  clearBtn.addEventListener('click', () => { out.textContent = ''; lastLine = null; });

  /* REPL */
  const history = [];
  let histIndex = -1;
  let draft = '';

  async function submit() {
    const expr = input.value;
    if (!expr.trim()) return;
    hideSuggest();
    history.push(expr);
    if (history.length > HISTORY_MAX) history.shift();
    histIndex = -1;
    input.value = '';
    autosize();
    const echo = el('div', 'dc-line dc-echo');
    echo.append(el('span', 'dc-echo-mark', '› '), document.createTextNode(expr));
    appendNode(echo);
    if (!isActive() || getDebugState().session?.noDebug) {
      append({ category: 'stderr', text: 'Nenhuma sessão de depuração ativa: inicie com F5 para avaliar expressões.\n' });
      return;
    }
    try {
      const r = await evaluate(expr, 'repl');
      if (r?.error) { append({ category: 'stderr', text: `${r.error}\n` }); return; }
      const node = variableNode({ ...r.result, name: '' });
      node.classList.add('dc-result');
      appendNode(node);
    } catch (e) {
      append({ category: 'stderr', text: `${String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}\n` });
    }
  }

  function autosize() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(120, input.scrollHeight)}px`;
  }

  /* Autocompletar */
  let items = [];
  let active = 0;
  function hideSuggest() { suggest.hidden = true; items = []; }
  function renderSuggest() {
    suggest.textContent = '';
    items.forEach((it, i) => {
      const li = el('li', `dc-suggest-item${i === active ? ' active' : ''}`, it.label);
      li.setAttribute('role', 'option');
      li.addEventListener('mousedown', (e) => { e.preventDefault(); accept(i); });
      suggest.append(li);
    });
    suggest.hidden = !items.length;
    suggest.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }
  function accept(i = active) {
    const it = items[i];
    if (!it) return;
    const pos = input.selectionStart;
    input.value = input.value.slice(0, pos) + it.insert + input.value.slice(pos);
    input.selectionStart = input.selectionEnd = pos + it.insert.length;
    hideSuggest();
    input.focus();
  }
  async function complete() {
    const text = input.value.slice(0, input.selectionStart);
    items = await completions(text);
    active = 0;
    if (items.length === 1) { accept(0); return; }
    renderSuggest();
  }

  input.addEventListener('keydown', (e) => {
    if (!suggest.hidden) {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % items.length; renderSuggest(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % items.length; renderSuggest(); return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); accept(); return; }
      if (e.key === 'Escape') { e.preventDefault(); hideSuggest(); return; }
    }
    if (e.key === 'Tab' || (e.key === ' ' && e.ctrlKey)) { e.preventDefault(); complete(); return; }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); return; }
    if (e.key === 'ArrowUp' && !input.value.slice(0, input.selectionStart).includes('\n') && history.length) {
      e.preventDefault();
      if (histIndex === -1) { draft = input.value; histIndex = history.length; }
      histIndex = Math.max(0, histIndex - 1);
      input.value = history[histIndex];
      autosize();
      return;
    }
    if (e.key === 'ArrowDown' && histIndex >= 0 && !input.value.slice(input.selectionEnd).includes('\n')) {
      e.preventDefault();
      histIndex += 1;
      if (histIndex >= history.length) { histIndex = -1; input.value = draft; } else input.value = history[histIndex];
      autosize();
    }
  });
  input.addEventListener('input', () => {
    autosize();
    if (!suggest.hidden) {
      if (/[\w$.]$/.test(input.value.slice(0, input.selectionStart))) complete(); else hideSuggest();
    } else if (input.value.slice(0, input.selectionStart).endsWith('.') && isActive()) complete();
  });
  input.addEventListener('blur', () => setTimeout(hideSuggest, 150));
  pane.addEventListener('mouseup', () => {
    if (!window.getSelection()?.toString()) input.focus();
  });

  return {
    append,
    startSession,
    endSession,
    focus: () => setTimeout(() => input.focus(), 30),
  };
}

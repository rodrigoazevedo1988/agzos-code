/**
 * Visualização "Executar e Depurar" (barra lateral), barra flutuante de controles e
 * item da barra de status. Tudo é montado aqui (sem mexer no index.html):
 *  - botão na barra de atividades (data-view="debug")
 *  - #panel-debug dentro de #sidebar-content (some quando outra visualização abre)
 *  - #debug-toolbar sobre a área do editor durante a sessão
 * Sem innerHTML com dados do programa: só textContent.
 */

import { lucideIcon } from './lucide.js';
import {
  getDebugState, onDebugChange, isActive, isPaused, breakpoints, startDebugging, stopDebugging, restartDebugging,
  command, selectFrame, loadVariables, addWatch, removeWatch, watchResults, setExceptionMode, selectConfiguration,
  pickConfiguration, openConfigurations, addConfiguration, editBreakpoint, refreshConfigs,
} from './debug.js';
import { describeBreakpoint, breakpointKind, pauseReasonLabel } from './debug-model.js';

const State = window.AgzosState;
const OTHER_PANELS = ['file-tree', 'empty-explorer', 'panel-search', 'panel-git', 'panel-modules', 'panel-ai'];

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function iconBtn(icon, title, onClick, cls = '') {
  const b = el('button', `icon-btn debug-icon-btn ${cls}`.trim());
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  b.append(lucideIcon(icon, { size: 15, strokeWidth: 1.8 }));
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(e); });
  return b;
}

const baseName = (p) => String(p || '').split(/[\\/]/).pop();

/* -------------------------------------------------------------------------- */
/*  Árvore de variáveis (também usada no Console de Depuração)                 */
/* -------------------------------------------------------------------------- */
/**
 * Linha expansível de variável. v: { name, value, type, objectId, expandable }.
 * load(objectId) → Promise<variáveis>. depth limita a recursão visual.
 */
export function variableNode(v, { load = loadVariables, depth = 0, open = false } = {}) {
  const row = el('div', 'dbg-var');
  row.style.setProperty('--depth', depth);
  const head = el('div', 'dbg-var-head');
  head.tabIndex = 0;
  const twist = el('span', 'dbg-twist');
  if (v.expandable) twist.append(lucideIcon('chevron-right', { size: 12, strokeWidth: 2 }));
  head.append(twist);
  if (v.name !== '') {
    head.append(el('span', 'dbg-var-name', v.name));
    if (v.value !== '') head.append(el('span', 'dbg-var-colon', ': '));
  }
  head.append(el('span', `dbg-var-value dbg-type-${v.type || 'unknown'}`, v.value));
  head.title = `${v.name ? `${v.name}: ` : ''}${v.value}`;
  row.append(head);
  if (!v.expandable) return row;
  row.classList.add('expandable');
  const kids = el('div', 'dbg-var-children');
  kids.hidden = true;
  row.append(kids);
  let loaded = false;
  const toggle = async () => {
    const opening = kids.hidden;
    kids.hidden = !opening;
    row.classList.toggle('open', opening);
    head.setAttribute('aria-expanded', String(opening));
    if (opening && !loaded) {
      loaded = true;
      kids.append(el('div', 'dbg-muted', 'Carregando…'));
      try {
        const list = await load(v.objectId);
        kids.textContent = '';
        if (!list.length) kids.append(el('div', 'dbg-muted dbg-indent', '(vazio)'));
        for (const c of list) kids.append(variableNode(c, { load, depth: depth + 1 }));
      } catch (e) {
        kids.textContent = '';
        kids.append(el('div', 'dbg-muted dbg-indent', `Indisponível: ${String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`));
        loaded = false;
      }
    }
  };
  head.setAttribute('aria-expanded', 'false');
  head.addEventListener('click', toggle);
  head.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ' || (e.key === 'ArrowRight' && kids.hidden) || (e.key === 'ArrowLeft' && !kids.hidden)) {
      e.preventDefault();
      toggle();
    }
  });
  if (open) toggle();
  return row;
}

/* -------------------------------------------------------------------------- */
/*  Seções                                                                     */
/* -------------------------------------------------------------------------- */
function section(id, title, { actions = [], open = true } = {}) {
  const sec = el('section', 'dbg-section');
  sec.dataset.section = id;
  const head = el('div', 'dbg-section-head');
  const toggle = el('button', 'dbg-section-toggle');
  toggle.type = 'button';
  toggle.append(lucideIcon('chevron-right', { size: 14, strokeWidth: 2 }), el('span', 'dbg-section-title', title));
  toggle.setAttribute('aria-expanded', String(open));
  head.append(toggle);
  const acts = el('div', 'dbg-section-actions');
  for (const a of actions) acts.append(a);
  head.append(acts);
  const body = el('div', 'dbg-section-body');
  sec.append(head, body);
  sec.classList.toggle('collapsed', !open);
  toggle.addEventListener('click', () => {
    const c = !sec.classList.contains('collapsed');
    sec.classList.toggle('collapsed', c);
    toggle.setAttribute('aria-expanded', String(!c));
  });
  return { sec, body };
}

export function setupDebugView() {
  const content = document.getElementById('sidebar-content');
  if (!content) return { show() {} };

  /* Botão na barra de atividades */
  const bar = document.getElementById('activitybar');
  const btn = el('button', 'activity-btn icon-host');
  btn.dataset.view = 'debug';
  btn.id = 'activity-debug';
  btn.title = 'Executar e Depurar (Ctrl+Shift+D)';
  btn.setAttribute('aria-label', 'Executar e Depurar');
  btn.append(lucideIcon('bug-play', { size: 22, strokeWidth: 1.6 }));
  const modulesBtn = bar?.querySelector('.activity-btn[data-view="modules"]');
  if (modulesBtn) bar.insertBefore(btn, modulesBtn); else bar?.prepend(btn);

  /* Painel */
  const panel = el('div', 'panel debug-view');
  panel.id = 'panel-debug';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Executar e Depurar');
  content.append(panel);

  // Barra de início: configuração + iniciar
  const launch = el('div', 'dbg-launch');
  const startBtn = el('button', 'dbg-start-btn');
  startBtn.type = 'button';
  startBtn.id = 'debug-start';
  startBtn.title = 'Iniciar Depuração (F5)';
  startBtn.setAttribute('aria-label', 'Iniciar Depuração');
  startBtn.append(lucideIcon('play', { size: 15, strokeWidth: 2 }));
  startBtn.addEventListener('click', () => startDebugging());
  const select = el('select', 'dbg-config-select');
  select.id = 'debug-config-select';
  select.setAttribute('aria-label', 'Configuração de depuração');
  select.addEventListener('change', () => {
    if (select.value === '__add') { addConfiguration(); renderConfigs(); return; }
    selectConfiguration(select.value === 'file' ? null : Number(select.value));
  });
  launch.append(startBtn, select,
    iconBtn('settings', 'Abrir Configurações de Depuração (launch.json)', () => openConfigurations()),
    iconBtn('square-play', 'Executar Sem Depuração (Ctrl+F5)', () => startDebugging({ noDebug: true })));
  panel.append(launch);
  const status = el('div', 'dbg-status');
  status.id = 'debug-status';
  status.hidden = true;
  panel.append(status);
  const intro = el('div', 'dbg-intro');
  panel.append(intro);

  const vars = section('variables', 'Variáveis');
  const watchInput = el('input', 'dbg-watch-input');
  watchInput.type = 'text';
  watchInput.placeholder = 'Expressão para inspecionar';
  watchInput.setAttribute('aria-label', 'Nova expressão de inspeção');
  watchInput.hidden = true;
  const watch = section('watch', 'Inspeção', {
    actions: [iconBtn('plus', 'Adicionar Expressão', () => { watchInput.hidden = false; watchInput.focus(); })],
  });
  const stack = section('callstack', 'Pilha de Chamadas');
  const exc = { uncaught: null, all: null };
  const bps = section('breakpoints', 'Pontos de Interrupção', {
    actions: [
      iconBtn('plus', 'Novo Ponto de Interrupção no cursor…', () => import('./command-palette.js').then((m) => m.runCommand('debug.newBreakpoint'))),
      iconBtn('toggle-left', 'Habilitar/Desabilitar Todos', () => breakpoints.setEnabledAll(!breakpoints.all().every((b) => b.enabled))),
      iconBtn('x', 'Remover Todos os Pontos de Interrupção', () => breakpoints.removeAll()),
    ],
  });
  panel.append(vars.sec, watch.sec, stack.sec, bps.sec);
  watch.body.before(watchInput);
  watchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { addWatch(watchInput.value); watchInput.value = ''; watchInput.hidden = true; }
    if (e.key === 'Escape') { watchInput.value = ''; watchInput.hidden = true; }
  });
  watchInput.addEventListener('blur', () => { if (!watchInput.value) watchInput.hidden = true; });

  /* ---------------------------------------------------------------------- */
  function renderConfigs() {
    const st = getDebugState();
    select.textContent = '';
    for (const c of st.configs.configurations) {
      const o = el('option', null, c.problem ? `${c.name} (inválida)` : c.name);
      o.value = String(c.index);
      o.title = c.problem || `${c.type} · ${c.request}`;
      select.append(o);
    }
    const f = el('option', null, 'Arquivo ativo');
    f.value = 'file';
    select.append(f);
    const add = el('option', null, 'Adicionar Configuração…');
    add.value = '__add';
    select.append(add);
    select.value = Number.isInteger(st.selected) ? String(st.selected) : 'file';
    select.title = st.configs.error ? `launch.json: ${st.configs.error}` : st.configs.file ? `Configurações de ${st.configs.file}` : 'Sem launch.json: depura o arquivo ativo';
    intro.textContent = '';
    if (!isActive()) {
      if (st.configs.error) intro.append(el('p', 'dbg-error', `Erro no launch.json: ${st.configs.error}`));
      else if (!st.configs.file) {
        intro.append(el('p', null, 'Abra um arquivo JavaScript, TypeScript ou Python e pressione F5 para depurar, ou Ctrl+F5 para executar.'));
        const link = el('button', 'dbg-link', 'Criar um arquivo launch.json');
        link.type = 'button';
        link.addEventListener('click', () => openConfigurations());
        intro.append(link);
      }
    }
  }

  async function renderVariables() {
    vars.body.textContent = '';
    const st = getDebugState();
    if (!isPaused()) {
      vars.body.append(el('div', 'dbg-muted dbg-pad', isActive() ? 'Pause a execução para ver as variáveis.' : 'Nenhuma sessão de depuração.'));
      return;
    }
    const frame = st.paused.frames[st.frameIndex];
    if (!frame) return;
    frame.scopes.forEach((s, i) => {
      if (!s.objectId) return;
      vars.body.append(variableNode({ name: s.label, value: '', type: 'scope', objectId: s.objectId, expandable: true }, { open: i === 0 && !s.expensive }));
    });
  }

  function renderWatches() {
    const st = getDebugState();
    watch.body.textContent = '';
    if (!st.watches.length) {
      watch.body.append(el('div', 'dbg-muted dbg-pad', 'Nenhuma expressão. Use + para adicionar.'));
      return;
    }
    for (const w of st.watches) {
      const r = watchResults.get(w);
      const v = r?.result ? { ...r.result, name: w } : { name: w, value: r?.error ? r.error : isPaused() ? '…' : 'não disponível', type: r?.error ? 'error' : 'unavailable', expandable: false };
      const node = variableNode(v);
      node.classList.add('dbg-watch');
      node.querySelector('.dbg-var-head').append(iconBtn('x', `Remover "${w}"`, () => removeWatch(w), 'dbg-row-action'));
      watch.body.append(node);
    }
  }

  function renderStack() {
    stack.body.textContent = '';
    const st = getDebugState();
    if (!isPaused()) {
      stack.body.append(el('div', 'dbg-muted dbg-pad', isActive() ? (st.session?.noDebug ? 'Executando sem depuração.' : 'Em execução.') : 'Nenhuma sessão de depuração.'));
      return;
    }
    const head = el('div', 'dbg-paused-reason', pauseReasonLabel(st.paused.reason));
    stack.body.append(head);
    st.paused.frames.forEach((f, i) => {
      const row = el('div', `dbg-frame${i === st.frameIndex ? ' selected' : ''}${f.internal ? ' internal' : ''}`);
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.append(el('span', 'dbg-frame-name', f.name));
      row.append(el('span', 'dbg-frame-loc', f.path ? `${baseName(f.path)}:${f.line}` : (f.url || 'interno')));
      row.title = f.path ? `${f.path}:${f.line}:${f.column}` : f.url || '';
      const go = () => selectFrame(i, { reveal: !!f.path });
      row.addEventListener('click', go);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      stack.body.append(row);
    });
  }

  function renderBreakpoints() {
    const st = getDebugState();
    bps.body.textContent = '';
    for (const [mode, label] of [['uncaught', 'Exceções não capturadas'], ['all', 'Exceções capturadas']]) {
      const lab = el('label', 'dbg-bp dbg-exc');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = mode === 'all' ? st.exceptionMode === 'all' : st.exceptionMode !== 'none';
      cb.addEventListener('change', () => {
        let next;
        if (mode === 'all') next = cb.checked ? 'all' : (exc.uncaught?.checked ? 'uncaught' : 'none');
        else next = cb.checked ? (st.exceptionMode === 'all' ? 'all' : 'uncaught') : 'none';
        setExceptionMode(next);
      });
      exc[mode] = cb;
      lab.append(cb, el('span', 'dbg-bp-label', label));
      bps.body.append(lab);
    }
    const all = breakpoints.all().sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
    for (const b of all) {
      const row = el('div', `dbg-bp${b.enabled ? '' : ' disabled'}`);
      row.dataset.id = b.id;
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = b.enabled;
      cb.setAttribute('aria-label', `Habilitar ponto em ${baseName(b.path)}:${b.line}`);
      cb.addEventListener('change', () => breakpoints.setEnabled(b.id, cb.checked));
      const dot = el('span', `dbg-bp-dot dbg-bp-${breakpointKind(b)}${isActive() && b.enabled && st.verified.get(b.id) === false ? ' unverified' : ''}`);
      const label = el('span', 'dbg-bp-label');
      label.append(el('span', 'dbg-bp-file', baseName(b.path)), el('span', 'dbg-bp-line', `:${b.line}`));
      const desc = describeBreakpoint(b);
      if (desc) label.append(el('span', 'dbg-bp-desc', desc));
      label.title = `${b.path}:${b.line}${desc ? `\n${desc}` : ''}`;
      label.addEventListener('click', async () => {
        const m = await import('./editor.js');
        await m.openFile(b.path);
        const ed = m.getActiveEditor();
        ed?.revealLineInCenterIfOutsideViewport?.(b.line);
        ed?.setPosition({ lineNumber: b.line, column: 1 });
      });
      row.append(cb, dot, label,
        iconBtn('pencil', 'Editar Ponto de Interrupção…', () => editBreakpoint(b.path, b.line), 'dbg-row-action'),
        iconBtn('x', 'Remover Ponto de Interrupção', () => breakpoints.remove(b.id), 'dbg-row-action'));
      bps.body.append(row);
    }
    if (!all.length) bps.body.append(el('div', 'dbg-muted dbg-pad', 'Clique na margem esquerda do editor (ou F9) para criar.'));
  }

  function renderStatus() {
    const st = getDebugState();
    const active = isActive();
    status.hidden = !active;
    startBtn.disabled = active && !st.session?.noDebug;
    if (active) {
      status.textContent = '';
      const dot = el('span', `dbg-status-dot ${st.session.state}`);
      status.append(dot, el('span', null, `${st.session.name} — ${st.session.noDebug ? 'executando' : st.session.state === 'paused' ? 'pausado' : st.session.state === 'starting' ? 'iniciando…' : 'em execução'}`));
    }
    toolbar.render();
    statusItem.render();
  }

  /* Barra flutuante */
  const toolbar = createToolbar();
  const statusItem = createStatusItem();

  onDebugChange((what) => {
    if (what === 'configs') renderConfigs();
    if (what === 'session') { renderStatus(); renderConfigs(); renderStack(); renderVariables(); renderBreakpoints(); }
    if (what === 'paused' || what === 'frame') { renderStack(); renderVariables(); renderStatus(); }
    if (what === 'watches') renderWatches();
    if (what === 'breakpoints') renderBreakpoints();
  });
  renderConfigs(); renderVariables(); renderWatches(); renderStack(); renderBreakpoints(); renderStatus();

  /* Mostrar/ocultar junto com as outras visualizações da barra lateral */
  function show({ focus = true } = {}) {
    if (document.body.classList.contains('sidebar-hidden')) document.body.classList.remove('sidebar-hidden');
    for (const id of OTHER_PANELS) { const n = document.getElementById(id); if (n) n.hidden = true; }
    panel.hidden = false;
    const title = document.getElementById('sidebar-title');
    if (title) title.textContent = 'EXECUTAR E DEPURAR';
    const actions = document.getElementById('explorer-actions');
    if (actions) actions.hidden = true;
    document.querySelectorAll('.activity-btn').forEach((b) => b.classList.toggle('active', b === btn));
    refreshConfigs();
    if (focus) (isActive() ? panel.querySelector('.dbg-section-toggle') : startBtn)?.focus();
  }
  btn.addEventListener('click', () => show());
  // Outra visualização abriu (app.js mostra o painel dela): esconde a nossa.
  const obs = new MutationObserver(() => {
    if (panel.hidden) return;
    if (OTHER_PANELS.some((id) => { const n = document.getElementById(id); return n && !n.hidden; })) {
      panel.hidden = true;
      btn.classList.remove('active');
    }
  });
  for (const id of OTHER_PANELS) {
    const n = document.getElementById(id);
    if (n) obs.observe(n, { attributes: true, attributeFilter: ['hidden'] });
  }
  return { show, panel };
}

/* -------------------------------------------------------------------------- */
/*  Barra flutuante de controles                                               */
/* -------------------------------------------------------------------------- */
function createToolbar() {
  const host = document.getElementById('editor-area') || document.body;
  const bar = el('div', 'debug-toolbar');
  bar.id = 'debug-toolbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Controles de depuração');
  bar.hidden = true;
  const grip = el('span', 'debug-toolbar-grip');
  grip.append(lucideIcon('grip-vertical', { size: 14, strokeWidth: 1.8 }));
  grip.title = 'Arrastar';
  const btns = {
    cont: iconBtn('play', 'Continuar (F5)', () => command('continue'), 'dbg-tb-continue'),
    pause: iconBtn('pause', 'Pausar (F6)', () => command('pause'), 'dbg-tb-pause'),
    over: iconBtn('redo-dot', 'Depuração Parcial (F10)', () => command('stepOver'), 'dbg-tb-over'),
    into: iconBtn('arrow-down-to-dot', 'Intervir (F11)', () => command('stepInto'), 'dbg-tb-into'),
    out: iconBtn('arrow-up-from-dot', 'Sair da Função (Shift+F11)', () => command('stepOut'), 'dbg-tb-out'),
    restart: iconBtn('rotate-ccw', 'Reiniciar (Ctrl+Shift+F5)', () => restartDebugging(), 'dbg-tb-restart'),
    stop: iconBtn('square', 'Parar (Shift+F5)', () => stopDebugging(), 'dbg-tb-stop'),
  };
  bar.append(grip, ...Object.values(btns));
  host.append(bar);
  // Arrastar na horizontal (como no VS Code).
  let drag = null;
  grip.addEventListener('mousedown', (e) => {
    drag = { x: e.clientX, left: bar.offsetLeft };
    e.preventDefault();
  });
  window.addEventListener('mousemove', (e) => {
    if (!drag) return;
    const max = (host.clientWidth || window.innerWidth) - bar.offsetWidth - 4;
    bar.style.left = `${Math.max(4, Math.min(max, drag.left + e.clientX - drag.x))}px`;
    bar.style.transform = 'none';
  });
  window.addEventListener('mouseup', () => { drag = null; });
  return {
    render() {
      const st = getDebugState();
      const active = isActive();
      bar.hidden = !active;
      if (!active) return;
      const paused = isPaused();
      const debug = !st.session.noDebug;
      btns.cont.hidden = !debug || !paused;
      btns.pause.hidden = !debug || paused;
      for (const k of ['over', 'into', 'out']) { btns[k].hidden = !debug; btns[k].disabled = !paused; }
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  Barra de status                                                            */
/* -------------------------------------------------------------------------- */
function createStatusItem() {
  const left = document.querySelector('#statusbar .status-left');
  const item = el('button', 'status-item debug-status-item');
  item.type = 'button';
  item.id = 'status-debug';
  item.hidden = true;
  item.addEventListener('click', () => pickConfiguration());
  left?.append(item);
  return {
    render() {
      const st = getDebugState();
      const active = isActive();
      document.body.classList.toggle('debugging', active && !st.session?.noDebug);
      item.hidden = !active;
      if (!active) return;
      item.textContent = '';
      item.append(lucideIcon(st.session.noDebug ? 'play' : 'bug', { size: 12, strokeWidth: 1.8 }), el('span', null, ` ${st.session.name}`));
      item.title = st.session.noDebug ? 'Executando sem depuração' : 'Sessão de depuração ativa';
    },
  };
}

export { State };

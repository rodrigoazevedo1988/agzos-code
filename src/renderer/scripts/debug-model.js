/**
 * Executar e Depurar — lógica pura do renderer (sem DOM/window), testável em Node.
 *
 *  - createBreakpointStore(): pontos de interrupção do workspace (alternar, habilitar…)
 *  - LAUNCH_TEMPLATES / launchFileContent / insertConfiguration: launch.json
 *  - parseDebugKey(e, ctx): atalhos F5/F9/F10/F11 (com e sem sessão)
 */

let seq = 0;
const newId = () => `bp-${Date.now().toString(36)}-${(++seq).toString(36)}`;

/** Mesma pasta/arquivo? No Windows o caminho não diferencia maiúsculas. */
export function samePath(a, b, platform = 'linux') {
  if (platform === 'win32') return String(a).toLowerCase() === String(b).toLowerCase();
  return a === b;
}

/** Tipo do ponto para o ícone/descrição: 'log' | 'conditional' | 'plain'. */
export function breakpointKind(bp) {
  if (bp.logMessage) return 'log';
  if (bp.condition || bp.hitCondition) return 'conditional';
  return 'plain';
}

/** Descrição curta para a lista (pt-BR). */
export function describeBreakpoint(bp) {
  const parts = [];
  if (bp.condition) parts.push(`se ${bp.condition}`);
  if (bp.hitCondition) parts.push(`acertos ${bp.hitCondition}`);
  if (bp.logMessage) parts.push(`registra "${bp.logMessage}"`);
  return parts.join(' · ');
}

/**
 * Pontos de interrupção do workspace. onChange(list) a cada mudança.
 * Linhas 1-based.
 */
export function createBreakpointStore({ platform = 'linux', onChange = () => {} } = {}) {
  let list = [];
  const same = (a, b) => samePath(a, b, platform);
  const changed = () => onChange(list.slice());
  const api = {
    all: () => list.slice(),
    forFile: (path) => list.filter((b) => same(b.path, path)).sort((a, b) => a.line - b.line),
    at: (path, line) => list.find((b) => same(b.path, path) && b.line === line) || null,
    get: (id) => list.find((b) => b.id === id) || null,
    files: () => [...new Set(list.map((b) => b.path))],
    replace(next) {
      list = (Array.isArray(next) ? next : []).filter((b) => b && b.path && Number.isInteger(b.line) && b.line >= 1)
        .map((b) => ({ id: b.id || newId(), path: b.path, line: b.line, enabled: b.enabled !== false,
          condition: b.condition || '', hitCondition: b.hitCondition || '', logMessage: b.logMessage || '' }));
      changed();
    },
    /** Adiciona ou atualiza o ponto da linha. → ponto. */
    set(path, line, opts = {}) {
      const cur = api.at(path, line);
      if (cur) {
        Object.assign(cur, { enabled: true, condition: opts.condition ?? cur.condition, hitCondition: opts.hitCondition ?? cur.hitCondition, logMessage: opts.logMessage ?? cur.logMessage });
        changed();
        return cur;
      }
      const bp = { id: newId(), path, line, enabled: true, condition: opts.condition || '', hitCondition: opts.hitCondition || '', logMessage: opts.logMessage || '' };
      list.push(bp);
      changed();
      return bp;
    },
    /** Liga/desliga o ponto da linha (F9 / clique na margem). → ponto criado ou null (removido). */
    toggle(path, line) {
      const cur = api.at(path, line);
      if (cur) { api.remove(cur.id); return null; }
      return api.set(path, line);
    },
    remove(id) {
      const n = list.length;
      list = list.filter((b) => b.id !== id);
      if (list.length !== n) changed();
    },
    removeAll() { if (list.length) { list = []; changed(); } },
    setEnabled(id, enabled) {
      const b = api.get(id);
      if (b && b.enabled !== !!enabled) { b.enabled = !!enabled; changed(); }
    },
    setEnabledAll(enabled) {
      let any = false;
      for (const b of list) if (b.enabled !== !!enabled) { b.enabled = !!enabled; any = true; }
      if (any) changed();
    },
    /** Novas linhas depois de edição no editor: [{ id, line }]. Une pontos que caem na mesma linha. */
    moveLines(path, moves) {
      let any = false;
      for (const { id, line } of moves) {
        const b = api.get(id);
        if (b && same(b.path, path) && Number.isInteger(line) && line >= 1 && b.line !== line) { b.line = line; any = true; }
      }
      if (!any) return;
      const seen = new Set();
      list = list.filter((b) => {
        if (!same(b.path, path)) return true;
        if (seen.has(b.line)) return false;
        seen.add(b.line);
        return true;
      });
      changed();
    },
    /** { [arquivo]: [{ id, line, enabled, condition, hitCondition, logMessage }] } para o main. */
    forSession() {
      const out = {};
      for (const b of list) (out[b.path] = out[b.path] || []).push({ ...b });
      return out;
    },
  };
  return api;
}

/* -------------------------------------------------------------------------- */
/*  launch.json                                                                */
/* -------------------------------------------------------------------------- */
export const LAUNCH_TEMPLATES = [
  {
    id: 'node-file', label: 'Node.js: Arquivo Atual', hint: 'Depura o arquivo aberto no editor (JS ou TS)',
    config: { type: 'node', request: 'launch', name: 'Node.js: arquivo atual', program: '${file}', cwd: '${workspaceFolder}' },
  },
  {
    id: 'node-program', label: 'Node.js: Programa', hint: 'Depura um arquivo de entrada fixo, com argumentos e variáveis',
    config: { type: 'node', request: 'launch', name: 'Node.js: programa', program: '${workspaceFolder}/index.js', args: [], env: { NODE_ENV: 'development' } },
  },
  {
    id: 'node-npm', label: 'Node.js: Script npm', hint: 'Roda "npm run dev" e depura o processo node do script',
    config: { type: 'node', request: 'launch', name: 'npm run dev', runtimeExecutable: 'npm', runtimeArgs: ['run-script', 'dev'], cwd: '${workspaceFolder}' },
  },
  {
    id: 'node-attach', label: 'Node.js: Anexar por Porta', hint: 'Conecta a um node iniciado com --inspect=9229',
    config: { type: 'node', request: 'attach', name: 'Anexar (porta 9229)', port: 9229, address: '127.0.0.1' },
  },
  {
    id: 'python-file', label: 'Python: Arquivo Atual', hint: 'Executa o arquivo Python aberto (a depuração precisa do debugpy)',
    config: { type: 'python', request: 'launch', name: 'Python: arquivo atual', program: '${file}', console: 'internalConsole' },
  },
];

const HEADER = [
  '// Configurações de depuração do Agzos Code (o mesmo formato do launch.json do VS Code).',
  '// Tipos: "node" (JavaScript/TypeScript) e "python" (executar). Pedidos: "launch" ou "attach".',
  '// Variáveis: ${workspaceFolder}, ${file}, ${fileDirname}, ${fileBasename}, ${env:NOME}.',
  '// Use Executar › Adicionar Configuração… para inserir modelos prontos.',
];

function indent(text, spaces) {
  const pad = ' '.repeat(spaces);
  return text.split('\n').map((l) => (l ? pad + l : l)).join('\n');
}

/** Conteúdo inicial do launch.json (com comentários). */
export function launchFileContent(configs = [LAUNCH_TEMPLATES[0].config]) {
  const body = configs.map((c) => indent(JSON.stringify(c, null, 2), 4)).join(',\n');
  return `{\n${HEADER.map((l) => `  ${l}`).join('\n')}\n  "version": "0.2.0",\n  "configurations": [\n${body}\n  ]\n}\n`;
}

/** Varre o texto pulando strings e comentários; cb(i, ch) para cada caractere "de código". */
function scanCode(text, cb) {
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') { if (text[j] === '\\') j++; j++; }
      if (cb(i, ch, true) === false) return;
      i = j + 1;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (ch === '/' && text[i + 1] === '*') { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 2; continue; }
    if (cb(i, ch, false) === false) return;
    i++;
  }
}

/**
 * Insere uma configuração no array "configurations" preservando comentários.
 * Texto vazio/sem array → arquivo novo. → { text, line } (linha 1-based do "{" inserido).
 */
export function insertConfiguration(text, config) {
  const src = String(text || '');
  let keyAt = -1;
  scanCode(src, (i, ch, isString) => {
    if (isString && src.startsWith('"configurations"', i)) { keyAt = i; return false; }
    return true;
  });
  let open = -1;
  if (keyAt >= 0) {
    for (let i = keyAt + '"configurations"'.length; i < src.length; i++) {
      if (src[i] === '[') { open = i; break; }
      if (!/[\s:]/.test(src[i])) break;
    }
  }
  if (open < 0) {
    const fresh = launchFileContent([config]);
    return { text: fresh, line: fresh.split('\n').findIndex((l) => l.trim() === '{' && l.startsWith('    ')) + 1 };
  }
  let depth = 0;
  let close = -1;
  let lastCode = -1; // último caractere de código antes do ']'
  scanCode(src.slice(open), (i, ch) => {
    const abs = open + i;
    if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) { close = abs; return false; }
    }
    if (!/\s/.test(ch)) lastCode = abs;
    return true;
  });
  if (close < 0) throw new Error('O launch.json tem "configurations" sem "]" de fechamento.');
  const needsComma = lastCode > open && src[lastCode] !== ',';
  const block = indent(JSON.stringify(config, null, 2), 4);
  const before = src.slice(0, lastCode + 1);
  const after = src.slice(close);
  const lineStart = src.lastIndexOf('\n', close - 1);
  const closeIndent = lineStart >= 0 && /^\s*$/.test(src.slice(lineStart + 1, close)) ? src.slice(lineStart + 1, close) : '  ';
  const insert = `${needsComma ? ',' : ''}\n${block}\n${closeIndent}`;
  const out = before + insert + after;
  const line = before.split('\n').length + 1;
  return { text: out, line };
}

/* -------------------------------------------------------------------------- */
/*  Atalhos                                                                    */
/* -------------------------------------------------------------------------- */
/**
 * Atalho do depurador → id de comando, ou null. ctx: { active, paused }.
 * F11 sem sessão pausada fica para a tela cheia (como no VS Code).
 */
export function parseDebugKey(e, { active = false, paused = false } = {}) {
  if (!e || e.altKey || e.metaKey) return null;
  const ctrl = !!e.ctrlKey;
  const shift = !!e.shiftKey;
  switch (e.key) {
    case 'F5':
      if (ctrl && shift) return active ? 'debug.restart' : null;
      if (ctrl) return 'debug.runWithoutDebugging';
      if (shift) return active ? 'debug.stop' : null;
      return active ? (paused ? 'debug.continue' : null) : 'debug.start';
    case 'F6':
      return !ctrl && !shift && active && !paused ? 'debug.pause' : null;
    case 'F9':
      return !ctrl && !shift ? 'debug.toggleBreakpoint' : null;
    case 'F10':
      return !ctrl && !shift && paused ? 'debug.stepOver' : null;
    case 'F11':
      if (ctrl || !paused) return null;
      return shift ? 'debug.stepOut' : 'debug.stepInto';
    default:
      return null;
  }
}

/** Texto do estado para a barra de status/visualização. */
export function sessionStatusLabel(state) {
  return { starting: 'Iniciando…', running: 'Em execução', paused: 'Pausado', terminated: 'Encerrado' }[state] || '';
}

/** Motivo da pausa em pt-BR. */
export function pauseReasonLabel(reason) {
  return {
    breakpoint: 'Pausado no ponto de interrupção', step: 'Pausado', exception: 'Pausado em exceção',
    entry: 'Pausado na entrada', debuggerStatement: 'Pausado em "debugger"', other: 'Pausado',
  }[reason] || 'Pausado';
}

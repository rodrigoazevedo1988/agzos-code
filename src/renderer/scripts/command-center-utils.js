/**
 * Command Center (barra central do topbar) — funções puras, sem DOM.
 *
 * O texto digitado na barra decide o modo, como no Quick Open do VS Code:
 *   (nada) arquivos · > comandos · : linha[:coluna] · @ símbolos · % texto · ? ajuda
 */

const PREFIX_MODES = {
  '>': 'commands',
  ':': 'line',
  '@': 'symbols',
  '%': 'text',
  '?': 'help',
};

/** Prefixos na ordem em que a ajuda (?) e os atalhos do popup aparecem. */
export const QUICK_ACCESS = [
  { prefix: '', mode: 'files', label: 'Ir para arquivo', hint: 'Ctrl+P', icon: 'file' },
  { prefix: '>', mode: 'commands', label: 'Mostrar e executar comandos', hint: 'Ctrl+Shift+P', icon: 'terminal' },
  { prefix: ':', mode: 'line', label: 'Ir para linha', hint: 'Ctrl+G', icon: 'hash' },
  { prefix: '@', mode: 'symbols', label: 'Ir para símbolo no editor', hint: 'Ctrl+Shift+O', icon: 'at-sign' },
  { prefix: '%', mode: 'text', label: 'Buscar texto nos arquivos', hint: 'Ctrl+Shift+F', icon: 'search' },
  { prefix: '?', mode: 'help', label: 'Mais', hint: '', icon: 'circle-question-mark' },
];

/** "texto da barra" → { mode, term }. */
export function parseQuery(text) {
  const raw = typeof text === 'string' ? text : '';
  const mode = PREFIX_MODES[raw[0]];
  if (!mode) return { mode: 'files', term: raw.trim() };
  const rest = raw.slice(1);
  // Busca de texto: o termo é literal (espaços contam); só sai o espaço após o prefixo.
  if (mode === 'text') return { mode, term: rest.replace(/^ /, '') };
  return { mode, term: rest.trim() };
}

/** "12", "12:5" ou "12,5" → { line, column|null }; inválido → null. */
export function parseLineColumn(term) {
  const m = /^\s*(\d+)\s*(?:[:,]\s*(\d*)\s*)?$/.exec(String(term ?? ''));
  if (!m) return null;
  const line = Number(m[1]);
  if (!Number.isInteger(line) || line < 1) return null;
  if (m[2] === undefined || m[2] === '') return { line, column: null };
  const column = Number(m[2]);
  if (!Number.isInteger(column) || column < 1) return null;
  return { line, column };
}

/** Posição pedida → posição válida do Monaco (linha/coluna dentro do documento). */
export function clampPosition({ line, column }, lineCount, maxColumnOf) {
  const lineNumber = Math.max(1, Math.min(line, lineCount));
  const maxCol = maxColumnOf(lineNumber);
  const col = column == null ? 1 : Math.max(1, Math.min(column, maxCol));
  return { lineNumber, column: col };
}

/** Títulos ATX de um Markdown (fora de blocos ``` / ~~~). */
export function markdownSymbols(text) {
  const out = [];
  let fence = null;
  String(text ?? '').split(/\r?\n/).forEach((lineText, i) => {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(lineText);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      return;
    }
    if (fence) return;
    const h = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(lineText);
    if (h && h[2]) out.push({ name: h[2], kind: `h${h[1].length}`, line: i + 1 });
  });
  return out;
}

/**
 * Árvore de navegação do worker TS (getNavigationTree) → lista plana.
 * A raiz (o arquivo) e itens anônimos (<function>) ficam de fora.
 */
export function flattenNavigationTree(tree) {
  const out = [];
  const walk = (items, container) => {
    for (const it of items || []) {
      if (!it || typeof it.text !== 'string') continue;
      const anonymous = /^<.*>$/.test(it.text);
      if (!anonymous) {
        const offset = it.nameSpan?.start ?? it.spans?.[0]?.start ?? 0;
        out.push({ name: it.text, kind: it.kind || '', offset, container });
      }
      walk(it.childItems, anonymous ? container : it.text);
    }
  };
  if (tree) walk(tree.childItems, '');
  return out;
}

const KIND_LABELS = {
  function: 'função', 'local function': 'função', method: 'método', class: 'classe',
  'local class': 'classe', interface: 'interface', type: 'tipo', enum: 'enum',
  'enum member': 'membro', property: 'propriedade', getter: 'getter', setter: 'setter',
  constructor: 'construtor', var: 'variável', let: 'variável', const: 'constante',
  'local var': 'variável', alias: 'alias', module: 'módulo',
  h1: 'título 1', h2: 'título 2', h3: 'título 3', h4: 'título 4', h5: 'título 5', h6: 'título 6',
};

export function symbolKindLabel(kind) {
  return KIND_LABELS[kind] || kind || '';
}

/**
 * Largura da barra centralizada: ~40% da janela (240–640 px), encolhendo para
 * não cobrir o que fica à esquerda (logo/menus) nem à direita (botões).
 * leftEdge/rightEdge: limites ocupados (px); gap: folga de cada lado.
 */
export function commandCenterWidth({ windowWidth, leftEdge, rightEdge, gap = 12, min = 240, max = 640, ratio = 0.4, floor = 80 }) {
  const ideal = Math.round(Math.max(min, Math.min(max, windowWidth * ratio)));
  const center = windowWidth / 2;
  const half = Math.min(center - leftEdge - gap, rightEdge - center - gap);
  const fit = Math.floor(2 * half);
  return Math.max(floor, Math.min(ideal, fit));
}

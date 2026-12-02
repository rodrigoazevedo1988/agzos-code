/**
 * Emmet — lógica pura (sem DOM/Monaco), testável em Node. A biblioteca `emmet` é
 * injetada (`lib` = namespace do módulo ES): no app vem de vendor/emmet/emmet.es.js;
 * nos testes, de node_modules/emmet.
 *
 *   emmetContext({ languageId, path }) → { type: 'markup'|'stylesheet', syntax } | null
 *   findAbbreviation(lib, lineText, column, ctx) → { abbreviation, start, end } | null   (column 1-based; start/end 0-based)
 *   canExpandOnTab(lib, lineText, found, ctx) → snippet | null   (regras que não atrapalham o Tab normal)
 *   expandToSnippet(lib, abbreviation, ctx, { text }) → snippet do Monaco ($1, ${2:texto}) | null
 *   snippetPreview(snippet) → texto legível (sem os marcadores de tabstop)
 *   dedent(text) → { lines, indent }
 */

const MARKUP_LANGS = new Set(['html', 'xml', 'php', 'handlebars', 'razor']);
const STYLE_LANGS = new Set(['css', 'scss', 'less', 'sass', 'stylus']);
const JSX_EXT = /\.(jsx|tsx)$/i;

export const HTML_TAGS = new Set(`a abbr address area article aside audio b base bdi bdo blockquote body br button canvas
caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure
footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark
menu meta meter nav noscript object ol optgroup option output p param picture pre progress q rp rt ruby s samp script
search section select slot small source span strong style sub summary sup table tbody td template textarea tfoot th
thead time title tr track u ul var video wbr svg path circle rect g line polyline polygon`.split(/\s+/));

/** Contexto Emmet do arquivo (null = sem Emmet). Vue/Svelte abrem como 'html' no Monaco. */
export function emmetContext({ languageId, path } = {}) {
  const lang = String(languageId || '').toLowerCase();
  if (STYLE_LANGS.has(lang)) return { type: 'stylesheet', syntax: lang };
  if (MARKUP_LANGS.has(lang)) return { type: 'markup', syntax: lang === 'xml' ? 'xml' : 'html' };
  if ((lang === 'javascript' || lang === 'typescript' || lang === 'javascriptreact' || lang === 'typescriptreact')
    && (JSX_EXT.test(String(path || '')) || lang.endsWith('react'))) {
    return { type: 'markup', syntax: 'jsx' };
  }
  return null;
}

const FIELD = (index, placeholder) => `\${${index}${placeholder ? `:${placeholder}` : ''}}`;
// Texto literal no snippet do Monaco: $, } e \ precisam de escape.
const TEXT = (text) => String(text).replace(/[$}\\]/g, '\\$&');

function options(ctx, extra = {}) {
  return {
    type: ctx.type,
    syntax: ctx.syntax,
    options: {
      'output.field': FIELD,
      'output.text': TEXT,
      'output.indent': '\t',
      'stylesheet.fuzzySearchMinScore': 0.5,
      ...(ctx.syntax === 'jsx' ? { 'jsx.enabled': true } : {}),
    },
    ...extra,
  };
}

/** Abreviação que termina no cursor (o que vem depois do cursor não entra). */
export function findAbbreviation(lib, lineText, column, ctx) {
  if (!lib || !ctx) return null;
  const line = String(lineText ?? '');
  const pos = Math.max(0, Math.min(line.length, Number(column) - 1));
  let res = null;
  try {
    // lookAhead: com o cursor dentro de `[…]`/`{…}` a abreviação vai até o fecha.
    res = lib.extract(line, pos, { type: ctx.type, lookAhead: ctx.type === 'markup' });
  } catch { return null; }
  if (!res || !res.abbreviation || res.end < pos) return null;
  return { abbreviation: res.abbreviation, start: res.start, end: res.end };
}

export function expandToSnippet(lib, abbreviation, ctx, { text } = {}) {
  if (!lib || !ctx || !abbreviation) return null;
  try {
    const out = lib.default(abbreviation, options(ctx, text !== undefined ? { text } : {}));
    return typeof out === 'string' && out.trim() ? out : null;
  } catch {
    return null;
  }
}

const WORDISH = /[\w-]/;
const OPERATORS = /[>+*^.#[\]{}()$@!:]/;

/** Nome do primeiro elemento da abreviação (`ul>li` → `ul`, `.card` → ''). */
function firstName(abbr) {
  const m = /^([A-Za-z][\w:-]*)?/.exec(abbr);
  return m && m[1] ? m[1] : '';
}

/**
 * Snippet para o Tab, ou null quando o Tab deve seguir normal. Regras:
 *  - o cursor não pode estar no meio de uma palavra;
 *  - markup: fora de uma tag aberta (`<div cla|`), e palavra solta só se for tag HTML ou
 *    snippet do Emmet (`foo` + Tab indenta); em JSX/TSX só no começo da linha ou depois de
 *    `>`, `(`, `?`, `:`, `&&`, `||`, `return` (não pega `this.state` + Tab);
 *  - CSS: no começo da declaração (depois de `{`, `;` ou linha vazia), sem propriedade desconhecida.
 */
export function canExpandOnTab(lib, lineText, found, ctx) {
  if (!lib || !ctx || !found?.abbreviation) return null;
  const line = String(lineText ?? '');
  const { abbreviation: abbr, start, end } = found;
  if (end < line.length && WORDISH.test(line[end])) return null;
  const prefix = line.slice(0, start);
  if (/^\d/.test(abbr)) return null;

  if (ctx.type === 'stylesheet') {
    if (!/(^|[{;])\s*$/.test(prefix)) return null;
    if (!/^[a-z-][\w:!.%#-]*$/i.test(abbr)) return null;
    const snip = expandToSnippet(lib, abbr, ctx);
    if (!snip) return null;
    // Propriedade desconhecida (`foo: ;`) ou só o nome repetido: deixa o Tab normal.
    if (snip === `${abbr}: \${0};` || snip === `${abbr}: \${1};`) return null;
    return snip;
  }

  // markup
  if (/<[^>]*$/.test(prefix)) return null;
  if (ctx.syntax === 'jsx' && !/(^|[>(?:]|&&|\|\||\breturn)\s*$/.test(prefix)) return null;
  const name = firstName(abbr);
  const hasOps = OPERATORS.test(abbr);
  if (name) {
    const known = HTML_TAGS.has(name.toLowerCase()) || isSnippetName(lib, name, ctx);
    if (!known) return null;
    if (ctx.syntax === 'jsx' && name !== name.toLowerCase()) return null;
  } else if (!hasOps) return null;
  return expandToSnippet(lib, abbr, ctx);
}

const snippetCache = new Map();
function isSnippetName(lib, name, ctx) {
  const key = ctx.syntax;
  let set = snippetCache.get(key);
  if (!set) {
    try {
      set = new Set(Object.keys(lib.resolveConfig({ type: 'markup', syntax: ctx.syntax === 'jsx' ? 'jsx' : 'html' }).snippets || {}));
    } catch { set = new Set(); }
    snippetCache.set(key, set);
  }
  return set.has(name);
}

/** Snippet → texto para a prévia da sugestão: ${1:x} → x, $1/${1} → '', escapes removidos. */
export function snippetPreview(snippet) {
  let s = String(snippet ?? '');
  for (let i = 0; i < 5 && /\$\{\d+:[^{}]*\}/.test(s); i++) s = s.replace(/\$\{\d+:([^{}]*)\}/g, '$1');
  return s.replace(/(?<!\\)(\$\{\d+\}|\$\d+)/g, '').replace(/\\([$}\\])/g, '$1');
}

/** Remove a indentação comum das linhas (para Envolver com Abreviação). */
export function dedent(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  let min = Infinity;
  for (const l of lines) {
    if (!l.trim()) continue;
    min = Math.min(min, /^[\t ]*/.exec(l)[0].length);
  }
  if (!Number.isFinite(min)) min = 0;
  return { lines: lines.map((l) => l.slice(Math.min(min, /^[\t ]*/.exec(l)[0].length))), indent: min };
}

/**
 * Busca e substituição em texto (núcleo puro de "Localizar/Substituir nos Arquivos").
 *
 *   buildMatcher({ query, isRegex, matchCase, wholeWord }) → RegExp (flag g) | lança Error pt-BR
 *   findMatches(text, re, { max }) → [{ line, col, len, text, lineText }]   (linha 1-based, col 0-based)
 *   replaceInText(text, re, replacement, { isRegex, only }) → { text, count, stale, edits }
 *     edits: [{ line, col, len, text }] — para aplicar no modelo do Monaco (desfazer)
 *   replacementFor(lineText, re, col, replacement, isRegex) → string (com $1, $&, $<nome>…)
 *   previewOf(lineText, col, len) → { before, match, after }   (trecho curto para a lista)
 *   decodeBuffer(buf) → { text, encoding } | { binary: true } | { unsupported: true }
 *   encodeText(text, encoding) → Buffer   (mesma codificação/BOM do original)
 *   compileScope(include, exclude) → (relPath) => boolean
 *
 * A busca é por linha (como o VS Code sem multilinha): o EOL de cada linha (\n, \r\n ou \r)
 * nunca entra no casamento, então substituir preserva os finais de linha do arquivo.
 * Casamentos vazios (ex.: `^`) são ignorados.
 */

const { compileGlob } = require('../../lib/glob-match');

const MAX_QUERY = 1000;

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Monta o RegExp global. Expressão inválida → Error('Expressão regular inválida: …'). */
function buildMatcher({ query, isRegex = false, matchCase = false, wholeWord = false } = {}) {
  if (typeof query !== 'string' || !query) throw new Error('Digite o texto a buscar.');
  if (query.length > MAX_QUERY) throw new Error(`Busca muito longa (máximo de ${MAX_QUERY} caracteres).`);
  const src = isRegex ? query : escapeRegex(query);
  const base = `g${matchCase ? '' : 'i'}`;
  const attempts = wholeWord
    ? [[`(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`, `${base}u`], [`\\b(?:${src})\\b`, base]]
    : [[src, `${base}u`], [src, base]];
  let lastErr = null;
  for (const [pattern, flags] of attempts) {
    try { return new RegExp(pattern, flags); } catch (e) { lastErr = e; }
  }
  throw new Error(`Expressão regular inválida: ${String(lastErr?.message || '').replace(/^Invalid regular expression: /, '')}`);
}

/** Itera as linhas: cb(lineText, lineNumber, startOffset, eol). */
function eachLine(text, cb) {
  const re = /\r\n|\n|\r/g;
  let start = 0;
  let n = 1;
  let m;
  while ((m = re.exec(text))) {
    if (cb(text.slice(start, m.index), n, start, m[0]) === false) return;
    start = m.index + m[0].length;
    n++;
  }
  cb(text.slice(start), n, start, '');
}

/** Casamentos não vazios de uma linha → [{ index, len, text }]. */
function lineMatches(lineText, re) {
  const out = [];
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(lineText))) {
    if (m[0].length === 0) {
      // Avança um caractere (par substituto inteiro com a flag u).
      const code = lineText.charCodeAt(re.lastIndex);
      re.lastIndex += re.unicode && code >= 0xd800 && code <= 0xdbff ? 2 : 1;
      if (re.lastIndex > lineText.length) break;
      continue;
    }
    out.push({ index: m.index, len: m[0].length, text: m[0] });
  }
  re.lastIndex = 0;
  return out;
}

function findMatches(text, re, { max = Infinity } = {}) {
  const out = [];
  eachLine(String(text), (lineText, line) => {
    for (const m of lineMatches(lineText, re)) {
      out.push({ line, col: m.index, len: m.len, text: m.text, lineText });
      if (out.length >= max) return false;
    }
    return true;
  });
  return out;
}

/** Escapes do VS Code no texto de substituição com regex: \n, \t e \\. */
function unescapeReplacement(s) {
  return s.replace(/\\([nt\\])/g, (_m, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : '\\'));
}

/**
 * Texto que entra no lugar do casamento que começa em `col` (o casamento é refeito com a
 * flag y no contexto da linha, então lookbehind/lookahead e grupos valem como na busca).
 */
function replacementFor(lineText, re, col, replacement, isRegex) {
  const rep = String(replacement ?? '');
  if (!isRegex) return rep;
  const sticky = new RegExp(re.source, `${re.flags.replace('g', '')}y`);
  sticky.lastIndex = col;
  const m = sticky.exec(lineText);
  if (!m || !m[0].length) return null;
  sticky.lastIndex = col;
  const replaced = lineText.replace(sticky, unescapeReplacement(rep));
  const tail = lineText.length - (col + m[0].length);
  return replaced.slice(col, replaced.length - tail);
}

/**
 * Substitui os casamentos. only: [{ line, col, text }] limita a essas ocorrências (cada uma
 * conferida: se o texto na posição mudou, conta em `stale` e fica como está).
 */
function replaceInText(text, re, replacement, { isRegex = false, only = null } = {}) {
  const wanted = only ? new Map(only.map((o) => [`${o.line}:${o.col}`, o])) : null;
  let count = 0;
  let found = 0;
  const parts = [];
  const edits = [];
  eachLine(String(text), (lineText, line, _start, eol) => {
    let out = '';
    let pos = 0;
    for (const m of lineMatches(lineText, re)) {
      if (wanted) {
        const w = wanted.get(`${line}:${m.index}`);
        if (!w || (typeof w.text === 'string' && w.text !== m.text)) continue;
        found++;
      }
      const rep = replacementFor(lineText, re, m.index, replacement, isRegex);
      if (rep === null) continue;
      out += lineText.slice(pos, m.index) + rep;
      edits.push({ line, col: m.index, len: m.len, text: rep });
      pos = m.index + m.len;
      count++;
    }
    parts.push(out + lineText.slice(pos) + eol);
    return true;
  });
  const stale = wanted ? wanted.size - found : 0;
  return { text: parts.join(''), count, stale, edits };
}

const PREVIEW_BEFORE = 30;
const PREVIEW_AFTER = 80;

function previewOf(lineText, col, len) {
  let before = lineText.slice(0, col).replace(/^\s+/, '');
  if (before.length > PREVIEW_BEFORE) before = `…${before.slice(-PREVIEW_BEFORE)}`;
  const match = lineText.slice(col, col + len);
  let after = lineText.slice(col + len);
  if (after.length > PREVIEW_AFTER) after = `${after.slice(0, PREVIEW_AFTER)}…`;
  return { before, match, after };
}

/* ------------------------------------------------------------------ */
/*  Codificação                                                        */
/* ------------------------------------------------------------------ */

function swap16(buf) {
  const out = Buffer.from(buf);
  for (let i = 0; i + 1 < out.length; i += 2) {
    const a = out[i]; out[i] = out[i + 1]; out[i + 1] = a;
  }
  return out;
}

function decodeBuffer(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(3)), encoding: 'utf8bom' };
    } catch { return { unsupported: true }; }
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: buf.subarray(2).toString('utf16le'), encoding: 'utf16le' };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { text: swap16(buf.subarray(2)).toString('utf16le'), encoding: 'utf16be' };
  }
  if (buf.subarray(0, 8192).includes(0)) return { binary: true };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'utf8' };
  } catch {
    // Latin-1/Windows-1252 etc.: não arrisca regravar com outra codificação.
    return { unsupported: true };
  }
}

function encodeText(text, encoding = 'utf8') {
  const s = String(text);
  if (encoding === 'utf8bom') return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(s, 'utf8')]);
  if (encoding === 'utf16le') return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
  if (encoding === 'utf16be') return Buffer.concat([Buffer.from([0xfe, 0xff]), swap16(Buffer.from(s, 'utf16le'))]);
  return Buffer.from(s, 'utf8');
}

/* ------------------------------------------------------------------ */
/*  Incluir/excluir (globs separados por vírgula, como no VS Code)     */
/* ------------------------------------------------------------------ */

/** Separa por vírgula fora de chaves (`*.{ts,tsx}, docs` → 2 padrões). */
function splitPatterns(list) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const c of String(list || '')) {
    if (c === '{') depth++;
    else if (c === '}' && depth > 0) depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

function compilePatterns(list) {
  const fns = [];
  for (const raw of splitPatterns(list)) {
    let p = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
    if (!p) continue;
    // Sem barra vale em qualquer pasta (`*.js` = `**/*.js`); pasta casa tudo dentro dela.
    if (!p.includes('/') && !p.startsWith('**')) p = `**/${p}`;
    for (const variant of [p, `${p}/**`]) {
      const fn = compileGlob(variant, { braces: true });
      if (fn) fns.push(fn);
    }
  }
  return fns;
}

function compileScope(include, exclude) {
  const inc = compilePatterns(include);
  const exc = compilePatterns(exclude);
  return (rel) => {
    const r = String(rel).replace(/\\/g, '/');
    if (inc.length && !inc.some((f) => f(r))) return false;
    return !exc.some((f) => f(r));
  };
}

module.exports = {
  buildMatcher, findMatches, replaceInText, replacementFor, previewOf,
  decodeBuffer, encodeText, compileScope, splitPatterns, escapeRegex, eachLine,
};

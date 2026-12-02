'use strict';

/**
 * JSON com comentários (JSONC), como o launch.json do VS Code: aceita // e /* *\/
 * fora de strings e vírgula sobrando antes de } ou ]. Sem dependências.
 */

/** Remove comentários e vírgulas finais, preservando strings (e as quebras de linha). */
function stripJsonc(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '"') {
      let j = i + 1;
      while (j < n && src[j] !== '"') {
        if (src[j] === '\\') j++;
        j++;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '/' && next === '/') {
      while (i < n && src[i] !== '\n') i++;
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
    } else {
      out += ch;
      i++;
    }
  }
  return removeTrailingCommas(out);
}

function removeTrailingCommas(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"') {
        if (text[j] === '\\') j++;
        j++;
      }
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < n && /\s/.test(text[j])) j++;
      if (text[j] === '}' || text[j] === ']') { i++; continue; }
    }
    out += ch;
    i++;
  }
  return out;
}

/** JSON.parse de JSONC. Lança SyntaxError com mensagem em pt-BR. */
function parseJsonc(text) {
  const clean = stripJsonc(text);
  if (!clean.trim()) return null;
  try {
    return JSON.parse(clean);
  } catch (e) {
    const err = new SyntaxError(`JSON inválido: ${e.message}`);
    err.cause = e;
    throw err;
  }
}

module.exports = { parseJsonc, stripJsonc };

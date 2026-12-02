'use strict';

/**
 * Pontos de interrupção → protocolo do inspector (lógica pura, testável em Node).
 *
 *  - urlRegexFor(path): regex da URL do script (file:///… ou caminho cru).
 *  - parseHitCondition("> 3"): contagem de acertos (número sozinho = ">=").
 *  - logMessageExpression("x = {x}"): expressão que imprime sem pausar (logpoint).
 *  - conditionFor(bp): condição final enviada ao V8 (condição && contagem && log).
 */

const { pathToFileURL } = require('node:url');

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** No Windows o caminho não diferencia maiúsculas: [aA] para cada letra. */
function caseless(re) {
  return re.replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);
}

/**
 * Regex (string, sem flags) que casa a URL de um script com o arquivo `filePath`.
 * Aceita a forma file:// (ESM/CJS no Node 12+) e o caminho cru (Node antigo).
 */
function urlRegexFor(filePath, { platform = process.platform, toUrl = (p) => pathToFileURL(p).href } = {}) {
  const raw = String(filePath);
  let url;
  try { url = toUrl(raw); } catch { url = null; }
  const forms = new Set([escapeRe(raw)]);
  if (url) forms.add(escapeRe(url));
  if (platform === 'win32') forms.add(escapeRe(raw.replace(/\\/g, '/')));
  let body = [...forms].join('|');
  if (platform === 'win32') body = caseless(body);
  return `^(?:${body})$`;
}

/** "5" | ">= 5" | "> 5" | "== 5" | "= 5" | "< 5" | "<= 5" | "% 5" → { op, n } ou null (inválido). */
function parseHitCondition(text) {
  const m = /^\s*(>=|<=|==|=|>|<|%)?\s*(\d+)\s*$/.exec(String(text ?? ''));
  if (!m) return null;
  const n = Number(m[2]);
  const op = m[1] === '=' ? '==' : m[1] || '>=';
  if (op === '%' && n === 0) return null;
  return { op, n };
}

const formatter = '((v) => { if (typeof v === "string") return v; if (typeof v === "object" && v !== null) { try { return JSON.stringify(v); } catch { return String(v); } } return String(v); })';

/**
 * Mensagem de logpoint → expressão JS (sem efeitos além do console.log). Trechos entre
 * chaves são avaliados: "x = {x}, total = {a + b}". "{{" e "}}" viram chaves literais.
 */
function logMessageExpression(message) {
  const msg = String(message ?? '');
  const parts = [];
  let lit = '';
  let i = 0;
  while (i < msg.length) {
    const ch = msg[i];
    if (ch === '{' && msg[i + 1] === '{') { lit += '{'; i += 2; continue; }
    if (ch === '}' && msg[i + 1] === '}') { lit += '}'; i += 2; continue; }
    if (ch === '{') {
      let depth = 1;
      let j = i + 1;
      while (j < msg.length && depth) {
        if (msg[j] === '{') depth++;
        else if (msg[j] === '}') depth--;
        if (depth) j++;
      }
      const expr = msg.slice(i + 1, j).trim();
      if (lit) { parts.push(JSON.stringify(lit)); lit = ''; }
      if (expr) parts.push(`${formatter}((() => { try { return (${expr}); } catch (e) { return "<erro: " + (e && e.message) + ">"; } })())`);
      i = j + 1;
      continue;
    }
    lit += ch;
    i++;
  }
  if (lit || !parts.length) parts.push(JSON.stringify(lit));
  return `console.log(${parts.join(' + ')})`;
}

/**
 * Condição final para o V8 (string vazia = pausa sempre). bp: { id, condition,
 * hitCondition, logMessage }. O contador de acertos fica em globalThis.__agzosHits
 * e só conta quando a condição é verdadeira.
 */
function conditionFor(bp) {
  const pieces = [];
  const cond = String(bp?.condition ?? '').trim();
  if (cond) pieces.push(`(${cond})`);
  const hit = bp?.hitCondition ? parseHitCondition(bp.hitCondition) : null;
  if (hit) {
    const key = JSON.stringify(String(bp.id ?? 'bp'));
    const cmp = hit.op === '%' ? `n % ${hit.n} === 0` : `n ${hit.op === '==' ? '===' : hit.op} ${hit.n}`;
    pieces.push(`(() => { const h = (globalThis.__agzosHits = globalThis.__agzosHits || {}); const n = (h[${key}] = (h[${key}] || 0) + 1); return ${cmp}; })()`);
  }
  const log = String(bp?.logMessage ?? '');
  if (log) pieces.push(`(${logMessageExpression(log)}, false)`);
  return pieces.join(' && ');
}

module.exports = { urlRegexFor, parseHitCondition, logMessageExpression, conditionFor };

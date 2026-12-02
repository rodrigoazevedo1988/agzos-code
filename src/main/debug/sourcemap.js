'use strict';

/**
 * Source maps (v3) — decodificação VLQ e consulta nos dois sentidos, sem dependências.
 * Linhas e colunas são 0-based (como no protocolo do inspector).
 *
 *   const map = parseSourceMap(json, { mapUrl, scriptUrl })
 *   map.sources                         → caminhos absolutos (ou URLs) das fontes originais
 *   map.originalFor(line, col)           → { source, line, column, name } | null
 *   map.generatedFor(source, line)       → [{ line, column }] (todas as posições da linha)
 */

const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));

/** Decodifica um segmento VLQ base64 → números. */
function decodeVlq(segment) {
  const out = [];
  let value = 0;
  let shift = 0;
  for (const ch of segment) {
    const digit = B64_INDEX.get(ch);
    if (digit === undefined) throw new Error(`VLQ inválido: ${ch}`);
    value += (digit & 31) << shift;
    if (digit & 32) {
      shift += 5;
    } else {
      out.push(value & 1 ? -(value >>> 1) : value >>> 1);
      value = 0;
      shift = 0;
    }
  }
  return out;
}

/** mappings → [{ genLine, genCol, src, line, col, name }] (ordenado por posição gerada). */
function decodeMappings(mappings) {
  const out = [];
  let src = 0;
  let line = 0;
  let col = 0;
  let name = 0;
  const lines = String(mappings || '').split(';');
  for (let genLine = 0; genLine < lines.length; genLine++) {
    let genCol = 0;
    if (!lines[genLine]) continue;
    for (const seg of lines[genLine].split(',')) {
      if (!seg) continue;
      const v = decodeVlq(seg);
      genCol += v[0];
      if (v.length >= 4) {
        src += v[1];
        line += v[2];
        col += v[3];
        if (v.length >= 5) name += v[4];
        out.push({ genLine, genCol, src, line, col, name: v.length >= 5 ? name : -1 });
      }
    }
  }
  return out;
}

/** Caminho de arquivo a partir de URL file:// ou caminho; outras URLs ficam como estão. */
function toPath(urlOrPath) {
  const s = String(urlOrPath || '');
  if (s.startsWith('file://')) {
    try { return fileURLToPath(s); } catch { return s; }
  }
  return s;
}

/** Resolve uma fonte do mapa para caminho absoluto (relativa ao mapa + sourceRoot). */
function resolveSource(source, { sourceRoot = '', mapUrl = '', scriptUrl = '' } = {}) {
  const s = String(source || '');
  if (/^file:\/\//.test(s)) return toPath(s);
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z]:[\\/]/i.test(s)) return s; // webpack://, http:, …
  const joined = sourceRoot ? `${String(sourceRoot).replace(/\/+$/, '')}/${s}` : s;
  if (/^file:\/\//.test(joined)) return toPath(joined);
  if (path.isAbsolute(joined) || /^[a-z]:[\\/]/i.test(joined)) return path.normalize(joined);
  const base = mapUrl && !String(mapUrl).startsWith('data:') ? mapUrl : scriptUrl;
  const basePath = toPath(base);
  if (!basePath || !path.isAbsolute(basePath)) return joined;
  return path.normalize(path.resolve(path.dirname(basePath), joined));
}

const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

function parseSourceMap(json, { mapUrl = '', scriptUrl = '' } = {}) {
  const raw = typeof json === 'string' ? JSON.parse(json) : json;
  if (!raw || typeof raw !== 'object') throw new Error('Source map inválido');
  if (Array.isArray(raw.sections)) throw new Error('Source maps indexados (sections) não são suportados');
  const sources = (raw.sources || []).map((s) => resolveSource(s, { sourceRoot: raw.sourceRoot, mapUrl, scriptUrl }));
  const names = raw.names || [];
  const entries = decodeMappings(raw.mappings);
  const byGenLine = new Map();
  for (const e of entries) {
    if (!byGenLine.has(e.genLine)) byGenLine.set(e.genLine, []);
    byGenLine.get(e.genLine).push(e);
  }
  return {
    sources,
    sourcesContent: raw.sourcesContent || [],
    /** Posição original para uma posição gerada (último trecho que começa antes da coluna). */
    originalFor(line, column = 0) {
      const list = byGenLine.get(line);
      if (!list || !list.length) {
        // Linha sem mapeamento: usa a última entrada de uma linha anterior.
        for (let l = line - 1; l >= Math.max(0, line - 3); l--) {
          const prev = byGenLine.get(l);
          if (prev && prev.length) return toOriginal(prev[prev.length - 1]);
        }
        return null;
      }
      let best = list[0];
      for (const e of list) {
        if (e.genCol <= column) best = e;
        else break;
      }
      return toOriginal(best);
    },
    /**
     * Posições geradas para uma linha original. Se a linha não tem mapeamento, tenta as
     * próximas (até 10 linhas), como os depuradores fazem com linhas em branco.
     */
    generatedFor(source, line) {
      const idx = sources.findIndex((s) => samePath(s, source));
      if (idx < 0) return [];
      for (let l = line; l < line + 10; l++) {
        const hits = entries.filter((e) => e.src === idx && e.line === l);
        if (hits.length) {
          hits.sort((a, b) => a.genLine - b.genLine || a.genCol - b.genCol);
          const first = hits[0];
          return hits.filter((h) => h.genLine === first.genLine).slice(0, 1).map((h) => ({ line: h.genLine, column: h.genCol }));
        }
      }
      return [];
    },
  };

  function toOriginal(e) {
    return { source: sources[e.src], line: e.line, column: e.col, name: e.name >= 0 ? names[e.name] || null : null };
  }
}

/**
 * Carrega o source map de um script do inspector. sourceMapURL pode ser data: (base64
 * ou texto) ou relativo à URL do script. readFile(path) → texto (injetável).
 */
async function loadSourceMap(scriptUrl, sourceMapURL, { readFile } = {}) {
  if (!sourceMapURL) return null;
  const s = String(sourceMapURL);
  if (s.startsWith('data:')) {
    const comma = s.indexOf(',');
    if (comma < 0) return null;
    const meta = s.slice(5, comma);
    const body = s.slice(comma + 1);
    const text = /;base64/i.test(meta) ? Buffer.from(body, 'base64').toString('utf8') : decodeURIComponent(body);
    return parseSourceMap(text, { scriptUrl });
  }
  let mapPath;
  if (s.startsWith('file://')) mapPath = toPath(s);
  else if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z]:[\\/]/i.test(s)) return null; // http(s): não buscamos
  else {
    const scriptPath = toPath(scriptUrl);
    if (!scriptPath || !path.isAbsolute(scriptPath)) return null;
    mapPath = path.resolve(path.dirname(scriptPath), s);
  }
  if (typeof readFile !== 'function') return null;
  const text = await readFile(mapPath);
  return parseSourceMap(text, { mapUrl: pathToFileURL(mapPath).href, scriptUrl });
}

module.exports = { decodeVlq, decodeMappings, parseSourceMap, loadSourceMap, resolveSource, toPath };

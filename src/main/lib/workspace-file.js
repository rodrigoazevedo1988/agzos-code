'use strict';

/**
 * Arquivo de workspace (várias pastas), sem dependência do Electron.
 *
 * Formato `.agzos-workspace` (JSON):
 *   { "folders": [{ "path": "../api" }, { "path": "web", "name": "Frontend" }], "settings": {} }
 * Caminhos relativos são relativos à pasta do próprio arquivo. Pastas remotas
 * ficam como URI `ssh://<authority>/<caminho>`.
 *
 * Também lê `.code-workspace` do VS Code (JSON com comentários e vírgulas finais;
 * pastas por `path` ou `uri` — `file://` e `vscode-remote://ssh-remote+<host>/…`).
 *
 *   parseWorkspaceText(text, filePath) → { folders: [{ path, name? }], settings, skipped: [string] }
 *   serializeWorkspace({ folders, settings }, filePath) → texto JSON
 *   isWorkspaceFilePath(p) · workspaceKind(p) · workspaceNameFromFile(p) · stripJsonComments(text)
 */

const path = require('path');
const { fileURLToPath } = require('url');
const { isRemote, parseRemoteUri, toRemoteUri } = require('../workspace/remote-uri');

const AGZOS_EXT = '.agzos-workspace';
const VSCODE_EXT = '.code-workspace';
const MAX_FOLDERS = 64;

function workspaceKind(p) {
  const s = String(p || '').toLowerCase();
  if (s.endsWith(AGZOS_EXT)) return 'agzos';
  if (s.endsWith(VSCODE_EXT)) return 'code';
  return null;
}

function isWorkspaceFilePath(p) {
  return typeof p === 'string' && !isRemote(p) && workspaceKind(p) !== null;
}

function workspaceNameFromFile(p) {
  const base = path.basename(String(p || '')).replace(/\.(agzos|code)-workspace$/i, '');
  return base || 'Workspace';
}

/** Tira comentários // e /* *\/ e vírgulas finais, respeitando strings. */
function stripJsonComments(text) {
  const src = String(text || '');
  let out = '';
  let i = 0;
  let inString = false;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (inString) {
      out += c;
      if (c === '\\') { out += n || ''; i += 2; continue; }
      if (c === '"') inString = false;
      i++;
      continue;
    }
    if (c === '"') { inString = true; out += c; i++; continue; }
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  // Vírgula final antes de } ou ] (fora de strings: já não há comentários).
  return removeTrailingCommas(out);
}

function removeTrailingCommas(src) {
  let out = '';
  let inString = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inString) {
      out += c;
      if (c === '\\') { out += src[i + 1] || ''; i++; continue; }
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === ',') {
      let j = i + 1;
      while (j < src.length && /\s/.test(src[j])) j++;
      if (src[j] === '}' || src[j] === ']') continue;
    }
    out += c;
  }
  return out;
}

/** `vscode-remote://ssh-remote+<host>/caminho` → `ssh://<host>/caminho` (ou null). */
function vscodeRemoteToUri(uri) {
  const m = /^vscode-remote:\/\/ssh-remote\+([^/]+)(\/.*)?$/i.exec(uri);
  if (!m) return null;
  let authority;
  try { authority = decodeURIComponent(m[1]); } catch { return null; }
  let p;
  try { p = decodeURIComponent(m[2] || '/'); } catch { return null; }
  const candidate = `ssh://${authority}${p}`;
  const r = parseRemoteUri(candidate);
  return r ? toRemoteUri(r.authority, r.path) : null;
}

function resolveEntry(entry, baseDir) {
  if (!entry || typeof entry !== 'object') return null;
  if (typeof entry.path === 'string' && entry.path.trim()) {
    const raw = entry.path.trim();
    if (isRemote(raw)) {
      const r = parseRemoteUri(raw);
      return r ? toRemoteUri(r.authority, r.path) : null;
    }
    if (/[\0\r\n]/.test(raw)) return null;
    return path.resolve(baseDir, raw);
  }
  if (typeof entry.uri === 'string' && entry.uri) {
    const uri = entry.uri.trim();
    if (uri.startsWith('file:')) {
      try { return path.resolve(fileURLToPath(uri)); } catch { return null; }
    }
    if (isRemote(uri)) {
      const r = parseRemoteUri(uri);
      return r ? toRemoteUri(r.authority, r.path) : null;
    }
    return vscodeRemoteToUri(uri);
  }
  return null;
}

function parseWorkspaceText(text, filePath) {
  let data;
  try {
    data = JSON.parse(stripJsonComments(text));
  } catch (err) {
    throw new Error(`Arquivo de workspace inválido: ${err.message}`);
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.folders)) {
    throw new Error('Arquivo de workspace inválido: falta a lista "folders".');
  }
  const baseDir = path.dirname(path.resolve(String(filePath || '.')));
  const folders = [];
  const skipped = [];
  const seen = new Set();
  for (const entry of data.folders.slice(0, MAX_FOLDERS)) {
    const resolved = resolveEntry(entry, baseDir);
    if (!resolved) {
      skipped.push(String(entry?.path || entry?.uri || '(vazio)'));
      continue;
    }
    const key = process.platform === 'win32' && !isRemote(resolved) ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    const folder = { path: resolved };
    if (typeof entry.name === 'string' && entry.name.trim()) folder.name = entry.name.trim().slice(0, 120);
    folders.push(folder);
  }
  const settings = data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings) ? data.settings : {};
  return { folders, settings, skipped };
}

/** Caminho como fica no arquivo: relativo à pasta do arquivo quando dá (com '/'). */
function storedPath(folderPath, baseDir) {
  if (isRemote(folderPath)) return folderPath;
  const rel = path.relative(baseDir, folderPath);
  if (!rel) return '.';
  if (path.isAbsolute(rel)) return folderPath; // outro disco no Windows
  return rel.split(path.sep).join('/');
}

function serializeWorkspace({ folders = [], settings = {} } = {}, filePath) {
  const baseDir = path.dirname(path.resolve(String(filePath || '.')));
  const out = {
    folders: folders.map((f) => {
      const entry = { path: storedPath(f.path, baseDir) };
      if (f.name) entry.name = f.name;
      return entry;
    }),
    settings: settings && typeof settings === 'object' ? settings : {},
  };
  return `${JSON.stringify(out, null, 2)}\n`;
}

module.exports = {
  AGZOS_EXT, VSCODE_EXT, MAX_FOLDERS,
  workspaceKind, isWorkspaceFilePath, workspaceNameFromFile, stripJsonComments,
  parseWorkspaceText, serializeWorkspace, vscodeRemoteToUri,
};

'use strict';

/**
 * Persistência do depurador em userData/debug/ (só o main grava):
 *  - trust.json: launch.json confiados → [{ root, file, sha256 }]. Conteúdo mudou →
 *    pede confiança de novo (o launch.json vem do repositório e executa programas).
 *  - breakpoints.json: { [raiz]: [{ path, line, enabled, condition, hitCondition, logMessage }] }
 *  - bootloader.js: preload do NODE_OPTIONS para depurar scripts npm (o node do
 *    usuário não lê arquivos de dentro do app.asar).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { BOOTLOADER_SOURCE } = require('./launch-config');

const MAX_TRUSTED = 500;
const MAX_ROOTS = 200;
const MAX_BPS_PER_ROOT = 2000;

const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

function readJson(file, fallback) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

/** Breakpoint vindo do renderer → registro limpo (ou null se inválido). */
function cleanBreakpoint(b) {
  if (!b || typeof b !== 'object') return null;
  const p = typeof b.path === 'string' ? b.path : '';
  const line = Number(b.line);
  if (!p || p.includes('\0') || !Number.isInteger(line) || line < 1 || line > 10_000_000) return null;
  const s = (v, n = 2000) => (typeof v === 'string' ? v.slice(0, n) : '');
  return {
    id: s(b.id, 80) || crypto.randomUUID(),
    path: p,
    line,
    enabled: b.enabled !== false,
    condition: s(b.condition),
    hitCondition: s(b.hitCondition, 40),
    logMessage: s(b.logMessage),
  };
}

function createDebugStore({ dir }) {
  const trustFile = path.join(dir, 'trust.json');
  const bpFile = path.join(dir, 'breakpoints.json');

  return {
    sha256,
    isTrusted(root, file, hash) {
      const list = readJson(trustFile, []);
      return Array.isArray(list) && list.some((t) => t && t.root === root && t.file === file && t.sha256 === hash);
    },
    trust(root, file, hash) {
      if (typeof root !== 'string' || typeof file !== 'string' || !/^[0-9a-f]{64}$/.test(String(hash))) throw new Error('Registro de confiança inválido.');
      const list = readJson(trustFile, []);
      const rest = (Array.isArray(list) ? list : []).filter((t) => t && !(t.root === root && t.file === file));
      rest.push({ root, file, sha256: hash });
      writeJson(trustFile, rest.slice(-MAX_TRUSTED));
    },
    loadBreakpoints(root) {
      const all = readJson(bpFile, {});
      const list = all && typeof all === 'object' && Array.isArray(all[root]) ? all[root] : [];
      return list.map(cleanBreakpoint).filter(Boolean);
    },
    saveBreakpoints(root, list) {
      if (typeof root !== 'string' || !root) throw new Error('Pasta inválida.');
      const all = readJson(bpFile, {});
      const obj = all && typeof all === 'object' && !Array.isArray(all) ? all : {};
      const clean = (Array.isArray(list) ? list : []).map(cleanBreakpoint).filter(Boolean).slice(0, MAX_BPS_PER_ROOT);
      delete obj[root];
      if (clean.length) obj[root] = clean;
      const keys = Object.keys(obj);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ROOTS))) delete obj[k];
      writeJson(bpFile, obj);
      return clean;
    },
    bootloaderPath() {
      const file = path.join(dir, 'bootloader.js');
      let current = null;
      try { current = fs.readFileSync(file, 'utf8'); } catch { /* ainda não existe */ }
      if (current !== BOOTLOADER_SOURCE) {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, BOOTLOADER_SOURCE, 'utf8');
      }
      return file;
    },
  };
}

module.exports = { createDebugStore, cleanBreakpoint, sha256 };

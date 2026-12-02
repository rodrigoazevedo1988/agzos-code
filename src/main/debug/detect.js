'use strict';

/**
 * Detecta runtimes e depuradores instalados (Node.js, Python, debugpy, tsx/ts-node).
 * Usado por "Instalar Depuradores Adicionais…" e para escolher o executável ao iniciar.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

/** Pastas extras onde instaladores comuns põem binários (apps GUI no macOS não herdam o PATH do shell). */
function extraDirs(platform = process.platform, home = os.homedir()) {
  if (platform === 'darwin') return ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.volta', 'bin'), path.join(home, '.local', 'bin')];
  if (platform === 'linux') return ['/usr/local/bin', '/usr/bin', path.join(home, '.volta', 'bin'), path.join(home, '.local', 'bin')];
  return [];
}

/** Procura um executável no PATH (+ pastas extras). → caminho absoluto ou null. */
function findExecutable(name, { env = process.env, platform = process.platform, exists = fs.existsSync, home = os.homedir() } = {}) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  if (p.isAbsolute(name)) return exists(name) ? name : null;
  const pathVar = env.PATH || env.Path || '';
  const dirs = [...String(pathVar).split(platform === 'win32' ? ';' : ':'), ...extraDirs(platform, home)];
  const exts = platform === 'win32' ? String(env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean) : [''];
  const hasExt = platform === 'win32' && /\.[a-z0-9]+$/i.test(name);
  for (const raw of dirs) {
    const dir = raw.trim().replace(/^"(.*)"$/, '$1');
    if (!dir || !p.isAbsolute(dir)) continue;
    for (const ext of hasExt ? [''] : exts) {
      const full = p.join(dir, name + ext.toLowerCase());
      const fullUpper = p.join(dir, name + ext);
      for (const candidate of new Set([full, fullUpper])) {
        try { if (exists(candidate)) return candidate; } catch { /* ignora */ }
      }
    }
  }
  return null;
}

function run(cmd, args, { timeout = 5000 } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
    });
  });
}

const cache = new Map();

async function nodeInfo(opts = {}) {
  const exe = findExecutable('node', opts);
  if (!exe) return { installed: false };
  const key = `node:${exe}`;
  if (!cache.has(key)) {
    cache.set(key, run(exe, ['--version']).then((r) => ({ installed: r.ok, path: exe, version: r.ok ? r.stdout : null })));
  }
  return cache.get(key);
}

async function pythonInfo(opts = {}) {
  const platform = opts.platform || process.platform;
  const names = platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
  for (const n of names) {
    const exe = findExecutable(n, opts);
    if (!exe) continue;
    // Atalho da Microsoft Store (WindowsApps\python.exe) sem Python instalado: --version falha.
    const r = await run(exe, ['--version']);
    if (!r.ok) continue;
    const version = (r.stdout || r.stderr).replace(/^Python\s+/i, '');
    const dbg = await run(exe, ['-c', 'import debugpy, sys; sys.stdout.write(debugpy.__version__)']);
    return { installed: true, path: exe, version, debugpy: dbg.ok ? { installed: true, version: dbg.stdout } : { installed: false } };
  }
  return { installed: false, debugpy: { installed: false } };
}

/** tsx / ts-node instalados no projeto (node_modules da raiz). */
function projectTsTools(root, { exists = fs.existsSync } = {}) {
  if (!root) return { tsx: false, tsNode: false, typescript: false };
  const has = (pkg) => {
    try { return exists(path.join(root, 'node_modules', pkg, 'package.json')); } catch { return false; }
  };
  return { tsx: has('tsx'), tsNode: has('ts-node'), typescript: has('typescript') };
}

async function detectAll({ root = null } = {}) {
  const [node, python] = await Promise.all([nodeInfo(), pythonInfo()]);
  return { platform: process.platform, node, python, project: projectTsTools(root) };
}

function clearCache() { cache.clear(); }

module.exports = { findExecutable, extraDirs, nodeInfo, pythonInfo, projectTsTools, detectAll, clearCache };

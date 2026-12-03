'use strict';

/**
 * Índice de arquivos do Quick Open (Ctrl+P) para pastas locais.
 *
 * Antes cada abertura do Ctrl+P (cache de 30 s no renderer) varria a pasta em
 * profundidade, uma leitura por vez, e parava em 1.500 arquivos — num projeto grande
 * a varredura enchia o limite com a primeira pasta grande e o resto do projeto
 * nunca aparecia. Agora:
 *  - a varredura é em largura (arquivos rasos primeiro), com leituras em paralelo
 *    limitado (o readdir roda no pool do libuv, fora da thread do main);
 *  - o resultado fica guardado por raiz; mudanças no disco (observador) ou feitas
 *    pelo próprio app marcam o índice como sujo → a próxima consulta reconstrói;
 *  - sem mudança conhecida, depois de `maxAgeMs` a consulta devolve o índice atual
 *    na hora e reconstrói em segundo plano (Linux só observa pastas já abertas);
 *  - pastas pesadas (node_modules, .git, dist…) e files.exclude ficam de fora.
 *
 * API: createFileIndex(opts) → { list(root, { excluded }), invalidate(paths), drop(root), size() }
 */

const fsp = require('fs').promises;
const path = require('path');

const DEFAULT_IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.cache', 'coverage', '.idea']);

/**
 * Varre `root` em largura. → { files: [{ name, path, relativePath }], truncated }
 * excluded(name): nomes ocultos (files.exclude). ignoredDirs: pastas que não entram.
 */
async function scanFiles(root, {
  excluded = () => false, ignoredDirs = DEFAULT_IGNORED_DIRS, maxFiles = 100000, maxDepth = 24,
  concurrency = 8, readdir = (d) => fsp.readdir(d, { withFileTypes: true }),
} = {}) {
  const files = [];
  let truncated = false;
  let level = [{ dir: root, rel: '' }];
  for (let depth = 0; level.length && depth <= maxDepth && !truncated; depth++) {
    const next = [];
    let i = 0;
    const worker = async () => {
      while (i < level.length && !truncated) {
        const { dir, rel } = level[i++];
        let entries;
        try { entries = await readdir(dir); } catch { continue; }
        for (const e of entries) {
          if (excluded(e.name)) continue;
          const relPath = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) {
            if (!ignoredDirs.has(e.name)) next.push({ dir: path.join(dir, e.name), rel: relPath });
          } else if (e.isFile()) {
            if (files.length >= maxFiles) { truncated = true; break; }
            files.push({ name: e.name, path: path.join(dir, e.name), relativePath: relPath });
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, level.length)) }, worker));
    // Ordem estável dentro do nível (o paralelismo embaralha a ordem de chegada).
    next.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
    level = next;
  }
  return { files, truncated };
}

function createFileIndex({
  maxAgeMs = 60000, maxRoots = 8, now = () => Date.now(), scan = scanFiles, scanOptions = {},
} = {}) {
  // root → { files, builtAt, dirty, building: Promise|null, excludeKey }
  const entries = new Map();

  function build(root, entry, excluded) {
    if (entry.building) return entry.building;
    entry.dirty = false;
    const started = now();
    entry.building = scan(root, { ...scanOptions, excluded })
      .then((res) => {
        entry.files = res.files;
        entry.truncated = res.truncated;
        entry.builtAt = started;
        return entry.files;
      })
      .finally(() => { entry.building = null; });
    return entry.building;
  }

  /**
   * Lista os arquivos de `root`. excludeKey muda quando files.exclude muda (reconstrói).
   * → Promise<[{ name, path, relativePath }]>
   */
  async function list(root, { excluded = () => false, excludeKey = '' } = {}) {
    const key = path.resolve(root);
    let entry = entries.get(key);
    if (!entry || entry.excludeKey !== excludeKey) {
      entry = { files: null, builtAt: 0, dirty: true, building: null, excludeKey };
      entries.delete(key);
      entries.set(key, entry);
      // Poucas raízes em memória: a mais antiga sai (a próxima consulta dela reconstrói).
      while (entries.size > maxRoots) entries.delete(entries.keys().next().value);
    }
    if (!entry.files || entry.dirty) {
      // Sujo com varredura em andamento: a que começou antes da mudança pode não vê-la.
      if (entry.building && entry.dirty) await entry.building.catch(() => {});
      return build(key, entry, excluded);
    }
    if (now() - entry.builtAt > maxAgeMs) build(key, entry, excluded).catch(() => {});
    return entry.files;
  }

  /** Algo mudou nestes caminhos (pastas ou arquivos): marca os índices que os contêm. */
  function invalidate(paths) {
    for (const p of [].concat(paths || [])) {
      if (typeof p !== 'string' || !p) continue;
      const abs = path.resolve(p);
      for (const [root, entry] of entries) {
        const rel = path.relative(root, abs);
        if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) entry.dirty = true;
      }
    }
  }

  return {
    list,
    invalidate,
    drop: (root) => entries.delete(path.resolve(root)),
    size: () => entries.size,
  };
}

module.exports = { createFileIndex, scanFiles, DEFAULT_IGNORED_DIRS };

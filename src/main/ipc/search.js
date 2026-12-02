/**
 * IPC de Localizar/Substituir nos Arquivos (window.agzos.search).
 *
 *   search:find(root, opts) → { files: [{ path, rel, matches: [{ line, col, len, before, match, after, replacement? }] }],
 *                               total, truncated, scanned, skipped, cancelled? }
 *     opts: { query, isRegex, matchCase, wholeWord, include, exclude, replace?, overlays?: { [path]: texto } }
 *     overlays: texto dos arquivos abertos com alterações não salvas (a busca usa o editor, não o disco).
 *   search:replace(root, opts & { replace, targets: [{ path, only?: [{ line, col, text }] }] })
 *     → { opId, files, count, stale, written: [path], skipped: [{ path, reason }] }
 *     Grava no disco (provider local ou SSH) preservando EOL/BOM/codificação. Antes de cada
 *     escrita o conteúdo atual vai ao histórico local (origem 'substituir').
 *   search:undoReplace(opId) → { restored: [path], skipped: [{ path, reason }] }
 *     Desfaz a última substituição em massa da janela (só arquivos que não mudaram desde então).
 *   search:preview(path, opts & { replace, text? }) → { original, modified, count }   (diff de prévia)
 *   search:replaceText(text, opts & { replace, only? }) → { text, count, stale, edits }
 *     Para arquivos abertos com alterações: o renderer aplica `edits` no modelo do Monaco.
 *
 * Todo caminho passa pelo guard da janela que pediu (assertAllowed). Pasta remota (ssh://):
 * candidatos via `rg -l`/`grep -rl` no host, leitura/escrita pelo provider SSH da janela.
 * deps: { guard | guardFor, getFilesExclude?, history? }
 */

const path = require('node:path');
const fsp = require('node:fs/promises');
const { guardResolver } = require('../lib/window-guards');
const { DEFAULT_FILES_EXCLUDE, normalizeFilesExclude, isExcludedName } = require('../lib/files-exclude');
const { providerFor, isRemote, runAsOwner, remoteRelative } = require('../workspace/provider-for');
const remoteSearch = require('../remote/search');
const defaultHistory = require('../modules/history');
const tm = require('../modules/search/text-match');

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', '.cache', '.next', '.nuxt', 'coverage', 'build', 'dist-electron', '.idea', '.vscode']);
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_MATCHES = 2000;
const MAX_FILES_SCANNED = 20000;
const MAX_DEPTH = 20;
const CONCURRENCY = 8;
const UNDO_MAX_BYTES = 64 * 1024 * 1024;

const REASONS = {
  binary: 'arquivo binário',
  unsupported: 'codificação não suportada (só UTF-8/UTF-16)',
  large: 'arquivo maior que 5 MB',
  missing: 'arquivo não encontrado',
  none: 'nenhuma ocorrência',
  changed: 'o arquivo mudou depois da substituição',
};

function matcherOptions(opts = {}) {
  return {
    query: opts.query,
    isRegex: !!opts.isRegex,
    matchCase: !!opts.matchCase,
    wholeWord: !!opts.wholeWord,
  };
}

/** Roda fn sobre os itens com no máximo `n` em paralelo; para quando stop() for true. */
async function pool(items, n, fn, stop = () => false) {
  let i = 0;
  const worker = async () => {
    while (i < items.length && !stop()) {
      const item = items[i++];
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

function relOf(root, p) {
  if (isRemote(root)) return remoteRelative(root, p) || p;
  return path.relative(root, p).split(path.sep).join('/');
}

function register(ipcMain, { guard, guardFor, getFilesExclude = () => DEFAULT_FILES_EXCLUDE, history = defaultHistory } = {}) {
  const guardOf = guardResolver({ guard, guardFor });
  const excluded = (name) => isExcludedName(name, normalizeFilesExclude(getFilesExclude()));
  const running = new Map(); // sender id → token da busca em andamento
  const lastOps = new Map(); // sender id → { id, entries: [{ abs, before, after }] }
  let opSeq = 0;

  const senderId = (sender) => (sender && sender.id !== undefined ? sender.id : null);

  async function readText(prov, abs) {
    let st;
    try { st = await prov.stat(abs); } catch { return { reason: 'missing' }; }
    if (!st.isFile) return { reason: 'missing' };
    if (st.size > MAX_FILE_BYTES) return { reason: 'large' };
    const buf = await prov.readFile(abs);
    const dec = tm.decodeBuffer(buf);
    if (dec.binary) return { reason: 'binary' };
    if (dec.unsupported) return { reason: 'unsupported' };
    return { buf, text: dec.text, encoding: dec.encoding };
  }

  /** Arquivos locais da pasta (sem as pastas pesadas e os nomes de files.exclude). */
  async function listLocal(root, inScope, token) {
    const out = [];
    async function scan(dir, depth) {
      if (depth > MAX_DEPTH || out.length >= MAX_FILES_SCANNED || token.cancelled) return;
      let entries;
      try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (out.length >= MAX_FILES_SCANNED || token.cancelled) return;
        if (excluded(e.name)) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (SKIP_DIRS.has(e.name) || (e.name.startsWith('.') && e.name !== '.github')) continue;
          await scan(full, depth + 1);
        } else if (e.isFile() || e.isSymbolicLink()) {
          if (inScope(relOf(root, full))) out.push(full);
        }
      }
    }
    await scan(root, 0);
    return out;
  }

  /** Candidatos no host remoto (superconjunto; o casamento exato é feito aqui). */
  async function listRemote(root, prov, opts) {
    const globs = [];
    for (const g of tm.splitPatterns(opts.include).map((s) => s.trim()).filter(Boolean)) globs.push(g);
    for (const g of tm.splitPatterns(opts.exclude).map((s) => s.trim()).filter(Boolean)) globs.push(`!${g}`);
    const script = remoteSearch.buildCandidatesScript(prov.pathOf(root), opts.query, remoteSearch.CANDIDATE_LIMIT, {
      ignoreCase: !opts.matchCase, regex: !!opts.isRegex, globs,
    });
    const res = await prov.execRaw(script, { timeoutMs: 60_000 });
    return remoteSearch.parseFileList(res.stdout)
      .filter((rel) => !rel.split('/').some((seg) => excluded(seg) || SKIP_DIRS.has(seg)))
      .map((rel) => prov.join(root, rel));
  }

  async function find(sender, rootArg, opts = {}) {
    if (typeof rootArg !== 'string' || !rootArg) throw new Error('Abra uma pasta primeiro.');
    const root = guardOf(sender).assertAllowed(rootArg);
    const re = tm.buildMatcher(matcherOptions(opts));
    const inScope = tm.compileScope(opts.include, opts.exclude);
    const withReplace = typeof opts.replace === 'string';
    const maxMatches = Math.min(Math.max(Number(opts.maxMatches) || MAX_MATCHES, 1), MAX_MATCHES);
    const overlays = opts.overlays && typeof opts.overlays === 'object' ? opts.overlays : {};

    const id = senderId(sender);
    const prev = running.get(id);
    if (prev) prev.cancelled = true;
    const token = { cancelled: false };
    running.set(id, token);

    try {
      const prov = providerFor(root, sender);
      const files = isRemote(root) ? await listRemote(root, prov, opts) : await listLocal(root, inScope, token);
      // Arquivos abertos com alterações entram mesmo que o disco não tenha a ocorrência.
      const seen = new Set(files);
      for (const p of Object.keys(overlays)) {
        if (seen.has(p) || typeof overlays[p] !== 'string') continue;
        const rel = relOf(root, p);
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !inScope(rel)) continue;
        if (!guardOf(sender).isAllowed?.(p)) continue;
        files.push(p);
      }

      const results = new Map();
      let total = 0;
      let skipped = 0;
      let truncated = files.length >= (isRemote(root) ? remoteSearch.CANDIDATE_LIMIT : MAX_FILES_SCANNED);
      await pool(files, CONCURRENCY, async (file) => {
        const rel = relOf(root, file);
        if (!inScope(rel)) return;
        let text;
        if (typeof overlays[file] === 'string') text = overlays[file];
        else {
          try {
            const r = await readText(prov, file);
            if (r.reason) { skipped++; return; }
            text = r.text;
          } catch { skipped++; return; }
        }
        if (token.cancelled || total >= maxMatches) return;
        const found = tm.findMatches(text, re, { max: maxMatches - total });
        if (!found.length) return;
        total += found.length;
        if (total >= maxMatches) truncated = true;
        results.set(file, {
          path: file,
          rel,
          matches: found.map((m) => ({
            line: m.line, col: m.col, len: m.len,
            ...tm.previewOf(m.lineText, m.col, m.len),
            ...(withReplace ? { replacement: tm.replacementFor(m.lineText, re, m.col, opts.replace, !!opts.isRegex) ?? '' } : {}),
          })),
        });
      }, () => token.cancelled || total >= maxMatches);

      if (token.cancelled) return { cancelled: true, files: [], total: 0 };
      const ordered = [...results.values()].sort((a, b) => a.rel.localeCompare(b.rel));
      return { files: ordered, total, truncated, scanned: files.length, skipped };
    } finally {
      if (running.get(id) === token) running.delete(id);
    }
  }

  async function replace(sender, rootArg, opts = {}) {
    if (typeof rootArg !== 'string' || !rootArg) throw new Error('Abra uma pasta primeiro.');
    guardOf(sender).assertAllowed(rootArg);
    if (typeof opts.replace !== 'string') throw new Error('Texto de substituição ausente.');
    const re = tm.buildMatcher(matcherOptions(opts));
    const targets = Array.isArray(opts.targets) ? opts.targets : [];
    const out = { opId: null, files: 0, count: 0, stale: 0, written: [], skipped: [] };
    const entries = [];
    let undoBytes = 0;
    for (const t of targets) {
      const p = t && typeof t.path === 'string' ? t.path : null;
      if (!p) continue;
      const abs = guardOf(sender).assertAllowed(p);
      const prov = providerFor(abs, sender);
      let r;
      try { r = await readText(prov, abs); } catch (e) { out.skipped.push({ path: p, reason: e.message }); continue; }
      if (r.reason) { out.skipped.push({ path: p, reason: REASONS[r.reason] }); continue; }
      const only = Array.isArray(t.only) ? t.only : null;
      const res = tm.replaceInText(r.text, re, opts.replace, { isRegex: !!opts.isRegex, only });
      out.stale += res.stale;
      if (!res.count) { out.skipped.push({ path: p, reason: REASONS.none }); continue; }
      const after = tm.encodeText(res.text, r.encoding);
      // Histórico local antes de sobrescrever (remoto: com o conteúdo lido no host).
      history.recordBefore(abs, 'substituir', { content: r.buf });
      await prov.writeFile(abs, after);
      out.files++;
      out.count += res.count;
      out.written.push(p);
      undoBytes += r.buf.length + after.length;
      if (undoBytes <= UNDO_MAX_BYTES) entries.push({ abs, path: p, before: r.buf, after });
    }
    if (entries.length && undoBytes <= UNDO_MAX_BYTES) {
      out.opId = `rep-${++opSeq}`;
      lastOps.set(senderId(sender), { id: out.opId, entries });
    }
    return out;
  }

  async function undoReplace(sender, opId) {
    const op = lastOps.get(senderId(sender));
    if (!op || op.id !== opId) throw new Error('Nada para desfazer (a substituição é antiga demais ou já foi desfeita).');
    lastOps.delete(senderId(sender));
    const out = { restored: [], skipped: [] };
    for (const e of op.entries) {
      const abs = guardOf(sender).assertAllowed(e.abs);
      const prov = providerFor(abs, sender);
      let current;
      try { current = await prov.readFile(abs); } catch { out.skipped.push({ path: e.path, reason: REASONS.missing }); continue; }
      if (!Buffer.from(current).equals(e.after)) { out.skipped.push({ path: e.path, reason: REASONS.changed }); continue; }
      history.recordBefore(abs, 'substituir', { content: e.after });
      await prov.writeFile(abs, e.before);
      out.restored.push(e.path);
    }
    return out;
  }

  async function preview(sender, p, opts = {}) {
    if (typeof p !== 'string' || !p) throw new Error('Caminho inválido');
    const re = tm.buildMatcher(matcherOptions(opts));
    let original = typeof opts.text === 'string' ? opts.text : null;
    if (original === null) {
      const abs = guardOf(sender).assertAllowed(p);
      const r = await readText(providerFor(abs, sender), abs);
      if (r.reason) throw new Error(`Sem prévia: ${REASONS[r.reason]}.`);
      original = r.text;
    } else guardOf(sender).assertAllowed(p);
    const res = tm.replaceInText(original, re, String(opts.replace ?? ''), { isRegex: !!opts.isRegex, only: Array.isArray(opts.only) ? opts.only : null });
    return { original, modified: res.text, count: res.count };
  }

  function replaceText(_sender, text, opts = {}) {
    if (typeof text !== 'string') throw new Error('Texto inválido');
    const re = tm.buildMatcher(matcherOptions(opts));
    return tm.replaceInText(text, re, String(opts.replace ?? ''), { isRegex: !!opts.isRegex, only: Array.isArray(opts.only) ? opts.only : null });
  }

  const handlers = { find, replace, undoReplace, preview, replaceText };
  for (const [name, fn] of Object.entries(handlers)) {
    ipcMain.handle(`search:${name}`, (e, ...args) => runAsOwner(e?.sender, () => fn(e?.sender, ...args)));
  }
  return { handlers };
}

module.exports = { register, REASONS };

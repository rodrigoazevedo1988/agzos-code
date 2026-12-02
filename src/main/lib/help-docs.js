/**
 * Central de Ajuda: lê os docs de usuário em src/renderer/help/<slug>.md.
 *
 * Cada doc é descoberto pelo nome do arquivo (não há índice central): basta criar
 * o .md com frontmatter opcional:
 *   ---
 *   title: Título da página
 *   category: Categoria do índice
 *   order: 10
 *   ---
 * Sem title, vale o primeiro "# Título"; sem category, "Geral"; sem order, 999.
 * Imagens ficam em src/renderer/help/img/<slug>/ e são referenciadas como img/<slug>/x.png.
 */

const fs = require('node:fs');
const path = require('node:path');

const HELP_DIR = path.join(__dirname, '..', '..', 'renderer', 'help');
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const DEFAULT_CATEGORY = 'Geral';
const DEFAULT_ORDER = 999;

function isValidSlug(slug) {
  return typeof slug === 'string' && slug.length <= 80 && SLUG_RE.test(slug);
}

function unquote(v) {
  const s = v.trim();
  if (s.length >= 2 && ((s[0] === '"' && s.at(-1) === '"') || (s[0] === "'" && s.at(-1) === "'"))) return s.slice(1, -1);
  return s;
}

/** Frontmatter simples (chave: valor por linha). → { meta, body } */
function parseFrontmatter(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { meta: {}, body: src };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    const value = unquote(kv[2]);
    if (key === 'order') {
      const n = Number(value);
      if (value !== '' && Number.isFinite(n)) meta.order = n;
    } else if (value !== '') {
      meta[key] = value;
    }
  }
  return { meta, body: src.slice(m[0].length).replace(/^\s*\n/, '') };
}

function toDoc(slug, raw) {
  const { meta, body } = parseFrontmatter(raw);
  const h1 = body.match(/^#\s+(.+?)\s*#*\s*$/m);
  return {
    slug,
    title: meta.title || (h1 ? h1[1] : slug),
    category: meta.category || DEFAULT_CATEGORY,
    order: Number.isFinite(meta.order) ? meta.order : DEFAULT_ORDER,
    text: body,
  };
}

/** Todos os docs (com o texto, para a busca), por ordem e título. */
function listDocs(dir = HELP_DIR) {
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const docs = [];
  for (const ent of names) {
    if (!ent.isFile() || !ent.name.endsWith('.md')) continue;
    const slug = ent.name.slice(0, -3);
    if (!isValidSlug(slug)) continue;
    try { docs.push(toDoc(slug, fs.readFileSync(path.join(dir, ent.name), 'utf-8'))); } catch { /* ignora ilegível */ }
  }
  return docs.sort((a, b) => (a.order - b.order) || a.title.localeCompare(b.title, 'pt-BR'));
}

function readDoc(dir = HELP_DIR, slug) {
  if (!isValidSlug(slug)) return null;
  try { return toDoc(slug, fs.readFileSync(path.join(dir, `${slug}.md`), 'utf-8')); } catch { return null; }
}

module.exports = { HELP_DIR, parseFrontmatter, listDocs, readDoc, isValidSlug };

/**
 * Central de Ajuda — funções puras (sem DOM), testáveis em Node.
 * Docs: { slug, title, category, order, text } (vêm de help:list, src/main/lib/help-docs.js).
 */

// Categorias que abrem o índice, nesta ordem; as demais seguem pela menor `order` dos seus docs.
const LEADING_CATEGORIES = ['Primeiros passos', 'Começando'];
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

const byOrder = (a, b) => (a.order - b.order) || a.title.localeCompare(b.title, 'pt-BR');

/** Minúsculas e sem acentos (para busca e âncoras). */
export function fold(text) {
  return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function slugifyHeading(text) {
  return fold(text).replace(/[^a-z0-9\s-]/g, ' ').trim().replace(/[\s-]+/g, '-');
}

/** [{ category, docs }] na ordem do índice. */
export function groupByCategory(docs) {
  const map = new Map();
  for (const d of docs || []) {
    if (!map.has(d.category)) map.set(d.category, []);
    map.get(d.category).push(d);
  }
  const rank = (cat) => {
    const i = LEADING_CATEGORIES.indexOf(cat);
    return i === -1 ? LEADING_CATEGORIES.length : i;
  };
  const minOrder = (list) => Math.min(...list.map((d) => d.order));
  return [...map.entries()]
    .map(([category, list]) => ({ category, docs: [...list].sort(byOrder) }))
    .sort((a, b) => (rank(a.category) - rank(b.category))
      || (minOrder(a.docs) - minOrder(b.docs))
      || a.category.localeCompare(b.category, 'pt-BR'));
}

/** Docs na ordem de leitura (categoria a categoria), base do anterior/próxima. */
export function flatOrder(docs) {
  return groupByCategory(docs).flatMap((g) => g.docs);
}

export function neighbors(order, slug) {
  const i = (order || []).findIndex((d) => d.slug === slug);
  if (i === -1) return { prev: null, next: null };
  return { prev: order[i - 1] || null, next: order[i + 1] || null };
}

/** Texto corrido sem a marcação mais comum do Markdown (para trechos da busca). */
function plain(md) {
  return String(md ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/[*_`>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Busca em título e conteúdo; todos os termos precisam aparecer.
 * → [{ doc, snippet, score }] do mais relevante ao menos.
 */
export function searchDocs(docs, query, { snippetLength = 140 } = {}) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const out = [];
  for (const doc of docs || []) {
    const title = fold(doc.title);
    const body = plain(doc.text);
    const foldedBody = fold(body);
    let score = 0;
    let ok = true;
    for (const t of terms) {
      const inTitle = title.includes(t);
      const count = foldedBody.split(t).length - 1;
      if (!inTitle && !count) { ok = false; break; }
      score += (inTitle ? 10 : 0) + Math.min(count, 5);
    }
    if (!ok) continue;
    // fold() preserva o comprimento em texto NFC comum: o índice vale para o original.
    const at = foldedBody.indexOf(terms[0]);
    let snippet;
    if (at === -1) {
      snippet = body.slice(0, snippetLength);
    } else {
      let start = Math.max(0, at - Math.floor(snippetLength / 3));
      // Começa numa palavra inteira (sem pontuação solta no início).
      if (start > 0) {
        const space = body.indexOf(' ', start);
        if (space !== -1 && space < at) start = space + 1;
        while (start < at && /[\s,.;:!?)]/.test(body[start])) start++;
      }
      snippet = (start > 0 ? '…' : '') + body.slice(start, start + snippetLength).trim();
    }
    if (body.length > snippetLength && !snippet.endsWith('…')) snippet += '…';
    out.push({ doc, snippet, score });
  }
  return out.sort((a, b) => (b.score - a.score) || byOrder(a.doc, b.doc));
}

/** 'help:slug#ancora' → { slug, anchor } ou null. */
export function parseHelpHref(href) {
  if (typeof href !== 'string' || !href.startsWith('help:')) return null;
  const [slug, anchor = ''] = href.slice(5).split('#');
  if (!SLUG_RE.test(slug)) return null;
  return { slug, anchor };
}

/**
 * Caminho de imagem do doc → URL dentro de src/renderer/help/ (relativo a index.html).
 * data: passa; remoto ou fora da pasta help → null (a imagem é removida).
 */
export function resolveHelpAsset(src, baseHref) {
  const s = String(src ?? '').trim();
  if (!s) return null;
  if (/^data:image\//i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('//') || s.startsWith('/')) return null;
  const helpBase = new URL('help/', baseHref);
  const url = new URL(s, helpBase);
  if (!url.href.startsWith(helpBase.href)) return null;
  return url.href;
}

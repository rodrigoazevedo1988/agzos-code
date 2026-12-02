/**
 * Funções puras do seletor de repositórios do GitHub (busca, filtros,
 * ordenação, donos, datas relativas). Sem DOM — testadas em node --test.
 */

export const REPO_KINDS = [
  { value: 'all', label: 'Todos' },
  { value: 'private', label: 'Privados' },
  { value: 'public', label: 'Públicos' },
  { value: 'fork', label: 'Forks' },
  { value: 'archived', label: 'Arquivados' },
];

export const REPO_SORTS = [
  { value: 'updated', label: 'Atualizados recentemente' },
  { value: 'name', label: 'Nome (A–Z)' },
  { value: 'stars', label: 'Mais estrelas' },
];

/** Minúsculo e sem acento, para a busca. */
export function fold(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function matchesKind(r, kind) {
  switch (kind) {
    case 'private': return r.private;
    case 'public': return !r.private;
    case 'fork': return r.fork;
    case 'archived': return r.archived;
    default: return true;
  }
}

/**
 * Filtra e ordena.
 * opts: { query, kind: all|private|public|fork|archived, owner: login|'' , sort: updated|name|stars }
 * Busca: todos os termos precisam aparecer em nome, dono/nome ou descrição.
 */
export function filterRepos(repos, { query = '', kind = 'all', owner = '', sort = 'updated' } = {}) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const ownerKey = fold(owner);
  const out = (repos || []).filter((r) => {
    if (!matchesKind(r, kind)) return false;
    if (ownerKey && fold(r.owner) !== ownerKey) return false;
    if (!terms.length) return true;
    const hay = `${fold(r.fullName)} ${fold(r.description)}`;
    return terms.every((t) => hay.includes(t));
  });
  const byName = (a, b) => fold(a.fullName).localeCompare(fold(b.fullName));
  const time = (r) => (r.updatedAt ? Date.parse(r.updatedAt) || 0 : 0);
  if (sort === 'name') out.sort(byName);
  else if (sort === 'stars') out.sort((a, b) => (b.stars - a.stars) || byName(a, b));
  else out.sort((a, b) => (time(b) - time(a)) || byName(a, b));
  // Com busca, quem casa no nome do repositório vem primeiro (ordem estável).
  if (terms.length) {
    const inName = (r) => terms.every((t) => fold(r.name).includes(t));
    const first = out.filter(inName);
    const rest = out.filter((r) => !inName(r));
    return [...first, ...rest];
  }
  return out;
}

/**
 * Donos distintos (usuário e organizações), com contagem.
 * `me` (login da conta) vem primeiro; o resto em ordem alfabética.
 */
export function repoOwners(repos, me = '') {
  const map = new Map();
  for (const r of repos || []) {
    const key = fold(r.owner);
    const cur = map.get(key) || { login: r.owner, type: r.ownerType || 'user', count: 0 };
    cur.count += 1;
    map.set(key, cur);
  }
  const meKey = fold(me);
  return [...map.values()].sort((a, b) => {
    if (fold(a.login) === meKey) return -1;
    if (fold(b.login) === meKey) return 1;
    return fold(a.login).localeCompare(fold(b.login));
  });
}

/** "há 3 dias", "há 2 meses"… (pt-BR). */
export function relativeTime(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const diff = Math.round((t - now) / 1000);
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
  if (abs < 60) return 'agora mesmo';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  if (abs < 86400 * 365) return rtf.format(Math.round(diff / (86400 * 30)), 'month');
  return rtf.format(Math.round(diff / (86400 * 365)), 'year');
}

/** Nome da pasta que o `git clone` vai criar a partir da URL. */
export function repoDirName(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  return u.replace(/[\\/]+$/, '').replace(/\.git$/i, '').split(/[\\/:]/).pop() || '';
}

/**
 * Lista TODOS os repositórios acessíveis por uma conta GitHub (próprios,
 * de colaborador e de organizações), seguindo a paginação do cabeçalho `Link`.
 * Cache curto por conta. Sem dependência do Electron; o token não sai daqui.
 */

const { GitHubError } = require('./api');

const REPOS_PATH = '/user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=100';
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_PAGES = 100; // 10 mil repositórios: trava de segurança contra loop de paginação

/** Só o que a UI precisa; nunca inclui token nem URLs com credencial. */
function normalizeRepo(r) {
  if (!r || typeof r !== 'object' || !r.full_name) return null;
  const [ownerFromName] = String(r.full_name).split('/');
  return {
    id: r.id,
    name: r.name || String(r.full_name).split('/')[1] || '',
    fullName: r.full_name,
    owner: r.owner?.login || ownerFromName,
    ownerType: r.owner?.type === 'Organization' ? 'org' : 'user',
    description: r.description || '',
    private: !!r.private,
    fork: !!r.fork,
    archived: !!r.archived,
    language: r.language || null,
    stars: Number(r.stargazers_count) || 0,
    updatedAt: r.pushed_at && r.updated_at
      ? (r.pushed_at > r.updated_at ? r.pushed_at : r.updated_at)
      : (r.updated_at || r.pushed_at || null),
    cloneUrl: r.clone_url || `https://github.com/${r.full_name}.git`,
    sshUrl: r.ssh_url || null,
    htmlUrl: r.html_url || `https://github.com/${r.full_name}`,
    defaultBranch: r.default_branch || null,
  };
}

/**
 * Percorre todas as páginas. → { repos, scopes }
 * scopes: escopos do token clássico (X-OAuth-Scopes) ou null (token fine-grained).
 */
async function listAllRepos(api, { maxPages = MAX_PAGES } = {}) {
  const seen = new Set();
  const repos = [];
  let url = REPOS_PATH;
  let scopes = null;
  for (let page = 0; url && page < maxPages; page += 1) {
    const res = await api.getPage(url);
    if (page === 0) scopes = res.scopes;
    if (!Array.isArray(res.data)) throw new GitHubError('Resposta inesperada do GitHub ao listar repositórios.', { kind: 'api' });
    for (const raw of res.data) {
      const r = normalizeRepo(raw);
      if (!r || seen.has(r.fullName.toLowerCase())) continue;
      seen.add(r.fullName.toLowerCase());
      repos.push(r);
    }
    url = res.next;
  }
  return { repos, scopes };
}

/**
 * Aviso quando o token clássico não tem `repo` (só públicos aparecem).
 * Token fine-grained (scopes null) não tem como ser checado daqui.
 */
function scopeWarning(scopes, login) {
  if (!Array.isArray(scopes)) return null;
  if (scopes.includes('repo')) return null;
  return `O token da conta @${login || '?'} não tem o escopo "repo": só repositórios públicos aparecem. `
    + 'Gere um token com os escopos "repo" e "read:user" e adicione a conta de novo em Configurações → Git & GitHub.';
}

/**
 * Serviço com cache por conta.
 * apiFor(account) → cliente da API; getAccount(id) → conta | null.
 */
function createReposService({ apiFor, getAccount, ttlMs = CACHE_TTL_MS, now = () => Date.now() }) {
  const cache = new Map(); // accountId → { at, repos, warning }
  const inflight = new Map(); // accountId → Promise

  async function list(accountId, { force = false } = {}) {
    const id = String(accountId || '');
    const account = getAccount(id);
    if (!account) throw new GitHubError('Conta GitHub não encontrada. Adicione-a em Configurações → Git & GitHub.', { kind: 'no-account' });
    const hit = cache.get(id);
    if (!force && hit && now() - hit.at < ttlMs) {
      return { repos: hit.repos, fetchedAt: hit.at, cached: true, warning: hit.warning, login: account.login };
    }
    if (inflight.has(id)) return inflight.get(id);
    const p = (async () => {
      try {
        const { repos, scopes } = await listAllRepos(apiFor(account));
        const entry = { at: now(), repos, warning: scopeWarning(scopes, account.login) };
        cache.set(id, entry);
        return { repos, fetchedAt: entry.at, cached: false, warning: entry.warning, login: account.login };
      } catch (e) {
        if (e && e.status === 403 && e.kind !== 'rate') {
          throw new GitHubError(
            `O GitHub recusou listar os repositórios de @${account.login}. Verifique se o token tem o escopo "repo" `
            + '(ou, em token fine-grained, acesso de leitura a "Metadata" e aos repositórios desejados) e adicione a conta de novo em Configurações → Git & GitHub.',
            { status: 403, kind: 'forbidden' },
          );
        }
        throw e;
      } finally {
        inflight.delete(id);
      }
    })();
    inflight.set(id, p);
    return p;
  }

  return {
    list,
    invalidate(accountId) {
      if (accountId == null) cache.clear();
      else cache.delete(String(accountId));
    },
  };
}

module.exports = { normalizeRepo, listAllRepos, scopeWarning, createReposService, REPOS_PATH, CACHE_TTL_MS };

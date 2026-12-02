const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { createGitHubApi, parseLinkNext } = require('../../src/main/github/api');
const { listAllRepos, normalizeRepo, scopeWarning, createReposService, REPOS_PATH } = require('../../src/main/github/repos');

const loadUtils = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/github-repos-utils.js')).href);

const BASE = 'https://api.test';

function raw(fullName, extra = {}) {
  const [owner, name] = fullName.split('/');
  return {
    id: fullName.length, name, full_name: fullName, owner: { login: owner, type: extra.org ? 'Organization' : 'User' },
    private: false, fork: false, archived: false, description: '', language: 'JavaScript', stargazers_count: 0,
    updated_at: '2026-01-01T00:00:00Z', pushed_at: '2026-01-01T00:00:00Z',
    clone_url: `https://github.com/${fullName}.git`, html_url: `https://github.com/${fullName}`, ...extra,
  };
}

/** fetch falso: responde páginas por URL completa, com Link e X-OAuth-Scopes. */
function pagedFetch(pages, { scopes = 'repo, read:user', status = 200, body } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, auth: init.headers.Authorization });
    const u = new URL(url);
    const page = Number(u.searchParams.get('page') || 1);
    const items = pages[page - 1] || [];
    const headers = new Map();
    if (page < pages.length) {
      const next = new URL(url); next.searchParams.set('page', String(page + 1));
      const last = new URL(url); last.searchParams.set('page', String(pages.length));
      headers.set('link', `<${next}>; rel="next", <${last}>; rel="last"`);
    }
    if (scopes != null) headers.set('x-oauth-scopes', scopes);
    return {
      ok: status < 400, status,
      headers: { get: (k) => headers.get(k.toLowerCase()) ?? null },
      text: async () => JSON.stringify(body ?? items),
    };
  };
  return { fetchImpl, calls };
}

test('parseLinkNext: acha rel="next" e ignora o resto', () => {
  assert.equal(parseLinkNext('<https://api.github.com/user/repos?page=2>; rel="next", <https://api.github.com/user/repos?page=5>; rel="last"'), 'https://api.github.com/user/repos?page=2');
  assert.equal(parseLinkNext('<https://x/?page=1>; rel="prev", <https://x/?page=1>; rel="first"'), null);
  assert.equal(parseLinkNext(null), null);
  assert.equal(parseLinkNext(''), null);
});

test('listAllRepos: percorre todas as páginas pelo Link, sem duplicar, com affiliation completa', async () => {
  const p1 = Array.from({ length: 100 }, (_, i) => raw(`eu/r${i}`));
  const p2 = Array.from({ length: 100 }, (_, i) => raw(`org/o${i}`, { org: true, private: true }));
  const p3 = [raw('outro/colab'), raw('eu/r0')]; // r0 repetido
  const { fetchImpl, calls } = pagedFetch([p1, p2, p3]);
  const api = createGitHubApi({ token: 'tk', fetchImpl, base: BASE });
  const { repos, scopes } = await listAllRepos(api);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, `${BASE}${REPOS_PATH}`);
  assert.match(calls[0].url, /affiliation=owner,collaborator,organization_member/);
  assert.match(calls[0].url, /per_page=100/);
  assert.ok(calls.every((c) => c.auth === 'Bearer tk'));
  assert.equal(repos.length, 201);
  assert.deepEqual(scopes, ['repo', 'read:user']);
  const o = repos.find((r) => r.fullName === 'org/o3');
  assert.equal(o.private, true);
  assert.equal(o.ownerType, 'org');
});

test('getPage: não segue Link para outra origem (token não vaza)', async () => {
  const fetchImpl = async () => ({
    ok: true, status: 200,
    headers: { get: (k) => (k === 'link' ? '<https://evil.example/user/repos?page=2>; rel="next"' : null) },
    text: async () => '[]',
  });
  const api = createGitHubApi({ token: 'tk', fetchImpl, base: BASE });
  await assert.rejects(() => listAllRepos(api), /outro endereço/);
});

test('normalizeRepo: só campos públicos, data mais recente entre push e update', () => {
  const r = normalizeRepo(raw('a/b', { pushed_at: '2026-03-01T00:00:00Z', updated_at: '2026-02-01T00:00:00Z', stargazers_count: 7, archived: true, fork: true }));
  assert.equal(r.updatedAt, '2026-03-01T00:00:00Z');
  assert.equal(r.stars, 7);
  assert.equal(r.archived, true);
  assert.equal(r.fork, true);
  assert.equal(r.cloneUrl, 'https://github.com/a/b.git');
  assert.equal(normalizeRepo(null), null);
  assert.equal(normalizeRepo({}), null);
});

test('scopeWarning: token clássico sem repo avisa; fine-grained (null) não', () => {
  assert.match(scopeWarning(['read:user'], 'eu'), /escopo "repo"/);
  assert.equal(scopeWarning(['repo', 'read:user'], 'eu'), null);
  assert.equal(scopeWarning(null, 'eu'), null);
});

test('createReposService: cache de 5 min por conta, force ignora, 403 explica o escopo', async () => {
  let t = 1000;
  let n = 0;
  const accountsById = { a1: { id: 'a1', login: 'eu' }, a2: { id: 'a2', login: 'sem' } };
  const svc = createReposService({
    now: () => t,
    getAccount: (id) => accountsById[id] || null,
    apiFor: (acc) => {
      if (acc.id === 'a2') {
        return { getPage: async () => { const e = new Error('Sem permissão'); e.status = 403; e.kind = 'forbidden'; throw e; } };
      }
      return { getPage: async () => { n += 1; return { data: [raw('eu/x')], next: null, scopes: ['public_repo'] }; } };
    },
  });
  const r1 = await svc.list('a1');
  assert.equal(r1.cached, false);
  assert.equal(r1.repos.length, 1);
  assert.match(r1.warning, /escopo "repo"/);
  const r2 = await svc.list('a1');
  assert.equal(r2.cached, true);
  assert.equal(n, 1);
  t += 5 * 60 * 1000 + 1;
  await svc.list('a1');
  assert.equal(n, 2);
  await svc.list('a1', { force: true });
  assert.equal(n, 3);
  svc.invalidate('a1');
  await svc.list('a1');
  assert.equal(n, 4);
  await assert.rejects(() => svc.list('a2'), /escopo "repo"/);
  await assert.rejects(() => svc.list('nada'), /Conta GitHub não encontrada/);
});

test('createReposService: chamadas simultâneas compartilham a mesma busca', async () => {
  let n = 0;
  const svc = createReposService({
    getAccount: () => ({ id: 'a', login: 'eu' }),
    apiFor: () => ({ getPage: async () => { n += 1; await new Promise((r) => setTimeout(r, 10)); return { data: [], next: null, scopes: null }; } }),
  });
  await Promise.all([svc.list('a'), svc.list('a'), svc.list('a')]);
  assert.equal(n, 1);
});

const SAMPLE = [
  { name: 'agzos-code', fullName: 'eu/agzos-code', owner: 'eu', ownerType: 'user', description: 'IDE Electron', private: true, fork: false, archived: false, stars: 3, updatedAt: '2026-11-30T00:00:00Z' },
  { name: 'site', fullName: 'acme/site', owner: 'acme', ownerType: 'org', description: 'Site institucional da Acme', private: false, fork: false, archived: false, stars: 50, updatedAt: '2026-10-01T00:00:00Z' },
  { name: 'react', fullName: 'eu/react', owner: 'eu', ownerType: 'user', description: 'Fork do React', private: false, fork: true, archived: false, stars: 0, updatedAt: '2025-01-01T00:00:00Z' },
  { name: 'velho', fullName: 'acme/velho', owner: 'acme', ownerType: 'org', description: 'Código antigo (agzos)', private: true, fork: false, archived: true, stars: 1, updatedAt: '2024-01-01T00:00:00Z' },
];

test('filterRepos: busca por nome, dono e descrição (sem acento), nome primeiro', async () => {
  const { filterRepos } = await loadUtils();
  assert.deepEqual(filterRepos(SAMPLE, { query: 'agzos' }).map((r) => r.fullName), ['eu/agzos-code', 'acme/velho']);
  assert.deepEqual(filterRepos(SAMPLE, { query: 'ACME' }).map((r) => r.fullName), ['acme/site', 'acme/velho']);
  assert.deepEqual(filterRepos(SAMPLE, { query: 'codigo antigo' }).map((r) => r.fullName), ['acme/velho']);
  assert.deepEqual(filterRepos(SAMPLE, { query: 'institucional' }).map((r) => r.fullName), ['acme/site']);
  assert.equal(filterRepos(SAMPLE, { query: 'nada-disso' }).length, 0);
});

test('filterRepos: filtros por tipo e dono, ordenações', async () => {
  const { filterRepos } = await loadUtils();
  const names = (o) => filterRepos(SAMPLE, o).map((r) => r.fullName);
  assert.deepEqual(names({}), ['eu/agzos-code', 'acme/site', 'eu/react', 'acme/velho']);
  assert.deepEqual(names({ kind: 'private' }), ['eu/agzos-code', 'acme/velho']);
  assert.deepEqual(names({ kind: 'public' }), ['acme/site', 'eu/react']);
  assert.deepEqual(names({ kind: 'fork' }), ['eu/react']);
  assert.deepEqual(names({ kind: 'archived' }), ['acme/velho']);
  assert.deepEqual(names({ owner: 'ACME' }), ['acme/site', 'acme/velho']);
  assert.deepEqual(names({ owner: 'eu', kind: 'private' }), ['eu/agzos-code']);
  assert.deepEqual(names({ sort: 'name' }), ['acme/site', 'acme/velho', 'eu/agzos-code', 'eu/react']);
  assert.deepEqual(names({ sort: 'stars' }), ['acme/site', 'eu/agzos-code', 'acme/velho', 'eu/react']);
});

test('repoOwners: conta primeiro, depois orgs em ordem, com contagem', async () => {
  const { repoOwners } = await loadUtils();
  const o = repoOwners(SAMPLE, 'eu');
  assert.deepEqual(o.map((x) => [x.login, x.count, x.type]), [['eu', 2, 'user'], ['acme', 2, 'org']]);
});

test('relativeTime e repoDirName', async () => {
  const { relativeTime, repoDirName } = await loadUtils();
  const now = Date.parse('2026-12-02T12:00:00Z');
  assert.equal(relativeTime('2026-12-02T11:59:30Z', now), 'agora mesmo');
  assert.match(relativeTime('2026-11-29T12:00:00Z', now), /3 dias/);
  assert.match(relativeTime('2025-12-01T12:00:00Z', now), /ano/);
  assert.equal(relativeTime('', now), '');
  assert.equal(repoDirName('https://github.com/a/b.git'), 'b');
  assert.equal(repoDirName('git@github.com:a/c.git'), 'c');
  assert.equal(repoDirName(''), '');
});

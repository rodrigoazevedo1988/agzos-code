/**
 * Clonar a partir da lista de repositórios do GitHub (API falsa local).
 * AGZOS_HELP_SHOTS=1 grava as capturas usadas em src/renderer/help/github-clonar.md.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { test, expect } = require('@playwright/test');
const { launchApp, readSettings } = require('./helpers');

const HELP_SHOTS = process.env.AGZOS_HELP_SHOTS === '1'
  ? path.join(__dirname, '..', '..', 'src', 'renderer', 'help', 'img', 'github-clonar')
  : null;
if (HELP_SHOTS) fs.mkdirSync(HELP_SHOTS, { recursive: true });
async function helpShot(locator, name) {
  if (HELP_SHOTS) await locator.screenshot({ path: path.join(HELP_SHOTS, `${name}.png`) });
}

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Agzos Teste', GIT_AUTHOR_EMAIL: 'teste@agzos.local',
  GIT_COMMITTER_NAME: 'Agzos Teste', GIT_COMMITTER_EMAIL: 'teste@agzos.local',
};
const gitEnv = { ...process.env, ...IDENTITY, GIT_TERMINAL_PROMPT: '0' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf-8' }).trim();
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

function repo(fullName, extra = {}) {
  const [owner, name] = fullName.split('/');
  return {
    id: Math.floor(Math.random() * 1e9), name, full_name: fullName,
    owner: { login: owner, type: extra.org ? 'Organization' : 'User' },
    private: false, fork: false, archived: false, description: `Projeto ${name}`, language: 'TypeScript',
    stargazers_count: 0, updated_at: '2026-06-01T00:00:00Z', pushed_at: '2026-06-01T00:00:00Z',
    clone_url: `https://github.com/${fullName}.git`, ssh_url: `git@github.com:${fullName}.git`, html_url: `https://github.com/${fullName}`,
    ...extra,
  };
}

const PAGE1 = Array.from({ length: 100 }, (_, i) => repo(`eu/proj-${String(i).padStart(3, '0')}`));
const PAGE2 = [
  repo('acme/site-privado', { org: true, private: true, description: 'Site institucional da Acme', language: 'Astro', stargazers_count: 12, pushed_at: '2026-11-30T10:00:00Z' }),
  repo('eu/agzos-fork', { fork: true, description: 'Fork para estudo' }),
  repo('eu/velho', { archived: true, description: 'Código antigo' }),
];

function startFakeGitHub() {
  const users = {
    'tok-eu': { id: 303, login: 'eu', name: 'Eu Mesmo', scopes: 'repo, read:user' },
    'tok-pub': { id: 404, login: 'pub', name: 'Só Público', scopes: 'public_repo, read:user' },
  };
  const calls = [];
  const server = http.createServer((req, res) => {
    const auth = (req.headers.authorization || '').replace(/^Bearer /, '');
    calls.push({ method: req.method, url: req.url, auth });
    const user = users[auth];
    const base = `http://127.0.0.1:${server.address().port}`;
    const send = (status, data, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(JSON.stringify(data));
    };
    if (!user) return send(401, { message: 'Bad credentials' });
    if (req.url === '/user') return send(200, { id: user.id, login: user.login, name: user.name });
    if (req.url.startsWith('/user/repos')) {
      const u = new URL(req.url, base);
      const page = Number(u.searchParams.get('page') || 1);
      const scopes = { 'X-OAuth-Scopes': user.scopes };
      if (user.login === 'pub') return send(200, [repo('pub/aberto')], scopes);
      if (page === 1) {
        u.searchParams.set('page', '2');
        return send(200, PAGE1, { ...scopes, Link: `<${base}${u.pathname}${u.search}>; rel="next", <${base}${u.pathname}${u.search}>; rel="last"` });
      }
      return send(200, PAGE2, scopes);
    }
    return send(404, { message: 'Not Found' });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, calls, url: `http://127.0.0.1:${server.address().port}` })));
}

test('Clonar: lista todos os repositórios da conta, busca, filtra e clona o escolhido', async () => {
  const gh = await startFakeGitHub();
  const base = tmp('agzos-ghclone-');
  // "github.com" vira um bare local: a URL do GitHub é clonada sem rede
  const remotes = path.join(base, 'remotes');
  const bare = path.join(remotes, 'acme', 'site-privado.git');
  fs.mkdirSync(path.dirname(bare), { recursive: true });
  git(base, 'init', '-q', '--bare', '--initial-branch=main', bare);
  const seed = path.join(base, 'seed');
  fs.mkdirSync(seed);
  git(seed, 'init', '-q', '--initial-branch=main');
  fs.writeFileSync(path.join(seed, 'index.html'), '<h1>Acme</h1>\n');
  git(seed, 'add', '-A');
  git(seed, 'commit', '-q', '-m', 'site');
  git(seed, 'push', '-q', bare, 'main');
  const gitconfig = path.join(base, 'gitconfig');
  fs.writeFileSync(gitconfig, `[url "${remotes}/"]\n\tinsteadOf = https://github.com/\n`);
  const parent = path.join(base, 'destino');
  fs.mkdirSync(parent);

  const userData = tmp('agzos-ghclone-ud-');
  const b64 = (v) => Buffer.from(`fake:${v}`).toString('base64');
  fs.writeFileSync(path.join(userData, 'secrets.json'), JSON.stringify({ 'github.303': b64('tok-eu'), 'github.404': b64('tok-pub') }));

  const { app, page, errors } = await launchApp({
    userData,
    settings: {
      welcomeSeen: true,
      onboardingCompleted: true,
      github: {
        accounts: [{ id: '303', login: 'eu', name: 'Eu Mesmo' }, { id: '404', login: 'pub', name: 'Só Público' }],
        defaultAccountId: '303',
        repoAccounts: {},
      },
    },
    env: { ...IDENTITY, AGZOS_GITHUB_API: gh.url, GIT_CONFIG_GLOBAL: gitconfig },
  });
  const repoCalls = () => gh.calls.filter((c) => c.url.startsWith('/user/repos')).length;
  try {
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
    }, parent);

    await page.locator('#welcome [data-action="clone"]').click();
    const dlg = page.locator('#git-clone-dialog');
    const picker = dlg.locator('#gh-repo-picker');
    await expect(picker).toBeVisible();
    await expect(dlg.locator('.git-field[data-name="account"] select')).toHaveValue('303');

    // Todas as páginas (100 + 3), com affiliation completa
    await expect(picker.locator('.gh-repos-status')).toContainText('103 repositórios');
    expect(repoCalls()).toBe(2);
    const first = gh.calls.find((c) => c.url.startsWith('/user/repos'));
    expect(first.url).toContain('affiliation=owner,collaborator,organization_member');
    expect(first.url).toContain('per_page=100');
    expect(first.auth).toBe('tok-eu');
    // Mais recente primeiro
    await expect(picker.locator('.gh-repo').first()).toHaveAttribute('data-full-name', 'acme/site-privado');
    await expect(picker.locator('.gh-kind[data-kind="private"] .gh-kind-count')).toHaveText('1');
    await expect(picker.locator('.gh-kind[data-kind="fork"] .gh-kind-count')).toHaveText('1');
    await expect(picker.locator('.gh-kind[data-kind="archived"] .gh-kind-count')).toHaveText('1');
    await helpShot(dlg, 'lista');

    // Busca instantânea (nome, dono, descrição)
    const search = picker.locator('.gh-repos-search input');
    await expect(search).toBeFocused();
    await search.fill('institucional');
    await expect(picker.locator('.gh-repo')).toHaveCount(1);
    await search.fill('ACME');
    await expect(picker.locator('.gh-repo')).toHaveCount(1);
    await expect(picker.locator('.gh-repo .gh-badge-private')).toHaveText('Privado');
    await expect(picker.locator('.gh-repo .gh-repo-meta')).toContainText('Astro');
    await search.fill('proj-04');
    await expect(picker.locator('.gh-repo')).toHaveCount(10);
    await search.fill('');

    // Filtros por tipo e por dono
    await picker.locator('.gh-kind[data-kind="fork"]').click();
    await expect(picker.locator('.gh-repo')).toHaveCount(1);
    await expect(picker.locator('.gh-repo')).toHaveAttribute('data-full-name', 'eu/agzos-fork');
    await picker.locator('.gh-kind[data-kind="public"]').click();
    await expect(picker.locator('.gh-repo')).toHaveCount(102);
    await picker.locator('.gh-kind[data-kind="all"]').click();
    await picker.locator('.gh-repos-owner').selectOption('acme');
    await expect(picker.locator('.gh-repo')).toHaveCount(1);
    await picker.locator('.gh-repos-owner').selectOption('');
    await picker.locator('.gh-repos-sort').selectOption('stars');
    await expect(picker.locator('.gh-repo').first()).toHaveAttribute('data-full-name', 'acme/site-privado');

    // Atualizar ignora o cache
    await picker.locator('.gh-repos-refresh').click();
    await expect.poll(repoCalls).toBe(4);
    await expect(picker.locator('.gh-repos-status')).toContainText('103 repositórios');

    // Conta com token sem "repo": aviso explicando como corrigir
    await dlg.locator('.git-field[data-name="account"] select').selectOption('404');
    await expect(picker.locator('.gh-repos-warning')).toBeVisible();
    await expect(picker.locator('.gh-repos-warning')).toContainText('escopo "repo"');
    await expect(picker.locator('.gh-repo')).toHaveCount(1);
    await dlg.locator('.git-field[data-name="account"] select').selectOption('303');
    await expect(picker.locator('.gh-repos-warning')).toBeHidden();
    expect(repoCalls()).toBe(5); // 303 veio do cache

    // Escolher pela busca + Enter preenche a URL; escolher a pasta; clonar
    await search.fill('site');
    await search.press('Enter');
    await expect(dlg.locator('.git-field[data-name="url"] input')).toHaveValue('https://github.com/acme/site-privado.git');
    await expect(picker.locator('.gh-repo[aria-selected="true"]')).toHaveAttribute('data-full-name', 'acme/site-privado');
    await dlg.locator('.git-field[data-name="parent"] button').click();
    await expect(dlg.locator('.git-field[data-name="parent"] input')).toHaveValue(parent);
    await expect(dlg.locator('.git-field[data-name="parent"] .git-field-hint')).toContainText('site-privado');
    await helpShot(dlg, 'escolhido');
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toHaveCount(0, { timeout: 20000 });
    const dest = path.join(parent, 'site-privado');
    expect(fs.readFileSync(path.join(dest, 'index.html'), 'utf-8')).toBe('<h1>Acme</h1>\n');
    await expect(page.locator('#topbar-workspace')).toContainText('site-privado');
    expect(readSettings(userData).github.repoAccounts['github.com/acme/site-privado']).toBe('303');
    expect(fs.readFileSync(path.join(dest, '.git', 'config'), 'utf-8')).not.toContain('tok-');

    // Token nunca vai ao renderer; reabrir usa o cache
    const raw = await page.evaluate(async () => JSON.stringify(await window.agzos.github.repos('303')));
    expect(raw).not.toContain('tok-');
    expect(JSON.parse(raw).data.cached).toBe(true);
    expect(repoCalls()).toBe(5);

    expect(errors).toEqual([]);
  } finally {
    gh.server.close();
    await app.close();
  }
});

test('Clonar: sem conta GitHub mantém só a URL e convida a conectar', async () => {
  const { app, page, errors } = await launchApp({ settings: { welcomeSeen: true, onboardingCompleted: true } });
  try {
    await page.locator('#welcome [data-action="clone"]').click();
    const dlg = page.locator('#git-clone-dialog');
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('#gh-repo-picker')).toHaveCount(0);
    await expect(dlg.locator('.git-field[data-name="url"] input')).toBeFocused();
    await expect(dlg.locator('.git-field[data-name="url"] .git-field-hint')).toContainText('Conecte uma conta GitHub');
    await dlg.locator('.git-field[data-name="url"] .git-field-hint a').click();
    await expect(dlg).toHaveCount(0);
    await expect(page.locator('.settings-category-item[data-cat="git"]')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

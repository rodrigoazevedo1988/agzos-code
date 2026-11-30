const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launchApp } = require('./helpers');
const { createSshServer, generateKey } = require('../fixtures/ssh-server');
const kh = require('../../src/main/remote/known-hosts');

// 1.2.1: escolher um host no botão `><` conecta e abre o navegador de pastas na
// home do usuário (como o Remote-SSH do VS Code). Servidor ssh2 local; a "home" do
// fixture é a raiz dele (realpath('.')). Fora da raiz o SFTP responde permissão negada.

const userKey = generateKey();

function makeRemoteRoot() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-e2e-browse-')));
  const proj = path.join(root, 'proj');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'outra'));
  fs.writeFileSync(path.join(proj, 'leia-me.md'), '# Remoto\n');
  return { root, proj };
}

function makeHome(port) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-e2e-browse-home-'));
  const ssh = path.join(home, '.ssh');
  fs.mkdirSync(ssh, { mode: 0o700 });
  fs.writeFileSync(path.join(ssh, 'config'), ['Host fixture', '  HostName 127.0.0.1', '  User deploy', `  Port ${port}`, ''].join('\n'), { mode: 0o600 });
  fs.writeFileSync(path.join(ssh, 'id_ed25519'), userKey.private, { mode: 0o600 });
  return home;
}

function trust(home, server) {
  fs.appendFileSync(path.join(home, '.ssh', 'known_hosts'), kh.formatEntry('127.0.0.1', server.port, server.hostPublic));
}

async function launch(home) {
  return launchApp({
    settings: { welcomeSeen: true, onboardingCompleted: true },
    env: { HOME: home, SSH_AUTH_SOCK: '', AGZOS_REMOTE_RETRY_MS: '150' },
  });
}

const pickIds = (page) => page.locator('#cmd-list li').evaluateAll((els) => els.map((e) => e.dataset.pickId));

async function openPicker(page) {
  await page.click('#status-remote-host');
  await expect(page.locator('#cmd-overlay')).toBeVisible();
}

async function typePath(page, value) {
  const input = page.locator('#remote-browser-path');
  await input.fill(value);
  await input.press('Enter');
}

test('SSH: host abre o navegador na home; caminho, filtro, "..", abrir pasta, ações do servidor, desconectar e recente', async () => {
  test.setTimeout(120000);
  const { root, proj } = makeRemoteRoot();
  const server = createSshServer({ root, users: { deploy: { publicKeys: [userKey.public] } } });
  await server.listen();
  const home = makeHome(server.port);
  trust(home, server);
  const { app, page, errors } = await launch(home);
  const browser = page.locator('#remote-browser');
  const rootUri = `ssh://fixture${proj}`;
  try {
    // Janela local: hosts primeiro, sem ações de servidor.
    await openPicker(page);
    expect(await pickIds(page)).toEqual(['host:fixture', 'connect', 'add', 'config']);
    await page.locator('li[data-pick-id="host:fixture"]').click();

    // Navegador na home do usuário no servidor (realpath('.')), sem criar terminal.
    await expect(browser).toBeVisible({ timeout: 15000 });
    await expect(browser).toHaveAttribute('data-path', root);
    await expect(page.locator('#remote-browser-path')).toHaveValue(`${root}/`);
    await expect(page.locator('#remote-browser-list li[data-name="proj"]')).toBeVisible();
    await expect(page.locator('#remote-browser-list li[data-name="outra"]')).toBeVisible();
    expect(await page.evaluate(() => (window.AgzosTerminal ? window.AgzosTerminal.list().length : 0))).toBe(0);

    // Digitar um caminho + Enter navega.
    await typePath(page, proj);
    await expect(browser).toHaveAttribute('data-path', proj);
    // Filtro pela parte depois da última "/"; Enter entra na pasta filtrada.
    await page.locator('#remote-browser-path').fill(`${proj}/sr`);
    await expect(page.locator('#remote-browser-list li')).toHaveCount(1);
    await expect(page.locator('#remote-browser-list li')).toHaveAttribute('data-name', 'src');
    await page.locator('#remote-browser-path').press('Enter');
    await expect(browser).toHaveAttribute('data-path', path.join(proj, 'src'));
    // ".." sobe.
    await page.locator('#remote-browser-list li[data-name=".."]').click();
    await expect(browser).toHaveAttribute('data-path', proj);
    // Permissão negada: continua no navegador, na mesma pasta, com aviso.
    await typePath(page, '/etc');
    await expect(page.locator('#remote-browser-msg')).toHaveText('Permissão negada em /etc.');
    await expect(browser).toHaveAttribute('data-path', proj);
    await expect(page.locator('#remote-browser-path')).toHaveValue(`${proj}/`);
    // "~" volta para a home.
    await typePath(page, '~');
    await expect(browser).toHaveAttribute('data-path', root);
    await expect(page.locator('#remote-browser-msg')).toBeHidden();

    // "Abrir esta pasta": Explorer remoto, status bar SSH: fixture.
    await page.locator('#remote-browser-list li[data-name="proj"]').click();
    await expect(browser).toHaveAttribute('data-path', proj);
    await page.locator('#remote-browser-open').click();
    await expect(browser).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.AgzosState.workspaceRoot)).toBe(rootUri);
    await expect(page.locator('.tree-node[data-path$="/src"]')).toBeVisible();
    await expect(page.locator('#status-remote-host')).toContainText('SSH: fixture');

    // Janela remota: ações do servidor primeiro, depois os hosts.
    await openPicker(page);
    expect(await pickIds(page)).toEqual(['remote:open-folder', 'remote:new-terminal', 'remote:disconnect', 'host:fixture', 'connect', 'add', 'config']);
    // "Abrir outra pasta neste servidor": navegador na pasta-mãe, com o recente deste host no topo.
    await page.locator('li[data-pick-id="remote:open-folder"]').click();
    await expect(browser).toHaveAttribute('data-path', root, { timeout: 15000 });
    await expect(page.locator(`.remote-browser-recent[data-uri="${rootUri}"]`)).toBeVisible();
    await page.locator('#remote-browser-path').press('Escape');
    await expect(browser).toHaveCount(0);

    // "Novo terminal no servidor": sessão com o perfil remoto.
    await page.evaluate(() => (window.AgzosTerminal ? null : import('./scripts/terminal.js').then((m) => m.setupTerminalPanel())));
    await openPicker(page);
    await page.locator('li[data-pick-id="remote:new-terminal"]').click();
    await expect.poll(async () => (await page.evaluate(() => window.AgzosTerminal.list())).map((t) => t.profileId)).toContain('ssh-remote');
    for (const t of await page.evaluate(() => window.AgzosTerminal.list())) await page.evaluate((id) => window.AgzosTerminal.kill(id), t.id);

    // "Desconectar": volta para a janela local vazia e encerra a conexão.
    await openPicker(page);
    await page.locator('li[data-pick-id="remote:disconnect"]').click();
    await expect.poll(() => page.evaluate(() => window.AgzosState.workspaceRoot)).toBeNull();
    await expect.poll(() => page.evaluate(() => window.agzos.remote.list().then((l) => l.filter((c) => c.state === 'connected').length))).toBe(0);
    await expect(page.locator('#status-remote-host')).not.toHaveClass(/connected/);
    await expect(page.locator('#topbar-workspace')).toHaveText('— Sem pasta aberta');

    // Arquivo › Abrir Recente com pasta remota: reconecta e abre direto (sem navegador).
    const recents = await page.evaluate(() => window.agzos.settings.load().then((s) => s.recentFolders));
    expect(recents[0]).toBe(rootUri);
    await page.evaluate(async (u) => (await import('./scripts/command-palette.js')).runCommand('file.openRecent', u), rootUri);
    await expect.poll(() => page.evaluate(() => window.AgzosState.workspaceRoot), { timeout: 15000 }).toBe(rootUri);
    await expect(browser).toHaveCount(0);
    await expect(page.locator('.tree-node[data-path$="/src"]')).toBeVisible();

    // "Abrir em nova janela" pelo navegador.
    await openPicker(page);
    await page.locator('li[data-pick-id="remote:open-folder"]').click();
    await expect(browser).toHaveAttribute('data-path', root, { timeout: 15000 });
    await page.locator('#remote-browser-list li[data-name="outra"]').click();
    await expect(browser).toHaveAttribute('data-path', path.join(root, 'outra'));
    await page.locator('#remote-browser-new-window').click();
    const mains = () => app.windows().filter((w) => w.url().endsWith('renderer/index.html'));
    await expect.poll(() => mains().length, { timeout: 15000 }).toBe(2);
    const page2 = mains().find((w) => w !== page);
    await expect.poll(() => page2.evaluate(() => window.AgzosState?.workspaceRoot).catch(() => null), { timeout: 20000 }).toBe(`ssh://fixture${root}/outra`);
    expect(await page.evaluate(() => window.AgzosState.workspaceRoot)).toBe(rootUri);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    await server.close();
  }
});

test('SSH: "Conectar a um host…" abre o navegador; queda durante a navegação mostra aviso e "Reconectar"', async () => {
  test.setTimeout(90000);
  const { root, proj } = makeRemoteRoot();
  const server = createSshServer({ root, users: { deploy: { publicKeys: [userKey.public] } } });
  await server.listen();
  const home = makeHome(server.port);
  const { app, page } = await launch(home);
  const browser = page.locator('#remote-browser');
  try {
    await openPicker(page);
    await page.locator('li[data-pick-id="connect"]').click();
    const dlg = page.locator('#ssh-connect-dialog');
    await expect(dlg).toBeVisible();
    await dlg.locator('input').first().fill(`deploy@127.0.0.1:${server.port}`);
    await dlg.locator('button[type="submit"]').click();
    // Host desconhecido: o mesmo diálogo de host key da pasta remota.
    const hk = page.locator('#remote-hostkey-dialog');
    await expect(hk).toBeVisible({ timeout: 15000 });
    await hk.locator('button[type="submit"]').click();
    await expect(browser).toHaveAttribute('data-path', root, { timeout: 15000 });

    // Queda: o navegador avisa e oferece "Reconectar" depois das tentativas automáticas.
    const closing = server.stopListening();
    server.dropAll();
    await closing;
    const msg = page.locator('#remote-browser-msg');
    await expect(msg).toContainText(/Conexão com .+ perdida/, { timeout: 15000 });
    await expect(page.locator('#remote-browser-reconnect')).toBeVisible({ timeout: 15000 });
    await expect(browser).toBeVisible();
    await server.listen(server.port);
    await page.locator('#remote-browser-reconnect').click();
    await expect(msg).toBeHidden({ timeout: 15000 });
    await typePath(page, proj);
    await expect(browser).toHaveAttribute('data-path', proj, { timeout: 15000 });
  } finally {
    await app.close();
    await server.close();
  }
});

test('SSH: servidor sem SFTP explica o problema e não abre o navegador', async () => {
  test.setTimeout(60000);
  const { root } = makeRemoteRoot();
  const server = createSshServer({ root, allowSftp: false, users: { deploy: { publicKeys: [userKey.public] } } });
  await server.listen();
  const home = makeHome(server.port);
  trust(home, server);
  const { app, page } = await launch(home);
  try {
    await openPicker(page);
    await page.locator('li[data-pick-id="host:fixture"]').click();
    await expect(page.locator('.toast.error').filter({ hasText: 'não oferece SFTP' })).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.toast.error').filter({ hasText: 'subsystem request failed' })).toBeVisible();
    await expect(page.locator('#remote-browser')).toHaveCount(0);
    expect(await page.evaluate(() => window.AgzosState.workspaceRoot)).toBeNull();
  } finally {
    await app.close();
    await server.close();
  }
});

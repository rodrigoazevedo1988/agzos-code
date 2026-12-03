const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launchApp } = require('./helpers');
const { createSshServer, generateKey } = require('../fixtures/ssh-server');
const kh = require('../../src/main/remote/known-hosts');

// 1.2.5: Explorer de pasta remota (SSH) mais rápido e "Expandir todas as pastas"
// no host. Servidor ssh2 local com latência simulada por requisição SFTP.

const userKey = generateKey();
const LATENCY = 20;

function makeRemoteRoot() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-e2e-xremote-')));
  const proj = path.join(root, 'proj');
  const big = path.join(proj, 'big');
  fs.mkdirSync(big, { recursive: true });
  for (let i = 0; i < 450; i++) fs.writeFileSync(path.join(big, `f${i}.js`), `// ${i}\n`);
  for (let i = 0; i < 30; i++) fs.mkdirSync(path.join(big, `d${i}`));
  for (let i = 0; i < 20; i++) fs.symlinkSync(`d${i}`, path.join(big, `l${i}`));
  fs.writeFileSync(path.join(big, 'd0', 'dentro.txt'), 'oi');
  fs.mkdirSync(path.join(proj, 'src', 'a', 'b'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'a', 'b', 'fundo.js'), 'const fundo = 1;\n');
  fs.mkdirSync(path.join(proj, 'node_modules', 'pacote'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'node_modules', 'pacote', 'index.js'), '1');
  fs.writeFileSync(path.join(proj, 'app.js'), 'const remoto = 1;\n'.repeat(400));
  return { root, proj };
}

function makeHome(server) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-e2e-xremote-home-'));
  const ssh = path.join(home, '.ssh');
  fs.mkdirSync(ssh, { mode: 0o700 });
  fs.writeFileSync(path.join(ssh, 'config'), ['Host fixture', '  HostName 127.0.0.1', '  User deploy', `  Port ${server.port}`, ''].join('\n'), { mode: 0o600 });
  fs.writeFileSync(path.join(ssh, 'id_ed25519'), userKey.private, { mode: 0o600 });
  fs.writeFileSync(path.join(ssh, 'known_hosts'), kh.formatEntry('127.0.0.1', server.port, server.hostPublic));
  return home;
}

const sftpOps = (server, since) => server.sftpLog.slice(since).map((e) => e.op);

test('Explorer remoto: pasta com 500 itens sem N+1, subpasta pré-carregada, abrir arquivo e Expandir tudo no host', async () => {
  test.setTimeout(120000);
  const { root, proj } = makeRemoteRoot();
  const server = createSshServer({ root, users: { deploy: { publicKeys: [userKey.public] } } });
  await server.listen();
  const home = makeHome(server);
  const { app, page, errors } = await launchApp({
    settings: { welcomeSeen: true, onboardingCompleted: true },
    env: { HOME: home, SSH_AUTH_SOCK: '', AGZOS_REMOTE_RETRY_MS: '150' },
  });
  const rootUri = `ssh://fixture${proj}`;
  try {
    await page.click('#status-remote-host');
    await page.locator('li[data-pick-id="host:fixture"]').click();
    await page.locator('#remote-browser-list li[data-name="proj"]').click({ timeout: 15000 });
    await expect(page.locator('#remote-browser')).toHaveAttribute('data-path', proj);
    await page.locator('#remote-browser-open').click();
    await expect.poll(() => page.evaluate(() => window.AgzosState.workspaceRoot)).toBe(rootUri);
    await expect(page.locator('.tree-node[data-path$="/proj/big"]')).toBeVisible();
    server.setLatency(LATENCY);

    // Pasta com 500 itens (20 links): sem STAT por arquivo.
    let mark = server.sftpLog.length;
    let t = Date.now();
    await page.locator('.tree-node[data-path$="/proj/big"]').click();
    await expect(page.locator('.tree-node[data-path$="/big/f449.js"]')).toHaveCount(1);
    const expandMs = Date.now() - t;
    const ops = sftpOps(server, mark);
    expect(ops.filter((o) => o === 'LSTAT')).toHaveLength(0);
    expect(ops.filter((o) => o === 'OPENDIR')[0]).toBe('OPENDIR');
    // Links de pasta aparecem como pasta.
    await expect(page.locator('.tree-node[data-path$="/big/l3"]')).toHaveAttribute('data-is-dir', 'true');

    // Subpasta já pré-carregada: abre sem esperar o host.
    await expect.poll(() => server.sftpLog.slice(mark).filter((e) => e.op === 'OPENDIR' && e.path.endsWith('/big/d0')).length).toBeGreaterThan(0);
    t = Date.now();
    await page.locator('.tree-node[data-path$="/big/d0"]').click();
    await expect(page.locator('.tree-node[data-path$="/big/d0/dentro.txt"]')).toBeVisible();
    const prefetchedMs = Date.now() - t;

    // Mudança no host aparece ao reabrir (revalidação em segundo plano).
    fs.writeFileSync(path.join(proj, 'big', 'd0', 'chegou.txt'), 'novo');
    await page.locator('.tree-node[data-path$="/big/d0"]').click();
    await page.locator('.tree-node[data-path$="/big/d0"]').click();
    await expect(page.locator('.tree-node[data-path$="/big/d0/chegou.txt"]')).toBeVisible();

    // Abrir arquivo: uma passada (open + fstat + read), sem STAT separado. Arquivo
    // listado no Explorer dispensa o REALPATH da contenção (1.2.6).
    mark = server.sftpLog.length;
    t = Date.now();
    await page.evaluate((p) => window.AgzosEditor.openFile(p), `${rootUri}/app.js`);
    await expect.poll(() => page.evaluate(() => window.monaco.editor.getModels().some((m) => m.getValue().startsWith('const remoto = 1;')))).toBe(true);
    const openMs = Date.now() - t;
    // Leitura do editor = tudo até o primeiro CLOSE (depois vêm Vassoura e o poll de mudanças).
    const after = sftpOps(server, mark);
    const openOps = after.slice(0, after.indexOf('CLOSE') + 1);
    expect([...openOps].sort()).toEqual(['CLOSE', 'FSTAT', 'OPEN', 'READ']);

    // Expandir todas as pastas no host: desce até src/a/b, não entra em node_modules.
    await page.locator('#btn-collapse-folders').click();
    t = Date.now();
    await page.locator('#btn-expand-folders').click();
    await expect(page.locator('.tree-node[data-path$="/src/a/b/fundo.js"]')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#btn-expand-folders')).not.toHaveAttribute('aria-busy', 'true', { timeout: 20000 });
    const expandAllMs = Date.now() - t;
    await expect(page.locator('.tree-node[data-path$="/proj/node_modules"]')).toBeVisible();
    await expect(page.locator('.tree-node[data-path$="/node_modules/pacote"]')).toHaveCount(0);
    await expect(page.locator('.tree-node[data-path$="/big/d0/dentro.txt"]')).toHaveCount(1);

    console.log(`[medição] latência ${LATENCY} ms/req: expandir 500 itens ${expandMs} ms; subpasta pré-carregada ${prefetchedMs} ms; abrir arquivo ${openMs} ms; expandir tudo ${expandAllMs} ms`);
    expect(errors).toEqual([]);
  } finally {
    server.setLatency(0);
    await app.close();
    await server.close();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

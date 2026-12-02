const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launchApp } = require('./helpers');

const base = { welcomeSeen: true, onboardingCompleted: true };
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

test.describe.configure({ timeout: 90_000 });

async function setup(files) {
  const workspace = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-replace-e2e-')));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(workspace, name)), { recursive: true });
    fs.writeFileSync(path.join(workspace, name), content);
  }
  const launched = await launchApp({ settings: base });
  const { app, page } = launched;
  await app.evaluate((_e, d) => global.__agzosAllowRoot(d), workspace);
  await page.evaluate((d) => import('./scripts/file-tree.js').then((m) => m.openWorkspace(d)), workspace);
  const file = (rel) => path.join(workspace, rel);
  const close = async () => { await app.close(); fs.rmSync(workspace, { recursive: true, force: true }); };
  return { ...launched, workspace, file, close };
}

const results = (page) => page.locator('#search-results');
const editorText = (page) => page.evaluate(() => import('./scripts/editor.js').then((m) => m.getActiveEditor().getValue()));

test('Substituir nos Arquivos: Ctrl+Shift+H, prévia, uma ocorrência, tudo (CRLF/BOM/aberto sujo), desfazer', async () => {
  const env = await setup({
    'a.js': 'const nome = 1;\r\nnome++;\r\n',
    'b.txt': Buffer.concat([BOM, Buffer.from('meu nome\n')]),
    'c.js': 'nome e nome\n',
    'sub/d.js': 'let x;\n',
    'node_modules/m/i.js': 'nome',
  });
  const { page } = env;
  try {
    // Menu Editar: item ativo (não é mais "Em breve").
    await page.locator('#menubar .mb-title', { hasText: 'Editar' }).click();
    const menuItem = page.locator('.mb-dropdown .mb-item[data-id="edit.replaceInFiles"]');
    await expect(menuItem).not.toHaveClass(/coming-soon/);
    await expect(menuItem.locator('.mb-accel')).toHaveText('Ctrl+Shift+H');
    await page.keyboard.press('Escape');

    // Arquivo aberto com alteração não salva que passa a ter a palavra.
    await page.evaluate((p) => window.AgzosEditor.openFile(p), env.file('sub/d.js'));
    await page.evaluate(() => import('./scripts/editor.js').then((m) => {
      const ed = m.getActiveEditor();
      ed.executeEdits('teste', [{ range: ed.getModel().getFullModelRange(), text: 'let nome;\n' }]);
    }));

    await page.locator('.monaco-editor textarea').first().focus();
    await page.keyboard.press('Control+Shift+H');
    await expect(page.locator('#panel-search')).toBeVisible();
    await expect(page.locator('#search-replace')).toBeVisible();
    await page.fill('#search-text', 'nome');
    await page.fill('#search-replace', 'apelido');

    await expect(page.locator('#panel-search .sr-summary')).toHaveText('6 resultados em 4 arquivos', { timeout: 15000 });
    await expect(results(page).locator('.sr-file-name')).toHaveText(['a.js', 'b.txt', 'c.js', 'd.js']);
    const first = results(page).locator('.sr-match').first();
    await expect(first.locator('.sr-old')).toHaveText('nome');
    await expect(first.locator('.sr-new')).toHaveText('apelido');

    // Uma ocorrência: só a primeira de c.js.
    const cFile = results(page).locator('.sr-file', { has: page.locator('.sr-file-name', { hasText: 'c.js' }) });
    await expect(async () => {
      await cFile.locator('.sr-match').first().hover();
      await cFile.locator('.sr-match').first().locator('.sr-replace-one').click({ timeout: 1000 });
    }).toPass({ timeout: 15000 });
    await expect.poll(() => fs.readFileSync(env.file('c.js'), 'utf8')).toBe('apelido e nome\n');
    await expect(page.locator('#panel-search .sr-summary')).toHaveText('5 resultados em 4 arquivos', { timeout: 15000 });

    // Diff de prévia do arquivo.
    const aFile = results(page).locator('.sr-file', { has: page.locator('.sr-file-name', { hasText: 'a.js' }) });
    // Botões aparecem no hover; a lista pode ser redesenhada entre o hover e o clique.
    await expect(async () => {
      await aFile.locator('.sr-file-head').hover();
      await aFile.locator('.sr-diff').click({ timeout: 1000 });
    }).toPass({ timeout: 15000 });
    await expect(page.locator('.diff-dialog h2')).toContainText('Prévia: a.js (2 substituições)');
    await page.locator('.diff-dialog .secondary-btn').click();
    await expect(page.locator('.diff-dialog')).toHaveCount(0);

    // Substituir tudo: confirmação com o número de ocorrências e arquivos.
    await page.locator('#panel-search .sr-replace-all').click();
    const dlg = page.locator('.git-dialog');
    await expect(dlg).toContainText('Substituir 5 ocorrências em 4 arquivos por “apelido”?');
    await dlg.locator('.git-btn-primary').click();
    await expect(page.locator('.toast-action', { hasText: '5 ocorrências substituídas em 4 arquivos.' })).toBeVisible({ timeout: 15000 });

    await expect.poll(() => fs.readFileSync(env.file('a.js'), 'utf8')).toBe('const apelido = 1;\r\napelido++;\r\n');
    expect(fs.readFileSync(env.file('b.txt'))).toEqual(Buffer.concat([BOM, Buffer.from('meu apelido\n')]));
    expect(fs.readFileSync(env.file('c.js'), 'utf8')).toBe('apelido e apelido\n');
    expect(fs.readFileSync(env.file('node_modules/m/i.js'), 'utf8')).toBe('nome');
    // Aberto e sujo: muda só no editor; disco intacto; Ctrl+Z desfaz.
    expect(fs.readFileSync(env.file('sub/d.js'), 'utf8')).toBe('let x;\n');
    await expect.poll(() => editorText(page)).toBe('let apelido;\n');

    // Histórico local guardou a versão anterior.
    const hist = await page.evaluate((p) => window.agzos.history.list(p), env.file('a.js'));
    expect(hist.map((h) => h.origin)).toContain('substituir');

    // Desfazer pelo aviso restaura o disco.
    await page.locator('.toast-action-btn', { hasText: 'Desfazer' }).click();
    await expect(page.locator('.toast', { hasText: 'Substituição desfeita em 3 arquivos.' })).toBeVisible({ timeout: 15000 });
    expect(fs.readFileSync(env.file('a.js'), 'utf8')).toBe('const nome = 1;\r\nnome++;\r\n');
    expect(fs.readFileSync(env.file('b.txt'))).toEqual(Buffer.concat([BOM, Buffer.from('meu nome\n')]));
    expect(fs.readFileSync(env.file('c.js'), 'utf8')).toBe('apelido e nome\n');

    await page.locator('.monaco-editor textarea').first().focus();
    await page.keyboard.press('Control+Z');
    await expect.poll(() => editorText(page)).toBe('let nome;\n');
    expect(env.errors).toEqual([]);
  } finally { await env.close(); }
});

test('Substituir nos Arquivos: regex com grupos, palavra inteira, incluir/excluir', async () => {
  const env = await setup({
    'src/a.ts': 'getNome(); getNomeCompleto();\n',
    'src/b.css': 'getNome();\n',
    'lib/c.ts': 'getNome();\n',
  });
  const { page } = env;
  try {
    await page.evaluate(() => import('./scripts/command-palette.js').then((m) => m.runCommand('search.replaceInFiles')));
    await page.fill('#search-text', 'get(\\w+)\\(');
    await page.locator('#panel-search .sr-opt-regex').click();
    await page.locator('#panel-search .sr-opt-word').click();
    await expect(page.locator('#panel-search .sr-opt-regex')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#panel-search .sr-scope-toggle').click();
    await page.fill('#search-include', 'src');
    await page.fill('#search-exclude', '*.css');
    await page.fill('#search-replace', 'obter$1(');
    await expect(page.locator('#panel-search .sr-summary')).toHaveText('2 resultados em 1 arquivo', { timeout: 15000 });
    await expect(results(page).locator('.sr-new').first()).toHaveText('obterNome(');

    await page.locator('#panel-search .sr-replace-all').click();
    await page.locator('.git-dialog .git-btn-primary').click();
    await expect.poll(() => fs.readFileSync(env.file('src/a.ts'), 'utf8')).toBe('obterNome(); obterNomeCompleto();\n');
    expect(fs.readFileSync(env.file('src/b.css'), 'utf8')).toBe('getNome();\n');
    expect(fs.readFileSync(env.file('lib/c.ts'), 'utf8')).toBe('getNome();\n');

    // Regex inválida mostra o erro em pt-BR.
    await page.fill('#search-text', 'get(');
    await expect(results(page)).toContainText('Expressão regular inválida', { timeout: 15000 });
    expect(env.errors).toEqual([]);
  } finally { await env.close(); }
});

test('Substituir nos Arquivos em pasta remota (SSH): busca no host, grava pelo provider, preserva CRLF', async () => {
  test.setTimeout(90000);
  const { createSshServer, generateKey } = require('../fixtures/ssh-server');
  const userKey = generateKey();
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-replace-remote-')));
  const proj = path.join(root, 'proj');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'a.js'), 'const velho = 1;\r\nvelho++;\r\n');
  fs.writeFileSync(path.join(proj, 'b.md'), 'nada\n');
  const server = createSshServer({ root, users: { deploy: { publicKeys: [userKey.public] } } });
  await server.listen();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-replace-remote-home-'));
  const ssh = path.join(home, '.ssh');
  fs.mkdirSync(ssh, { mode: 0o700 });
  fs.writeFileSync(path.join(ssh, 'config'), ['Host fixture', '  HostName 127.0.0.1', '  User deploy', `  Port ${server.port}`, ''].join('\n'), { mode: 0o600 });
  fs.writeFileSync(path.join(ssh, 'id_ed25519'), userKey.private, { mode: 0o600 });
  fs.writeFileSync(path.join(ssh, 'known_hosts'), require('../../src/main/remote/known-hosts').formatEntry('127.0.0.1', server.port, server.hostPublic));
  const { app, page, errors } = await launchApp({ settings: base, env: { HOME: home, SSH_AUTH_SOCK: '', AGZOS_REMOTE_RETRY_MS: '150' } });
  const rootUri = `ssh://fixture${proj}`;
  try {
    await page.evaluate(async (uri) => {
      await window.AgzosRemote.connect('fixture');
      await window.AgzosRemote.openFolder(uri);
    }, rootUri);
    await expect.poll(() => page.evaluate(() => window.AgzosState.workspaceRoot)).toBe(rootUri);
    await page.evaluate(() => import('./scripts/command-palette.js').then((m) => m.runCommand('search.replaceInFiles')));
    await page.fill('#search-text', 'velho');
    await page.fill('#search-replace', 'novo');
    await expect(page.locator('#panel-search .sr-summary')).toHaveText('2 resultados em 1 arquivo', { timeout: 20000 });
    await page.locator('#panel-search .sr-replace-all').click();
    await page.locator('.git-dialog .git-btn-primary').click();
    await expect(page.locator('.toast-action', { hasText: '2 ocorrências substituídas em 1 arquivo.' })).toBeVisible({ timeout: 15000 });
    expect(fs.readFileSync(path.join(proj, 'src', 'a.js'), 'utf8')).toBe('const novo = 1;\r\nnovo++;\r\n');
    const hist = await page.evaluate((p) => window.agzos.history.list(p), `${rootUri}/src/a.js`);
    expect(hist.map((h) => h.origin)).toContain('substituir');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    await server.close();
  }
});

test('Substituir nos Arquivos em workspace com 2 pastas: agrupa por pasta, globs por raiz, desfazer cobre as duas', async () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-replace-ws-')));
  const api = path.join(base, 'api');
  const web = path.join(base, 'web');
  fs.mkdirSync(path.join(api, 'src'), { recursive: true });
  fs.mkdirSync(path.join(web, 'src'), { recursive: true });
  fs.writeFileSync(path.join(api, 'src', 'servidor.js'), 'const cliente = 1;\r\n');
  fs.writeFileSync(path.join(api, 'leia.md'), 'cliente\n');
  fs.writeFileSync(path.join(web, 'src', 'pagina.js'), 'cliente();\n');
  const { app, page, errors } = await launchApp({ settings: { welcomeSeen: true, onboardingCompleted: true } });
  try {
    await app.evaluate(({ dialog }, dirs) => {
      const queue = [...dirs];
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [queue.shift()] });
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
      dialog.showSaveDialog = async () => ({ canceled: true });
    }, [api, web]);
    // Sem await no runCommand: alguns comandos só resolvem depois de diálogos/recarga.
    const run = (id) => page.evaluate((c) => { import('./scripts/command-palette.js').then((m) => m.runCommand(c)); }, id);
    await run('file.openFolder');
    await expect.poll(() => page.evaluate(() => window.AgzosState.workspaceRoot)).toBe(api);
    await run('workspace.addFolder');
    await expect.poll(() => page.evaluate(() => (window.AgzosState.workspaceFolders || []).length)).toBe(2);

    await run('search.replaceInFiles');
    await page.fill('#search-text', 'cliente');
    await page.fill('#search-replace', 'freguês');
    // "src" em incluir vale dentro de cada pasta: leia.md (raiz de api) fica de fora.
    await page.locator('#panel-search .sr-scope-toggle').click();
    await page.fill('#search-include', 'src');
    await expect(page.locator('#panel-search .sr-summary')).toHaveText('2 resultados em 2 arquivos', { timeout: 15000 });
    await expect(results(page).locator('.sr-folder-name')).toHaveText(['api', 'web']);
    await expect(results(page)).toContainText('web/src/pagina.js:1');

    await page.locator('#panel-search .sr-replace-all').click();
    await page.locator('.git-dialog .git-btn-primary').click();
    await expect(page.locator('.toast-action', { hasText: '2 ocorrências substituídas em 2 arquivos.' })).toBeVisible({ timeout: 15000 });
    expect(fs.readFileSync(path.join(api, 'src', 'servidor.js'), 'utf8')).toBe('const freguês = 1;\r\n');
    expect(fs.readFileSync(path.join(web, 'src', 'pagina.js'), 'utf8')).toBe('freguês();\n');
    expect(fs.readFileSync(path.join(api, 'leia.md'), 'utf8')).toBe('cliente\n');

    await page.locator('.toast-action-btn', { hasText: 'Desfazer' }).click();
    await expect(page.locator('.toast', { hasText: 'Substituição desfeita em 2 arquivos.' })).toBeVisible({ timeout: 15000 });
    expect(fs.readFileSync(path.join(api, 'src', 'servidor.js'), 'utf8')).toBe('const cliente = 1;\r\n');
    expect(fs.readFileSync(path.join(web, 'src', 'pagina.js'), 'utf8')).toBe('cliente();\n');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

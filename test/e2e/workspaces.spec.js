/**
 * Workspaces com várias pastas (1.2.5): Explorer com uma raiz por pasta, Quick Open,
 * busca e Git em todas, salvar/abrir .agzos-workspace, sessão restaurada e aviso ao
 * fechar workspace sem título.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { test, expect } = require('@playwright/test');
const { launchApp } = require('./helpers');

const gitEnv = {
  ...process.env, GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'Agzos Teste', GIT_AUTHOR_EMAIL: 'teste@agzos.local',
  GIT_COMMITTER_NAME: 'Agzos Teste', GIT_COMMITTER_EMAIL: 'teste@agzos.local',
};
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf-8' });

function setupFolders() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-ws-e2e-')));
  const api = path.join(base, 'api');
  const web = path.join(base, 'web');
  fs.mkdirSync(path.join(api, 'src'), { recursive: true });
  fs.mkdirSync(web);
  fs.writeFileSync(path.join(api, 'src', 'servidor.js'), 'const porta = 3000; // agulha-api\n');
  fs.writeFileSync(path.join(web, 'pagina-inicial.html'), '<p>agulha-web</p>\n');
  for (const d of [api, web]) {
    git(d, 'init', '-q', '--initial-branch=main');
    git(d, 'add', '-A');
    git(d, 'commit', '-q', '-m', 'inicial');
  }
  fs.writeFileSync(path.join(web, 'novo.css'), 'body{}\n'); // 1 mudança em web
  return { base, api, web };
}

/** Diálogos nativos falsos no main: respostas em fila, chamadas gravadas. */
async function stubDialogs(app) {
  await app.evaluate(({ dialog }) => {
    global.__wsAnswers = { open: [], save: [], box: [] };
    global.__wsCalls = [];
    dialog.showOpenDialog = async (_w, o) => {
      const opts = o || _w;
      global.__wsCalls.push(['open', opts.title]);
      const p = global.__wsAnswers.open.shift();
      return p ? { canceled: false, filePaths: [p] } : { canceled: true, filePaths: [] };
    };
    dialog.showSaveDialog = async (_w, o) => {
      const opts = o || _w;
      global.__wsCalls.push(['save', opts.title]);
      const p = global.__wsAnswers.save.shift();
      return p ? { canceled: false, filePath: p } : { canceled: true };
    };
    dialog.showMessageBox = async (_w, o) => {
      const opts = o || _w;
      global.__wsCalls.push(['box', opts.message]);
      const r = global.__wsAnswers.box.shift();
      return { response: r === undefined ? 1 : r, checkboxChecked: false };
    };
  });
}
const answer = (app, kind, value) => app.evaluate((_e, a) => { global.__wsAnswers[a.kind].push(a.value); }, { kind, value });
const calls = (app) => app.evaluate(() => global.__wsCalls);
const run = (page, id, ...args) => page.evaluate(async (a) => {
  const { runCommand } = await import('./scripts/command-palette.js');
  return runCommand(a.id, ...a.args);
}, { id, args });

const roots = (page) => page.locator('#file-tree .tree-root > .tree-row');

test('workspace com várias pastas: explorer, quick open, busca, git, salvar e restaurar', async () => {
  test.setTimeout(120000);
  const { base, api, web } = setupFolders();
  const wsFile = path.join(base, 'loja.agzos-workspace');
  const first = await launchApp({ settings: { welcomeSeen: true, onboardingCompleted: true } });
  const { app, page, userData, errors } = first;
  let relaunched = null;
  try {
    await stubDialogs(app);
    // Abrir Pasta (diálogo) e Adicionar Pasta ao Workspace (diálogo)
    await answer(app, 'open', api);
    await run(page, 'file.openFolder');
    await expect(page.locator('#file-tree .tree-row[data-path$="src"]')).toBeVisible();
    await expect(roots(page)).toHaveCount(0); // pasta única: sem raízes de workspace

    await answer(app, 'open', web);
    await run(page, 'workspace.addFolder');
    await expect(roots(page)).toHaveCount(2);
    await expect(roots(page).nth(0)).toContainText('api');
    await expect(roots(page).nth(1)).toContainText('web');
    await expect(page.locator('#file-tree .tree-row', { hasText: 'pagina-inicial.html' })).toBeVisible();
    await expect.poll(() => page.title()).toContain('Sem título (Workspace)');

    // Quick Open (Ctrl+P) acha arquivos das duas pastas, com o nome da pasta na frente
    await page.evaluate(async () => (await import('./scripts/command-palette.js')).showQuickOpen());
    await page.locator('#cmd-input').fill('pagina');
    await expect(page.locator('#cmd-list')).toContainText('web/pagina-inicial.html');
    await page.locator('#cmd-input').fill('servidor');
    await expect(page.locator('#cmd-list')).toContainText('api/src/servidor.js');
    await page.keyboard.press('Escape');

    // Busca no projeto percorre as duas pastas
    await run(page, 'search.findInFiles');
    await page.locator('#search-text').fill('agulha');
    await expect(page.locator('#search-results .search-hit')).toHaveCount(2);
    await expect(page.locator('#search-results')).toContainText('web/pagina-inicial.html');

    // Git: cada pasta com repositório aparece; trocar de repositório mostra as mudanças dele
    await page.locator('.activity-btn[data-view="git"]').click();
    await expect(page.locator('.git-repos .git-repo')).toHaveCount(2);
    await page.locator('.git-repos .git-repo', { hasText: 'web' }).click();
    await expect(page.locator('.git-repos .git-repo.active')).toContainText('web');
    await expect(page.locator('#panel-git')).toContainText('novo.css');
    await page.locator('.activity-btn[data-view="explorer"]').click();

    // Terminal novo usa a pasta do arquivo ativo
    await page.evaluate(async (p) => (await import('./scripts/editor.js')).openFile(p), path.join(web, 'pagina-inicial.html'));
    expect(await page.evaluate(async () => (await import('./scripts/workspaces.js')).activeRootPath())).toBe(web);

    // Salvar Workspace Como… grava caminhos relativos e o título vira o nome do workspace
    await answer(app, 'save', wsFile);
    await run(page, 'workspace.saveAs');
    await expect.poll(() => fs.existsSync(wsFile)).toBe(true);
    expect(JSON.parse(fs.readFileSync(wsFile, 'utf-8')).folders).toEqual([{ path: 'api' }, { path: 'web' }]);
    await expect.poll(() => page.title()).toContain('loja (Workspace)');

    // Menu de contexto da raiz: Remover Pasta do Workspace (atualiza o arquivo)
    await roots(page).nth(0).click({ button: 'right' });
    await page.locator('#context-menu li', { hasText: 'Remover Pasta do Workspace' }).click();
    await expect(roots(page)).toHaveCount(1);
    await expect.poll(() => JSON.parse(fs.readFileSync(wsFile, 'utf-8')).folders).toEqual([{ path: 'web' }]);
    // A pasta removida deixa de ser liberada nesta janela
    await expect(page.evaluate((p) => window.agzos.fs.readFile(p), path.join(api, 'src', 'servidor.js'))).rejects.toThrow(/Acesso negado/);

    // Fechar Workspace e abrir de novo pelo arquivo (diálogo)
    await run(page, 'workspace.close');
    await expect(page.locator('#empty-explorer')).toBeVisible();
    fs.writeFileSync(wsFile, JSON.stringify({ folders: [{ path: 'api', name: 'Backend' }, { path: 'web' }], settings: {} }));
    await answer(app, 'open', wsFile);
    await run(page, 'workspace.openFile');
    await expect(roots(page)).toHaveCount(2);
    await expect(roots(page).nth(0)).toContainText('Backend');

    // Aparece em Abrir Recente
    const recent = await page.evaluate(async () => (await window.agzos.settings.load()).recentFolders);
    expect(recent[0]).toBe(wsFile);
    expect(errors).toEqual([]);
    await app.close();

    // Reabrir o app restaura o workspace desta janela
    relaunched = await launchApp({ userData });
    await expect(roots(relaunched.page)).toHaveCount(2);
    await expect(roots(relaunched.page).nth(0)).toContainText('Backend');
    await expect.poll(() => relaunched.page.title()).toContain('loja (Workspace)');
    expect(await relaunched.page.evaluate((p) => window.agzos.fs.exists(p), path.join(api, 'src', 'servidor.js'))).toBe(true);
  } finally {
    await app.close().catch(() => {});
    if (relaunched) await relaunched.app.close().catch(() => {});
  }
});

test('fechar janela com workspace sem título pergunta antes; Cancelar mantém aberta', async () => {
  const { api, web } = setupFolders();
  const { app, page } = await launchApp({ settings: { welcomeSeen: true, onboardingCompleted: true } });
  try {
    await stubDialogs(app);
    await answer(app, 'open', api);
    await run(page, 'file.openFolder');
    await expect(page.locator('#file-tree .tree-row[data-path$="src"]')).toBeVisible();
    await answer(app, 'open', web);
    await run(page, 'workspace.addFolder');
    await expect(roots(page)).toHaveCount(2);

    await answer(app, 'box', 2); // Cancelar
    await page.evaluate(() => window.agzos.window.close());
    await expect.poll(async () => (await calls(app)).filter((c) => c[0] === 'box').length).toBe(1);
    expect((await calls(app)).find((c) => c[0] === 'box')[1]).toMatch(/várias pastas/);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBeGreaterThan(0);
    await expect(roots(page)).toHaveCount(2);

    // Abrir Pasta também pergunta (Cancelar não troca)
    await answer(app, 'box', 2);
    await page.evaluate((p) => import('./scripts/file-tree.js').then((m) => m.openWorkspace(p)), api);
    await expect(roots(page)).toHaveCount(2);
  } finally {
    await app.close().catch(() => {});
  }
});

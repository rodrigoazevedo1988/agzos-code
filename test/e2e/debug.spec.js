// Executar e Depurar: depuração real de um script Node (breakpoint na margem, F5, passos,
// variáveis, inspeção, pilha, Console de Depuração), launch.json com confiança, Python e
// "Instalar Depuradores Adicionais…".
// AGZOS_DOC_SHOTS=1 grava as capturas da documentação em src/renderer/help/img/.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchApp } = require('./helpers');

const SETTINGS = { welcomeSeen: true, onboardingCompleted: true };
const SHOTS = process.env.AGZOS_DOC_SHOTS === '1';
const HELP_IMG = path.join(__dirname, '..', '..', 'src', 'renderer', 'help', 'img');

const PROGRAM = `const lista = [1, 2, 3];
const pessoa = { nome: 'Ana', idade: 30, tags: ['a', 'b'] };
function soma(a, b) {
  const total = a + b;
  return total;
}
let acc = 0;
for (const n of lista) {
  acc = soma(acc, n);
}
console.log('resultado', acc, pessoa.nome);
`;

function tmpDir(files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-debug-e2e-')));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

async function setup(files, opts = {}) {
  const launched = await launchApp({ settings: SETTINGS, ...opts });
  const { app, page } = launched;
  const dir = tmpDir(files);
  await app.evaluate((_e, d) => global.__agzosAllowRoot(d), dir);
  await page.evaluate((d) => import('./scripts/file-tree.js').then((m) => m.openWorkspace(d)), dir);
  await page.waitForFunction(() => !!window.AgzosDebug);
  return { ...launched, dir };
}

async function shot(page, slug, name, locator = null) {
  if (!SHOTS) return;
  const dir = path.join(HELP_IMG, slug);
  fs.mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(250);
  const target = locator || page;
  await target.screenshot({ path: path.join(dir, `${name}.png`) });
}

/** Clica na margem de glifos do editor ativo na linha `line`. */
async function clickGutter(page, line) {
  const pt = await page.evaluate(async (ln) => {
    const m = await import('./scripts/editor.js');
    const ed = m.getActiveEditor();
    ed.revealLine(ln);
    const pos = ed.getScrolledVisiblePosition({ lineNumber: ln, column: 1 });
    const layout = ed.getLayoutInfo();
    const rect = ed.getDomNode().getBoundingClientRect();
    return { x: rect.left + layout.glyphMarginLeft + layout.glyphMarginWidth / 2, y: rect.top + pos.top + pos.height / 2 };
  }, line);
  await page.mouse.click(pt.x, pt.y);
}

async function focusEditor(page) {
  await page.evaluate(() => import('./scripts/editor.js').then((m) => m.getActiveEditor().focus()));
}

const consoleText = (page) => page.locator('#debug-console-output').innerText();

test('depura um script Node: breakpoint na margem, F5, passos, variáveis, inspeção e console', async () => {
  test.setTimeout(90000);
  const { app, page, dir, userData, errors } = await setup({ 'app.js': PROGRAM });
  const file = path.join(dir, 'app.js');
  try {
    await page.evaluate((f) => window.AgzosEditor.openFile(f), file);
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('function soma');

    // Visualização na barra de atividades (Ctrl+Shift+D)
    await page.keyboard.press('Control+Shift+D');
    await expect(page.locator('#panel-debug')).toBeVisible();
    await expect(page.locator('#sidebar-title')).toHaveText('EXECUTAR E DEPURAR');
    await expect(page.locator('#activity-debug')).toHaveClass(/active/);
    await expect(page.locator('#debug-config-select')).toHaveValue('file');

    // Breakpoint pela margem (linha 4) e pelo F9 (linha 11, depois removido)
    await clickGutter(page, 4);
    await expect(page.locator('.monaco-editor .debug-bp-glyph.debug-bp-plain')).toHaveCount(1);
    await expect(page.locator('#panel-debug .dbg-bp[data-id]')).toHaveCount(1);
    await expect(page.locator('#panel-debug .dbg-bp[data-id] .dbg-bp-label')).toContainText('app.js:4');
    await page.evaluate(() => import('./scripts/editor.js').then((m) => m.getActiveEditor().setPosition({ lineNumber: 11, column: 1 })));
    await focusEditor(page);
    await page.keyboard.press('F9');
    await expect(page.locator('#panel-debug .dbg-bp[data-id]')).toHaveCount(2);
    await page.keyboard.press('F9');
    await expect(page.locator('#panel-debug .dbg-bp[data-id]')).toHaveCount(1);

    // Inspeção antes de iniciar
    await page.locator('#panel-debug .dbg-section[data-section="watch"] .dbg-section-head').hover();
    await page.locator('#panel-debug .dbg-section[data-section="watch"] button[title="Adicionar Expressão"]').click();
    await page.locator('#panel-debug .dbg-watch-input').fill('a * 100');
    await page.locator('#panel-debug .dbg-watch-input').press('Enter');
    await expect(page.locator('#panel-debug .dbg-watch')).toContainText('não disponível');

    // F5 → pausa na linha 4 dentro de soma()
    await focusEditor(page);
    await page.keyboard.press('F5');
    await expect(page.locator('#debug-toolbar')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#panel-debug .dbg-frame').first()).toContainText('soma', { timeout: 15000 });
    await expect(page.locator('#panel-debug .dbg-frame').first()).toContainText('app.js:4');
    await expect(page.locator('#panel-debug .dbg-paused-reason')).toHaveText('Pausado no ponto de interrupção');
    await expect(page.locator('.monaco-editor .debug-current-line')).toHaveCount(1);
    await expect(page.locator('#status-debug')).toBeVisible();
    await expect(page.locator('#bottom-panel .bottom-tab[data-tab="debug-console"]')).toHaveClass(/active/);

    // Variáveis: escopo Local aberto com a e b
    const vars = page.locator('#panel-debug .dbg-section[data-section="variables"]');
    await expect(vars).toContainText('a: 0');
    await expect(vars).toContainText('b: 1');
    await expect(page.locator('#panel-debug .dbg-watch')).toContainText('a * 100: 0');
    await shot(page, 'executar-e-depurar', 'pausado');

    // F10 (Depuração Parcial) → linha 5
    await page.keyboard.press('F10');
    await expect(page.locator('#panel-debug .dbg-frame').first()).toContainText('app.js:5');
    await expect(vars).toContainText('total: 1');

    // Pilha de Chamadas: clicar no frame de cima abre a linha 9 e troca o escopo
    await page.locator('#panel-debug .dbg-frame').nth(1).click();
    await expect(page.locator('#panel-debug .dbg-frame.selected')).toContainText('app.js:9');
    await expect.poll(() => page.evaluate(() => import('./scripts/editor.js').then((m) => m.getActiveEditor().getPosition().lineNumber))).toBe(9);

    // Console de Depuração: avalia no frame selecionado e expande objetos
    const input = page.locator('#debug-console-input');
    await input.click();
    await input.fill('pessoa');
    await input.press('Enter');
    const result = page.locator('#debug-console-output .dc-result').last();
    await expect(result).toContainText('nome: "Ana"');
    await result.locator('.dbg-var-head').first().click();
    await expect(result.locator('.dbg-var-children').first()).toContainText('idade: 30');
    await expect(result.locator('.dbg-var-children').first()).toContainText('tags: Array(2)');
    // Autocompletar: "pessoa.ida" + Tab → "pessoa.idade"
    await input.fill('pessoa.ida');
    await input.press('Tab');
    await expect(input).toHaveValue('pessoa.idade');
    await input.press('Enter');
    await expect(page.locator('#debug-console-output .dc-result').last()).toContainText('30');
    await input.fill('naoExiste');
    await input.press('Enter');
    await expect(page.locator('#debug-console-output .dc-stderr').last()).toContainText('naoExiste is not defined');
    await shot(page, 'console-de-depuracao', 'repl', page.locator('#bottom-panel'));

    // F11 (Intervir) e Shift+F11 (Sair da Função) com a sessão pausada
    await page.locator('#panel-debug .dbg-frame').first().click();
    await focusEditor(page);
    await page.keyboard.press('F10'); // sai do return → volta ao laço
    await expect(page.locator('#panel-debug .dbg-frame').first()).not.toContainText('app.js:5');
    for (let i = 0; i < 4 && !(await page.locator('#panel-debug .dbg-frame').first().innerText()).includes('soma'); i++) {
      await page.keyboard.press('F11');
      await page.waitForTimeout(250);
    }
    await expect(page.locator('#panel-debug .dbg-frame').first()).toContainText('soma');
    await page.keyboard.press('Shift+F11');
    await expect(page.locator('#panel-debug .dbg-frame').first()).not.toContainText('soma');

    // Remove todos os pontos e continua (botão da barra flutuante) até o fim
    await page.evaluate(() => window.AgzosDebug.breakpoints.removeAll());
    await page.locator('#debug-toolbar .dbg-tb-continue').click();
    await expect(page.locator('#debug-toolbar')).toBeHidden({ timeout: 15000 });
    await expect.poll(() => consoleText(page)).toContain('resultado 6 Ana');
    expect(await consoleText(page)).not.toContain('Debugger listening');
    await expect(page.locator('.monaco-editor .debug-current-line')).toHaveCount(0);

    // Persistência por pasta
    await page.evaluate((f) => window.AgzosDebug.breakpoints.set(f, 7, { condition: 'acc > 1' }), file);
    await expect.poll(() => {
      try { return JSON.parse(fs.readFileSync(path.join(userData, 'debug', 'breakpoints.json'), 'utf8'))[dir]?.[0]?.condition; } catch { return null; }
    }).toBe('acc > 1');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('launch.json do VS Code pede confiança; Ctrl+F5 executa; Parar encerra', async () => {
  test.setTimeout(60000);
  const launch = `{
    // comentário do VS Code
    "version": "0.2.0",
    "configurations": [
      { "type": "pwa-node", "request": "launch", "name": "Servidor", "program": "\${workspaceFolder}/srv.js", "args": ["--porta", "1"], "env": { "MODO": "teste" } },
    ]
  }`;
  const { app, page, dir, errors } = await setup({
    '.vscode/launch.json': launch,
    'srv.js': 'console.log("modo", process.env.MODO, process.argv.slice(2).join(" "));\nsetInterval(() => {}, 1000);\n',
  });
  try {
    await page.keyboard.press('Control+Shift+D');
    await expect(page.locator('#debug-config-select option').first()).toHaveText('Servidor');
    await expect(page.locator('#debug-config-select')).toHaveValue('0');
    await page.keyboard.press('Control+F5');
    const dlg = page.locator('#debug-trust-dialog');
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('Confiar nesta configuração');
    await expect(dlg.locator('textarea')).toHaveValue(/comentário do VS Code/);
    await page.waitForTimeout(400);
    await shot(page, 'executar-e-depurar', 'confianca');
    await dlg.locator('button', { hasText: 'Confiar e Iniciar' }).click();
    await expect.poll(() => consoleText(page), { timeout: 15000 }).toContain('modo teste --porta 1');
    await expect(page.locator('#status-debug')).toContainText('Servidor');
    await expect(page.locator('#debug-toolbar .dbg-tb-over')).toBeHidden(); // sem depuração: sem passos
    await page.keyboard.press('Shift+F5');
    await expect(page.locator('#status-debug')).toBeHidden({ timeout: 10000 });
    await expect.poll(() => consoleText(page)).toMatch(/Processo encerrado/);

    // Já confiado: inicia direto (agora com depuração)
    await page.locator('#debug-start').click();
    await expect(page.locator('#debug-toolbar .dbg-tb-pause')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#debug-trust-dialog')).toHaveCount(0);
    // Pausar (F6) e Parar pelo menu
    await expect(page.locator('#debug-status')).toContainText('em execução');
    await expect.poll(() => consoleText(page)).toMatch(/Depurando: Servidor[\s\S]*modo teste --porta 1/);
    await page.locator('#debug-toolbar .dbg-tb-pause').click();
    await expect(page.locator('#panel-debug .dbg-frame').first()).toBeVisible({ timeout: 10000 });
    // Reiniciar (Ctrl+Shift+F5): nova sessão com depuração
    await page.keyboard.press('Control+Shift+F5');
    await expect.poll(() => consoleText(page).then((t) => t.split('Depurando: Servidor').length - 1), { timeout: 15000 }).toBe(2);
    await expect(page.locator('#debug-toolbar .dbg-tb-pause')).toBeVisible({ timeout: 15000 });
    await page.locator('#menubar .mb-title', { hasText: 'Executar' }).click();
    await page.locator('.mb-dropdown .mb-item[data-id="run.stopDebugging"]').click();
    await expect(page.locator('#debug-toolbar')).toBeHidden({ timeout: 10000 });

    // Conteúdo mudou → pergunta de novo
    fs.writeFileSync(path.join(dir, '.vscode', 'launch.json'), launch.replace('teste', 'outro'));
    await page.keyboard.press('Control+F5');
    await expect(page.locator('#debug-trust-dialog')).toBeVisible();
    await page.locator('#debug-trust-dialog button', { hasText: 'Cancelar' }).click();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Abrir/Adicionar Configuração cria .agzos/launch.json; Python executa; instaladores', async () => {
  test.setTimeout(60000);
  const { app, page, dir, errors } = await setup({ 'ola.py': 'import sys\nprint("ola do python", sys.version_info[0])\n' });
  try {
    await page.locator('#menubar .mb-title', { hasText: 'Executar' }).click();
    await page.locator('.mb-dropdown .mb-item[data-id="run.openConfigurations"]').click();
    const file = path.join(dir, '.agzos', 'launch.json');
    await expect.poll(() => fs.existsSync(file)).toBe(true);
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('Configurações de depuração do Agzos Code');
    await shot(page, 'executar-e-depurar', 'launch-json');

    await page.evaluate(() => import('./scripts/command-palette.js').then((m) => m.runCommand('debug.addConfiguration')));
    await page.locator('#cmd-list li', { hasText: 'Node.js: Anexar por Porta' }).click();
    await expect.poll(() => fs.readFileSync(file, 'utf8')).toContain('"request": "attach"');
    await expect(page.locator('#debug-config-select option', { hasText: 'Anexar (porta 9229)' })).toHaveCount(1);

    // Python: arquivo ativo, Ctrl+F5 → saída no Console de Depuração
    await page.evaluate(() => window.AgzosDebug.selectConfiguration(null));
    await page.evaluate((f) => window.AgzosEditor.openFile(f), path.join(dir, 'ola.py'));
    await focusEditor(page);
    await page.keyboard.press('Control+F5');
    await expect.poll(() => consoleText(page), { timeout: 15000 }).toContain('ola do python 3');

    // Instalar Depuradores Adicionais…
    await page.locator('#menubar .mb-title', { hasText: 'Executar' }).click();
    await page.locator('.mb-dropdown .mb-item[data-id="run.installDebuggers"]').click();
    const inst = page.locator('#debug-installers');
    await expect(inst.locator('[data-item="node"] .dbg-inst-badge')).toHaveText('Instalado');
    await expect(inst.locator('[data-item="python"] .dbg-inst-badge')).toHaveText('Instalado');
    await expect(inst.locator('[data-item="debugpy"]')).toContainText('debugpy');
    await inst.locator('.dbg-inst-tab[data-os="win32"]').click();
    await expect(inst.locator('[data-item="tsx"] code').first()).toHaveText('npm install --save-dev tsx');
    await shot(page, 'executar-e-depurar', 'instaladores', inst.locator('.dbg-inst'));
    await page.keyboard.press('Escape');
    await expect(inst).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

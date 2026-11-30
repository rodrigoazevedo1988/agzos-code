const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchApp } = require('./helpers');

const SETTINGS = { welcomeSeen: true, onboardingCompleted: true };

const TS_FIXTURE = [
  'export function soma(a: number, b: number): number {',
  '  return a + b;',
  '}',
  '',
  'export class Calculadora {',
  '  dobro(n: number): number {',
  '    return soma(n, n);',
  '  }',
  '}',
  '',
].join('\n');

const bar = (page) => page.locator('#command-center');
const input = (page) => page.locator('#cmd-input');
const list = (page) => page.locator('#cmd-list');

async function setWindowWidth(app, page, width) {
  await app.evaluate(({ BrowserWindow }, w) => {
    const win = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('renderer/index.html'));
    if (win.isMaximized()) win.unmaximize();
    win.setContentSize(w, 800);
  }, width);
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
}

async function rects(page) {
  return page.evaluate(() => {
    const r = (s) => {
      const el = document.querySelector(s);
      if (!el || el.hidden) return null;
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width };
    };
    return {
      inner: window.innerWidth,
      bar: r('#command-center'),
      menubar: r('#menubar'),
      right: r('.topbar-right'),
      palette: r('#cmd-overlay .cmd-palette'),
    };
  });
}

async function openFixture(app, page) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-cc-'));
  const file = path.join(dir, 'calc.ts');
  fs.writeFileSync(file, TS_FIXTURE);
  fs.writeFileSync(path.join(dir, 'LEIAME.md'), '# Projeto\n\n## Uso\n');
  await app.evaluate((_e, d) => global.__agzosAllowRoot(d), dir);
  await page.evaluate(async (d) => {
    const mod = await import('./scripts/file-tree.js');
    await mod.openWorkspace(d);
  }, dir);
  await page.evaluate((f) => window.AgzosEditor.openFile(f), file);
  await expect(page.locator('.monaco-editor').first()).toBeVisible();
  return { dir, file };
}

const cursor = (page) => page.evaluate(async () => {
  const m = await import('./scripts/editor.js');
  const p = m.getActiveEditor().getPosition();
  return { line: p.lineNumber, column: p.column };
});

test('barra central: centralizada na janela em 1440 e 1024 px, sem cobrir menus nem botões', async () => {
  const { app, page, errors } = await launchApp({ settings: SETTINGS });
  try {
    await expect(bar(page)).toBeVisible();
    await expect(bar(page)).toContainText('Buscar arquivos, comandos');
    await expect(bar(page)).toContainText('Ctrl+P');
    const region = await page.evaluate(() => getComputedStyle(document.getElementById('command-center')).webkitAppRegion);
    expect(region).toBe('no-drag');

    for (const width of [1440, 1024]) {
      await setWindowWidth(app, page, width);
      await expect.poll(async () => {
        const r = await rects(page);
        return Math.abs((r.bar.left + r.bar.right) / 2 - r.inner / 2);
      }).toBeLessThanOrEqual(4);
      const r = await rects(page);
      expect(r.bar.width).toBeGreaterThanOrEqual(240);
      expect(r.bar.width).toBeLessThanOrEqual(640);
      if (r.menubar) expect(r.bar.left).toBeGreaterThanOrEqual(r.menubar.right);
      expect(r.bar.right).toBeLessThanOrEqual(r.right.left);
    }

    // Janela mínima: encolhe sem cobrir os menus
    await setWindowWidth(app, page, 900);
    await expect.poll(async () => {
      const r = await rects(page);
      return r.menubar ? r.bar.left - r.menubar.right : 1;
    }).toBeGreaterThanOrEqual(0);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('clicar na barra abre o popup ancorado abaixo dela com os atalhos; Esc fecha', async () => {
  const { app, page, errors } = await launchApp({ settings: SETTINGS });
  try {
    await setWindowWidth(app, page, 1440);
    await bar(page).click();
    await expect(page.locator('#cmd-overlay')).toBeVisible();
    await expect(input(page)).toBeFocused();
    await expect(input(page)).toHaveValue('');

    const r = await rects(page);
    expect(Math.abs(r.palette.top - r.bar.bottom)).toBeLessThanOrEqual(8);
    expect(Math.abs((r.palette.left + r.palette.right) / 2 - (r.bar.left + r.bar.right) / 2)).toBeLessThanOrEqual(2);
    expect(Math.abs(r.palette.width - r.bar.width)).toBeLessThanOrEqual(2);

    const shortcuts = page.locator('#cmd-list li.cmd-item-shortcut');
    await expect(shortcuts).toHaveCount(6);
    await expect(shortcuts.nth(0)).toContainText('Ir para arquivo');
    await expect(shortcuts.nth(1)).toContainText('Mostrar e executar comandos');
    await expect(shortcuts.nth(2)).toContainText('Ir para linha');
    await expect(shortcuts.nth(3)).toContainText('Ir para símbolo no editor');
    await expect(shortcuts.nth(4)).toContainText('Buscar texto nos arquivos');
    await expect(shortcuts.nth(5)).toContainText('Mais');

    // Clicar no atalho de comandos troca o modo sem fechar
    await shortcuts.nth(1).click();
    await expect(input(page)).toHaveValue('>');
    await expect(list(page)).toContainText('Arquivo: Abrir Pasta');

    await page.keyboard.press('Escape');
    await expect(page.locator('#cmd-overlay')).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('> lista e executa comando; Backspace no prefixo volta aos arquivos; Ctrl+Shift+P abre com >', async () => {
  const { app, page, errors } = await launchApp({ settings: SETTINGS });
  try {
    await page.keyboard.press('Control+Shift+P');
    await expect(page.locator('#cmd-overlay')).toBeVisible();
    await expect(input(page)).toHaveValue(/^>/);
    await expect(list(page)).toContainText('Arquivo: Abrir Pasta');

    await input(page).fill('>');
    await input(page).press('Backspace');
    await expect(input(page)).toHaveValue('');
    await expect(page.locator('#cmd-list li.cmd-item-shortcut')).toHaveCount(6);

    await input(page).fill('> Exibir: Alternar Barra Lateral');
    await expect(list(page).locator('li').first()).toContainText('Alternar Barra Lateral');
    await input(page).press('Enter');
    await expect(page.locator('#cmd-overlay')).toBeHidden();
    await expect(page.locator('body')).toHaveClass(/sidebar-hidden/);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test(': vai para linha e coluna; Ctrl+G abre a barra com :', async () => {
  const { app, page, errors } = await launchApp({ settings: SETTINGS });
  try {
    await openFixture(app, page);
    await bar(page).click();
    await input(page).fill(':5');
    await expect(list(page)).toContainText('linha 5');
    await input(page).press('Enter');
    await expect(page.locator('#cmd-overlay')).toBeHidden();
    expect(await cursor(page)).toEqual({ line: 5, column: 1 });

    await page.locator('.monaco-editor textarea').first().focus();
    await page.keyboard.press('Control+G');
    await expect(page.locator('#cmd-overlay')).toBeVisible();
    await expect(input(page)).toHaveValue(':');
    await page.keyboard.type('2:5');
    await page.keyboard.press('Enter');
    expect(await cursor(page)).toEqual({ line: 2, column: 5 });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('@ lista símbolos do TS e vai até o escolhido; Ctrl+Shift+O abre com @; sem símbolos avisa', async () => {
  const { app, page, errors } = await launchApp({ settings: SETTINGS });
  try {
    const { dir } = await openFixture(app, page);
    await bar(page).click();
    await input(page).fill('@');
    await expect(list(page)).toContainText('soma', { timeout: 15000 });
    await expect(list(page)).toContainText('Calculadora');
    await expect(list(page)).toContainText('dobro');

    await input(page).fill('@dobro');
    await expect(list(page).locator('li')).toHaveCount(1);
    await input(page).press('Enter');
    await expect(page.locator('#cmd-overlay')).toBeHidden();
    expect((await cursor(page)).line).toBe(6);

    await page.locator('.monaco-editor textarea').first().focus();
    await page.keyboard.press('Control+Shift+O');
    await expect(input(page)).toHaveValue('@');
    await expect(list(page)).toContainText('Calculadora', { timeout: 15000 });
    await page.keyboard.press('Escape');

    // Markdown: títulos viram símbolos
    await page.evaluate((f) => window.AgzosEditor.openFile(f), path.join(dir, 'LEIAME.md'));
    await bar(page).click();
    await input(page).fill('@');
    await expect(list(page)).toContainText('Projeto');
    await expect(list(page)).toContainText('Uso');
    await page.keyboard.press('Escape');

    // Texto puro: sem provider
    const txt = path.join(dir, 'notas.txt');
    fs.writeFileSync(txt, 'nada aqui\n');
    await page.evaluate((f) => window.AgzosEditor.openFile(f), txt);
    await bar(page).click();
    await input(page).fill('@');
    await expect(list(page)).toContainText('Sem símbolos neste arquivo');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('? mostra a ajuda dos prefixos e % abre a busca com o termo', async () => {
  const { app, page, errors } = await launchApp({ settings: SETTINGS });
  try {
    await openFixture(app, page);
    await bar(page).click();
    await input(page).fill('?');
    for (const prefix of ['>', ':', '@', '%']) {
      await expect(list(page).locator('li .cmd-prefix', { hasText: prefix }).first()).toBeVisible();
    }
    await list(page).locator('li', { hasText: 'Ir para linha' }).click();
    await expect(input(page)).toHaveValue(':');

    await input(page).fill('%return soma');
    await expect(list(page)).toContainText('return soma');
    await input(page).press('Enter');
    await expect(page.locator('#cmd-overlay')).toBeHidden();
    await expect(page.locator('#panel-search')).toBeVisible();
    await expect(page.locator('#search-text')).toHaveValue('return soma');
    await expect(page.locator('#search-results')).toContainText('calc.ts', { timeout: 15000 });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

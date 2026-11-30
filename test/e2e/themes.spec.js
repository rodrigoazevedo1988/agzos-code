const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launchApp, readSettings } = require('./helpers');
const Themes = require('../../src/renderer/themes/registry.js');

// Capturas para conferência visual (test-results/ é limpo a cada execução do Playwright).
const SHOTS = path.join(__dirname, '..', '..', 'test-results', 'themes');

const BASE = { welcomeSeen: true, onboardingCompleted: true };

const cssVar = (page, name) => page.evaluate((n) => getComputedStyle(document.body).getPropertyValue(n).trim(), name);
const monacoBg = (page) => page.evaluate(() => {
  const ed = document.querySelector('.monaco-editor');
  return ed ? getComputedStyle(ed).getPropertyValue('--vscode-editor-background').trim().toUpperCase() : null;
});
const xtermBg = (page) => page.evaluate(() => {
  const vp = document.querySelector('#terminal-host .xterm .xterm-viewport');
  return vp ? getComputedStyle(vp).backgroundColor : null;
});
const current = (page) => page.evaluate(() => window.AgzosTheme.current());

function rgb(hex) {
  const [r, g, b] = Themes.color.parseHex(hex);
  return `rgb(${r}, ${g}, ${b})`;
}

async function openTerminal(page) {
  await page.click('#btn-toggle-terminal');
  await page.waitForFunction(() => !!window.AgzosState?.term?.id, null, { timeout: 10000 });
  await expect.poll(() => xtermBg(page), { timeout: 10000 }).not.toBeNull();
}

async function openAppearance(page) {
  await page.evaluate(() => import('./scripts/settings-modal.js').then((m) => m.openSettingsModal('appearance')));
  await expect(page.locator('#theme-gallery-host .tg-card').first()).toBeVisible();
}

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-themes-'));
  fs.writeFileSync(path.join(dir, 'exemplo.js'), [
    '// Soma dois números e mostra o resultado',
    "import { formatar } from './util.js';",
    '',
    'export function soma(a, b) {',
    '  const total = a + b; // 42',
    "  console.log(`Total: ${formatar(total)}`, 'ok');",
    '  return total * 2;',
    '}',
    '',
    'class Conta { saldo = 0; }',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'util.js'), 'export const formatar = (n) => n.toFixed(2);\n');
  return dir;
}

test('galeria: ≥ 70 temas, filtro, busca e clique aplica no app, no Monaco e no terminal', async () => {
  test.setTimeout(60000);
  const { app, page, userData, errors } = await launchApp({ settings: BASE });
  try {
    await openTerminal(page);
    await openAppearance(page);
    const cards = page.locator('#theme-gallery-host .tg-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(70);

    await page.locator('.tg-filter-btn[data-filter="light"]').click();
    const lightCount = await cards.count();
    expect(lightCount).toBeGreaterThanOrEqual(35);
    expect(await page.locator('#theme-gallery-host .tg-card[data-mode="dark"]').count()).toBe(0);
    await page.locator('.tg-filter-btn[data-filter="all"]').click();

    await page.locator('.tg-search').fill('roxadão');
    await expect(cards).toHaveCount(2);
    await page.locator('.tg-search').fill('verde alien');
    await expect(cards).toHaveCount(2);
    await page.locator('.tg-search').fill('');

    const neon = Themes.getTheme('neon-dark');
    await page.locator('.tg-card[data-theme-id="neon-dark"]').click();
    await expect.poll(() => cssVar(page, '--bg')).toBe(neon.colors.bg);
    await expect(page.locator('body')).toHaveClass(/theme-neon-dark/);
    await expect(page.locator('body')).toHaveClass(/theme-mode-dark/);
    await expect(page.locator('.tg-card[data-theme-id="neon-dark"]')).toHaveClass(/selected/);
    await expect.poll(() => monacoBg(page)).toBe(neon.colors.bg);
    await expect.poll(() => xtermBg(page)).toBe(rgb(neon.terminal.background));
    expect((await current(page)).monaco).toBe('neon-dark');
    await expect.poll(() => readSettings(userData).theme).toBe('neon-dark');

    const light = Themes.getTheme('rosinha-light');
    await page.locator('.tg-card[data-theme-id="rosinha-light"]').click();
    await expect.poll(() => cssVar(page, '--bg')).toBe(light.colors.bg);
    await expect(page.locator('body')).toHaveClass(/theme-mode-light/);
    await expect.poll(() => xtermBg(page)).toBe(rgb(light.terminal.background));
    await expect.poll(() => monacoBg(page)).toBe(light.colors.bg);

    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, 'galeria-rosinha-light.png') });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('paleta: Tema de Cor… com prévia ao vivo; Esc restaura e Enter confirma', async () => {
  const { app, page, userData, errors } = await launchApp({ settings: { ...BASE, theme: 'agzos-dark' } });
  try {
    const open = async () => {
      // Cursor longe da lista: hover também move a seleção da paleta
      await page.mouse.move(2, 300);
      await page.evaluate(() => import('./scripts/command-palette.js').then((m) => m.runCommand('theme.pick')));
      await expect(page.locator('#cmd-overlay')).toBeVisible();
      await expect(page.locator('#cmd-list li.active')).toContainText('Agzos Escuro');
    };
    await open();
    await page.keyboard.press('ArrowDown'); // próximo do registro: Agzos Claro
    await expect.poll(() => cssVar(page, '--bg')).toBe('#FFFFFF');
    await expect.poll(() => monacoBg(page)).toBe('#FFFFFF');
    await page.keyboard.press('ArrowDown'); // Monokai
    await expect.poll(() => cssVar(page, '--bg')).toBe('#272822');
    await page.keyboard.press('Escape');
    await expect(page.locator('#cmd-overlay')).toBeHidden();
    await expect.poll(() => cssVar(page, '--bg')).toBe('#0E0E0E');
    await expect.poll(() => monacoBg(page)).toBe('#0E0E0E');
    expect(readSettings(userData).theme).toBe('agzos-dark');

    // Busca + Enter confirma e grava
    await open();
    await page.locator('#cmd-input').fill('espacial claro');
    const esp = Themes.getTheme('espacial-light');
    await expect.poll(() => cssVar(page, '--bg')).toBe(esp.colors.bg);
    await page.keyboard.press('Enter');
    await expect(page.locator('#cmd-overlay')).toBeHidden();
    await expect.poll(() => readSettings(userData).theme).toBe('espacial-light');
    expect(await cssVar(page, '--bg')).toBe(esp.colors.bg);

    // Alternar entre claro e escuro: mesma família
    await page.evaluate(() => import('./scripts/command-palette.js').then((m) => m.runCommand('theme.toggleMode')));
    await expect.poll(() => readSettings(userData).theme).toBe('espacial-dark');
    await expect.poll(() => cssVar(page, '--bg')).toBe(Themes.getTheme('espacial-dark').colors.bg);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('Seguir o sistema alterna claro/escuro da família com o tema do SO', async () => {
  const { app, page, userData, errors } = await launchApp({ settings: { ...BASE, theme: 'verde-alien-dark' } });
  try {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openAppearance(page);
    await page.locator('#tg-follow-system').check();
    await expect.poll(() => readSettings(userData).appearance?.followSystem).toBe(true);
    expect(readSettings(userData).appearance.family).toBe('verde-alien');
    await expect.poll(() => cssVar(page, '--bg')).toBe(Themes.getTheme('verde-alien-dark').colors.bg);

    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => cssVar(page, '--bg')).toBe(Themes.getTheme('verde-alien-light').colors.bg);
    await expect(page.locator('body')).toHaveClass(/theme-verde-alien-light/);
    await expect.poll(() => monacoBg(page)).toBe(Themes.getTheme('verde-alien-light').colors.bg);

    // Troca a família: segue o modo do sistema (claro)
    await page.locator('#tg-family').selectOption('oceano');
    await expect.poll(() => cssVar(page, '--bg')).toBe(Themes.getTheme('oceano-light').colors.bg);

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => cssVar(page, '--bg')).toBe(Themes.getTheme('oceano-dark').colors.bg);

    // Desligar fica no tema que está na tela
    await page.locator('#tg-follow-system').uncheck();
    await expect.poll(() => readSettings(userData).appearance?.followSystem).toBe(false);
    expect(readSettings(userData).theme).toBe('oceano-dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(200);
    expect(await cssVar(page, '--bg')).toBe(Themes.getTheme('oceano-dark').colors.bg);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('cor de destaque personalizada, fonte, densidade e cantos aplicam e persistem após reiniciar', async () => {
  test.setTimeout(60000);
  const first = await launchApp({ settings: { ...BASE, theme: 'agzos-dark' } });
  const { userData } = first;
  try {
    const { page } = first;
    await openAppearance(page);
    await page.locator('#tg-accent').evaluate((el) => {
      el.value = '#22aaff';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect.poll(() => cssVar(page, '--accent')).toBe('#22AAFF');
    await expect.poll(() => readSettings(userData).appearance?.accentColor).toBe('#22AAFF');
    const onAccent = await cssVar(page, '--on-accent');
    expect(Themes.color.contrast(onAccent, '#22AAFF')).toBeGreaterThanOrEqual(4.5);
    // Barra de status usa o destaque
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('statusbar')).backgroundColor)).toBe('rgb(34, 170, 255)');
    expect((await current(page)).monaco).toMatch(/^agzos-dark--22aaff$/);

    // Interface: fonte, densidade e cantos (itens do próprio modal)
    const size = page.locator('.setting-item-row[data-key="appearance.uiFontSize"] input');
    await size.fill('15');
    await size.dispatchEvent('change');
    await page.locator('.setting-item-row[data-key="appearance.density"] select').selectOption('compact');
    await page.locator('.setting-item-row[data-key="appearance.radius"] select').selectOption('square');
    await expect(page.locator('body')).toHaveClass(/density-compact/);
    await expect(page.locator('body')).toHaveClass(/radius-square/);
    expect(await cssVar(page, '--ui-font-size')).toBe('15px');
    expect(await cssVar(page, '--r-scale')).toBe('0');
    await expect.poll(() => readSettings(userData).appearance).toMatchObject({ uiFontSize: 15, density: 'compact', radius: 'square' });
  } finally {
    await first.app.close();
  }

  // Reinicia com a mesma pasta de dados
  const second = await launchApp({ userData });
  try {
    const { page, errors } = second;
    await expect.poll(() => cssVar(page, '--accent')).toBe('#22AAFF');
    expect(await cssVar(page, '--bg')).toBe('#0E0E0E');
    await expect(page.locator('body')).toHaveClass(/theme-agzos-dark/);
    await expect(page.locator('body')).toHaveClass(/density-compact/);
    await expect(page.locator('body')).toHaveClass(/radius-square/);
    expect(await cssVar(page, '--ui-font-size')).toBe('15px');
    await expect.poll(() => monacoBg(page)).toBe('#0E0E0E');

    // Voltar ao destaque do tema
    await openAppearance(page);
    await page.locator('.tg-accent-reset').click();
    await expect.poll(() => cssVar(page, '--accent')).toBe('#D10A11');
    expect(errors).toEqual([]);
  } finally {
    await second.app.close();
  }
});

test('tema salvo que não existe volta para Agzos Escuro; temas antigos continuam', async () => {
  const gone = await launchApp({ settings: { ...BASE, theme: 'tema-que-sumiu' } });
  try {
    await expect(gone.page.locator('body')).toHaveClass(/theme-agzos-dark/);
    expect(await cssVar(gone.page, '--bg')).toBe('#0E0E0E');
  } finally {
    await gone.app.close();
  }
  const mono = await launchApp({ settings: { ...BASE, theme: 'monokai' } });
  try {
    await expect(mono.page.locator('body')).toHaveClass(/theme-monokai/);
    expect(await cssVar(mono.page, '--bg')).toBe('#272822');
    expect(await cssVar(mono.page, '--git-del')).toBe('#F92672');
    expect(mono.errors).toEqual([]);
  } finally {
    await mono.app.close();
  }
});

test('capturas de 4 temas (2 escuros, 2 claros) com editor, árvore e terminal', async () => {
  test.setTimeout(90000);
  const dir = workspace();
  const { app, page, errors } = await launchApp({ settings: BASE });
  try {
    await app.evaluate((_e, d) => global.__agzosAllowRoot(d), dir);
    await page.evaluate(async (d) => {
      const tree = await import('./scripts/file-tree.js');
      await tree.openWorkspace(d);
    }, dir);
    await page.evaluate((f) => import('./scripts/editor.js').then((m) => m.openFile(f)), path.join(dir, 'exemplo.js'));
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('soma');
    await openTerminal(page);
    fs.mkdirSync(SHOTS, { recursive: true });
    for (const id of ['terracota-dark', 'neon-dark', 'terracota-light', 'sakura-light']) {
      await page.evaluate((t) => window.AgzosTheme.setTheme(t), id);
      await expect.poll(() => monacoBg(page)).toBe(Themes.getTheme(id).colors.bg);
      await page.waitForTimeout(250);
      // Nome de classe usa a cor de "type" do tema
      const conta = await page.evaluate(() => {
        const span = [...document.querySelectorAll('.monaco-editor .view-lines span span')].find((s) => s.textContent === 'Conta');
        return span ? getComputedStyle(span).color : null;
      });
      expect(conta).toBe(rgb(Themes.getTheme(id).syntax.type));
      await page.screenshot({ path: path.join(SHOTS, `tema-${id}.png`) });
    }
    await page.evaluate(() => import('./scripts/settings-modal.js').then((m) => m.openSettingsModal('appearance')));
    await expect(page.locator('#theme-gallery-host .tg-card').first()).toBeVisible();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOTS, 'galeria-sakura-light.png') });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

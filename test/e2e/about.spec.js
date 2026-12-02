// Sobre o Agzos Code (1.2.5): modal no tema escolhido, no lugar do diálogo nativo.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { launchApp } = require('./helpers');

const SETTINGS = { welcomeSeen: true, onboardingCompleted: true };
const SHOTS = process.env.AGZOS_ABOUT_SHOTS || '';
const VERSION = require('../../package.json').version;

const row = (dlg, label) => dlg.locator(`.about-row:has(> dt:text-is("${label}")) > dd`);
const dialog = (page) => page.locator('#about-overlay [role="dialog"]');

async function openFromMenubar(page) {
  await page.locator('#menubar .mb-title', { hasText: 'Ajuda' }).click();
  await page.locator('.mb-dropdown .mb-item[data-id="help.menu.about"]').click();
  await expect(dialog(page)).toBeVisible();
}

test('Sobre: abre pelo menu Ajuda com versões, segue o tema e Esc fecha', async () => {
  const { app, page, errors } = await launchApp({ settings: { ...SETTINGS, theme: 'agzos-dark' } });
  // O Sobre não pode mais abrir caixa nativa nem alert().
  await app.evaluate(({ dialog: d }) => {
    global.__aboutNative = 0;
    d.showMessageBox = async () => { global.__aboutNative++; return { response: 0 }; };
  });
  page.on('dialog', (d) => { errors.push(`dialog nativo: ${d.message()}`); d.dismiss(); });
  try {
    await openFromMenubar(page);
    const dlg = dialog(page);
    await expect(dlg).toHaveAttribute('aria-modal', 'true');
    await expect(dlg.locator('#about-title')).toHaveText('Agzos Code');
    await expect(dlg.getByTestId('about-version')).toHaveText(VERSION);
    const versions = await app.evaluate(() => process.versions);
    await expect(row(dlg, 'Electron')).toHaveText(versions.electron);
    await expect(row(dlg, 'Chromium')).toHaveText(versions.chrome);
    await expect(row(dlg, 'V8')).toHaveText(versions.v8);
    await expect(row(dlg, 'Monaco')).toHaveText(/^\d+\.\d+\.\d+/);
    await expect(dlg.locator('.about-os')).toContainText('Linux');
    await expect(dlg.locator('.about-meta')).toContainText('Desenvolvimento');

    // Cores vêm do tema: fundo = --bg-soft, botão principal = --accent
    const colors = await page.evaluate(() => {
      const body = getComputedStyle(document.body);
      const probe = (v) => { const d = document.createElement('div'); d.style.color = body.getPropertyValue(v); document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; };
      return {
        bg: getComputedStyle(document.querySelector('.about-dialog')).backgroundColor,
        primary: getComputedStyle(document.querySelector('.about-btn-primary')).backgroundColor,
        softExpected: probe('--bg-soft'), accentExpected: probe('--accent'),
      };
    });
    expect(colors.bg).toBe(colors.softExpected);
    expect(colors.primary).toBe(colors.accentExpected);
    if (SHOTS) {
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(SHOTS, 'about-agzos-dark.png') });
    }

    // Foco preso: Tab a partir do último botão volta ao primeiro
    const focusables = dlg.locator('button:visible, a[href]:visible');
    const n = await focusables.count();
    await focusables.nth(n - 1).focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement.closest('#about-overlay'))).toBe(true);
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement.closest('#about-overlay'))).toBe(true);

    await page.keyboard.press('Escape');
    await expect(page.locator('#about-overlay')).toHaveCount(0);
    expect(await app.evaluate(() => global.__aboutNative)).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('Sobre: copiar informações, verificar atualizações e novidades no próprio modal', async () => {
  const { app, page, errors } = await launchApp({ settings: { ...SETTINGS, theme: 'agzos-light' } });
  try {
    await openFromMenubar(page);
    const dlg = dialog(page);

    await dlg.getByRole('button', { name: 'Copiar informações' }).click();
    await expect(dlg.locator('.about-status')).toHaveText(/Informações copiadas/);
    const clip = await app.evaluate(({ clipboard }) => clipboard.readText());
    expect(clip.split('\n')[0]).toContain(`Agzos Code ${VERSION}`);
    expect(clip).toMatch(/Electron: \d+/);
    expect(clip).toMatch(/Sistema: Linux/);

    // Fora do app instalado o updater não roda: o modal explica em vez de ficar parado
    await dlg.getByRole('button', { name: 'Verificar atualizações' }).click();
    await expect(dlg.locator('.about-status')).toHaveText('A verificação de atualizações só funciona no app instalado.');
    await expect(dlg.getByRole('button', { name: 'Verificar atualizações' })).toBeEnabled();

    await dlg.getByRole('button', { name: 'Novidades' }).click();
    await expect(dlg.locator('.about-notes')).toBeVisible();
    await expect(dlg.locator('.about-notes-title')).toHaveText(`Novidades da versão ${VERSION}`);
    await expect(dlg.locator('.about-notes-body li').first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'about-agzos-light-novidades.png') });
    await dlg.getByRole('button', { name: 'Voltar' }).click();
    await expect(dlg.locator('.about-body')).toBeVisible();
    if (SHOTS) {
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(SHOTS, 'about-agzos-light.png') });
    }

    await dlg.getByRole('button', { name: 'Fechar' }).last().click();
    await expect(page.locator('#about-overlay')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('Sobre: menu nativo (macOS) abre o mesmo modal pelo canal menu:about', async () => {
  const { app, page, errors } = await launchApp({ settings: { ...SETTINGS, theme: 'verde-alien-dark' } });
  try {
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('renderer/index.html'));
      win.webContents.send('menu:about');
    });
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByTestId('about-version')).toHaveText(VERSION);
    if (SHOTS) {
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(SHOTS, 'about-verde-alien-dark.png') });
    }
    // Abrir de novo não empilha um segundo modal
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('menu:about'));
    });
    await page.waitForTimeout(300);
    await expect(page.locator('#about-overlay')).toHaveCount(1);
    await page.mouse.click(5, 5);
    await expect(page.locator('#about-overlay')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test.beforeAll(() => { if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true }); });

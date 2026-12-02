const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { launchApp } = require('./helpers');

const SHOTS = process.env.AGZOS_DOC_SHOTS === '1';
const SHOT_DIR = path.join(__dirname, '..', '..', 'src', 'renderer', 'help', 'img', 'abrir-visualizacao');
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const SETTINGS = { welcomeSeen: true, onboardingCompleted: true };

test('Abrir Visualização… lista as visualizações agrupadas e abre a escolhida', async () => {
  const { app, page, errors } = await launchApp({ settings: SETTINGS });
  try {
    await page.evaluate(() => document.activeElement?.blur());
    await page.mouse.move(5, 300); // longe da lista: o item ativo é o primeiro
    await page.keyboard.press('Control+Shift+Q');
    await expect(page.locator('#cmd-overlay')).toBeVisible();
    await expect(page.locator('#cmd-input')).toHaveAttribute('placeholder', /visualização/i);
    const labels = await page.locator('#cmd-list li .cmd-pick-label').allTextContents();
    for (const l of ['Explorer', 'Busca', 'Terminal', 'Portas', 'Problemas', 'Configurações', 'Boas-vindas', 'Executar e Depurar', 'Console de Depuração']) {
      expect(labels).toContain(l);
    }
    // Primeiro de cada grupo marca o início do grupo
    await expect(page.locator('#cmd-list li.cmd-group-start[data-group="Painel"]')).toHaveCount(1);
    await expect(page.locator('#cmd-list li[data-pick-id="panel.terminal"] .cmd-pick-desc')).toHaveText('Painel');
    await shot(page, '01-seletor');

    await page.locator('#cmd-input').fill('termi');
    await expect(page.locator('#cmd-list li.active .cmd-pick-label')).toHaveText('Terminal');
    await shot(page, '02-busca');
    await page.keyboard.press('Enter');
    await expect(page.locator('#cmd-overlay')).toBeHidden();
    await expect(page.locator('#bottom-panel')).toBeVisible();
    await expect(page.locator('.bottom-tab.active')).toHaveAttribute('data-tab', 'terminal');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('registerView() de outro recurso aparece no seletor e pela paleta', async () => {
  const { app, page, errors } = await launchApp({ settings: SETTINGS });
  try {
    await page.evaluate(async () => {
      const m = await import('./scripts/view-registry.js');
      m.registerGroup({ id: 'testes', label: 'Grupo de Teste', order: 15 });
      m.registerView({
        id: 'test.debug', label: 'Visualização Zeta de Teste', group: 'testes', icon: 'bug',
        open: () => { window.__openedView = 'test.debug'; },
      });
    });
    // Pela paleta de comandos: "Exibir: Abrir Visualização…"
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Control+Shift+P');
    await page.locator('#cmd-input').fill('>abrir visualiza');
    await expect(page.locator('#cmd-list li.active')).toContainText('Exibir: Abrir Visualização…');
    await page.keyboard.press('Enter');
    await expect(page.locator('#cmd-input')).toHaveAttribute('placeholder', /visualização/i);
    await expect(page.locator('#cmd-list li.cmd-group-start[data-group="Grupo de Teste"]')).toHaveCount(1);
    await page.locator('#cmd-input').fill('zeta');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__openedView)).toBe('test.debug');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('menu Ver › Abrir Visualização… não está mais "Em breve"', async () => {
  const { app, page, errors } = await launchApp({ settings: SETTINGS });
  try {
    test.skip(!(await page.locator('#menubar').isVisible()), 'barra de menus in-app oculta');
    await page.locator('#menubar .mb-title', { hasText: 'Ver' }).click();
    const item = page.locator('[data-id="view.openView"]');
    await expect(item).not.toHaveClass(/coming-soon/);
    await item.click();
    await expect(page.locator('#cmd-input')).toHaveAttribute('placeholder', /visualização/i);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

// Central de Ajuda (help-center.js) e modal expandido dos Módulos Agzos (modules-gallery.js).
const { test, expect } = require('@playwright/test');
const { launchApp, readSettings } = require('./helpers');

const base = { welcomeSeen: true, onboardingCompleted: true };
// Cada teste sobe o app (~15 s aqui) e percorre vários passos.
test.setTimeout(90000);
const CARDS = 5 + 4 + 3;

const helpDialog = (page) => page.locator('#help-center-overlay .hc[role="dialog"]');
const galleryDialog = (page) => page.locator('#modules-gallery-overlay .mg[role="dialog"]');

test('Central de Ajuda: menu Ajuda › Documentação, índice, busca, links, anterior/próxima, imagens e Esc', async () => {
  const { app, page, errors } = await launchApp({ settings: base });
  try {
    await page.locator('#menubar .mb-title', { hasText: 'Ajuda' }).click();
    await page.locator('.mb-dropdown .mb-item[data-id="help.menu.docs"]').click();
    const dlg = helpDialog(page);
    await expect(dlg).toBeVisible();
    await expect(dlg).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('#help-center-overlay')).toHaveAttribute('data-slug', 'central-de-ajuda');
    await expect(dlg.locator('.hc-md h1')).toHaveText('Central de Ajuda');

    // Índice por categoria, descoberto do diretório (sem índice central)
    const nav = dlg.locator('.hc-nav');
    await expect(nav.locator('.hc-group-title').first()).toHaveText('Primeiros passos');
    await expect(nav.locator('.hc-link[data-slug="modulos"]')).toBeVisible();
    await expect(nav.locator('.hc-link[aria-current="page"]')).toHaveAttribute('data-slug', 'central-de-ajuda');

    // Foco começa na busca; Tab fica preso no diálogo
    await expect(dlg.locator('.hc-search input')).toBeFocused();
    for (let i = 0; i < 25; i++) await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement.closest('.hc'))).toBe(true);

    // Link help:modulos dentro do texto
    await dlg.locator('.hc-md a[href="help:modulos"]').first().click();
    await expect(page.locator('#help-center-overlay')).toHaveAttribute('data-slug', 'modulos');
    await expect(dlg.locator('.hc-md h1')).toHaveText('Módulos Agzos');

    // Imagens relativas carregam
    const img = dlg.locator('.hc-md img[src$="img/modulos/broom.png"]');
    await expect(img).toHaveCount(1);
    await expect.poll(() => img.evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
    await expect(dlg.locator('.hc-figure figcaption').first()).toContainText('em uso no Agzos Code');

    // Anterior volta para a Central de Ajuda
    await dlg.locator('.hc-page-prev').click();
    await expect(page.locator('#help-center-overlay')).toHaveAttribute('data-slug', 'central-de-ajuda');
    await expect(dlg.locator('.hc-page-next')).toBeVisible();

    // Busca sem acento, com trecho destacado; Enter abre o 1º resultado
    const search = dlg.locator('.hc-search input');
    await search.fill('producao');
    await expect(nav.locator('.hc-results .hc-link').first()).toHaveAttribute('data-slug', 'modulos');
    await expect(nav.locator('.hc-link-snippet mark').first()).toBeVisible();
    await search.press('Enter');
    await expect(page.locator('#help-center-overlay')).toHaveAttribute('data-slug', 'modulos');
    await search.fill('xyzsemresultado');
    await expect(nav.locator('.hc-nav-status')).toHaveText('Nada encontrado. Tente outras palavras.');

    // 1º Esc limpa a busca, 2º fecha
    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(dlg).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();

    // Abrir direto numa âncora
    await page.evaluate(() => import('./scripts/help-center.js').then((m) => m.openHelp('modulos#cofre-env')));
    await expect(page.locator('#help-center-overlay')).toHaveAttribute('data-slug', 'modulos');
    await expect.poll(() => page.evaluate(() => {
      const h = document.getElementById('hc-cofre-env');
      const main = document.querySelector('.hc-main');
      return h && Math.abs(h.getBoundingClientRect().top - main.getBoundingClientRect().top) < 80;
    })).toBe(true);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('Central de Ajuda: comando "Ajuda: Abrir Documentação" na paleta', async () => {
  const { app, page } = await launchApp({ settings: base });
  try {
    await page.locator('#editor-host').click();
    await page.keyboard.press('Control+Shift+P');
    await page.keyboard.type('Ajuda: Abrir Documentação');
    await page.keyboard.press('Enter');
    await expect(helpDialog(page)).toBeVisible();
  } finally {
    await app.close();
  }
});

test('Módulos: botão Expandir só no hub; modal com lista, filtros, busca e detalhe', async () => {
  const { app, page, errors } = await launchApp({ settings: base });
  try {
    const expand = page.locator('#btn-modules-expand');
    await expect(expand).toBeHidden(); // Explorer
    await page.click('.activity-btn[data-view="modules"]');
    await expect(expand).toBeVisible();
    await expect(expand).toHaveAttribute('aria-label', 'Expandir Módulos Agzos');
    await expand.click();

    const dlg = galleryDialog(page);
    await expect(dlg).toBeVisible();
    await expect(dlg).toHaveAttribute('aria-modal', 'true');
    const options = dlg.locator('[role="listbox"] [role="option"]');
    await expect(options).toHaveCount(CARDS);
    await expect(dlg.locator('.mg-count')).toHaveText(`${CARDS - 1} de ${CARDS - 1} habilitados`);

    // 1º selecionado e focado; detalhe com captura, passos, atalhos e configurações
    await expect(options.first()).toHaveAttribute('aria-selected', 'true');
    await expect(options.first()).toBeFocused();
    const detail = dlg.locator('.mg-detail');
    await expect(detail).toHaveAttribute('data-module', 'broom');
    await expect(detail.locator('.mg-hero-name')).toHaveText('Vassoura de Produção');
    await expect(detail.locator('.mg-steps li')).toHaveCount(5);
    await expect(detail.locator('.mg-sec-title', { hasText: 'Atalhos e comandos' })).toBeVisible();
    await expect(detail.locator('.mg-sec-title', { hasText: 'Configurações' })).toBeVisible();
    const shot = detail.locator('.mg-shot img');
    await expect.poll(() => shot.evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);

    // Setas navegam
    await page.keyboard.press('ArrowDown');
    await expect(detail).toHaveAttribute('data-module', 'envVault');
    await expect(options.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Home');
    await expect(detail).toHaveAttribute('data-module', 'broom');

    // Filtro Em breve → Sandbox com placeholder (sem botão Abrir)
    await dlg.locator('.mg-filter[data-filter="soon"]').click();
    await expect(options).toHaveCount(1);
    await expect(detail).toHaveAttribute('data-module', 'sandbox');
    await expect(detail.locator('.mg-shot-soon')).toBeVisible();
    await expect(detail.locator('[data-action="open"]')).toHaveCount(0);
    await expect(detail.locator('.mg-state-soon')).toContainText('Em breve');

    // Busca sem acento (nome ou comando)
    await dlg.locator('.mg-filter[data-filter="all"]').click();
    await dlg.locator('.mg-search input').fill('arvore');
    await expect(options).toHaveCount(1);
    await expect(detail).toHaveAttribute('data-module', 'tree');
    await dlg.locator('.mg-search input').fill('nadaassim');
    await expect(options).toHaveCount(0);
    await expect(dlg.locator('.mg-empty')).toHaveText('Nenhum módulo com esse filtro.');
    await dlg.locator('.mg-search input').fill('');

    // Foco preso
    for (let i = 0; i < 20; i++) await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement.closest('.mg'))).toBe(true);

    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('Módulos: desabilitar pelo modal salva, reflete na lateral e no filtro; Enter abre o módulo', async () => {
  const { app, page, userData } = await launchApp({ settings: base });
  try {
    await page.click('.activity-btn[data-view="modules"]');
    await page.click('#btn-modules-expand');
    const dlg = galleryDialog(page);
    await dlg.locator('[role="option"][data-module="envVault"]').click();
    const sw = dlg.locator('.mg-detail [role="switch"]');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(sw).toContainText('Desabilitado');
    await expect(page.locator('#panel-modules .module-card[data-module="envVault"]')).toContainText('Desabilitado');
    await expect.poll(() => readSettings(userData).modules?.envVault?.enabled).toBe(false);

    await dlg.locator('.mg-filter[data-filter="off"]').click();
    await expect(dlg.locator('[role="option"]')).toHaveCount(1);
    await sw.click();
    await expect(dlg.locator('[role="option"]')).toHaveCount(0);
    await expect.poll(() => readSettings(userData).modules?.envVault?.enabled).toBe(true);

    // Enter abre o módulo na lateral e fecha o modal
    await dlg.locator('.mg-filter[data-filter="all"]').click();
    await dlg.locator('[role="option"][data-module="snippets"]').click();
    await page.keyboard.press('Enter');
    await expect(dlg).toBeHidden();
    await expect(page.locator('#panel-modules .module-view[data-module="snippets"]')).toBeVisible();

    // Expandir com um módulo aberto já seleciona ele; "Documentação" abre a ajuda na seção
    await page.click('#btn-modules-expand');
    await expect(dlg.locator('.mg-detail')).toHaveAttribute('data-module', 'snippets');
    await dlg.locator('.mg-detail [data-action="docs"]').click();
    await expect(dlg).toBeHidden();
    await expect(helpDialog(page)).toBeVisible();
    await expect(page.locator('#help-center-overlay')).toHaveAttribute('data-slug', 'modulos');
    await expect(page.locator('#hc-snippets')).toBeVisible();
  } finally {
    await app.close();
  }
});

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchApp } = require('./helpers');

// AGZOS_DOC_SHOTS=1 salva capturas para a documentação (src/renderer/help/img/layout-do-editor)
const SHOTS = process.env.AGZOS_DOC_SHOTS === '1';
const SHOT_DIR = path.join(__dirname, '..', '..', 'src', 'renderer', 'help', 'img', 'layout-do-editor');
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const SETTINGS = { welcomeSeen: true, onboardingCompleted: true };
const PNG = fs.readFileSync(path.join(__dirname, 'fixtures', 'viewers', 'tiny.png'));

function makeWorkspace() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-layout-')));
  fs.writeFileSync(path.join(dir, 'app.js'), 'export function soma(a, b) {\n  return a + b;\n}\n');
  fs.writeFileSync(path.join(dir, 'util.js'), 'export const PI = 3.14;\n');
  fs.writeFileSync(path.join(dir, 'notas.md'), '# Notas\n\nTexto.\n');
  fs.writeFileSync(path.join(dir, 'logo.png'), PNG);
  return dir;
}

async function openWorkspace(app, page, dir) {
  await app.evaluate((_e, d) => global.__agzosAllowRoot(d), dir);
  await page.evaluate(async (d) => {
    const mod = await import('./scripts/file-tree.js');
    await mod.openWorkspace(d);
  }, dir);
}

const open = (page, p, groupId) => page.evaluate(([fp, g]) => window.AgzosEditor.openFile(fp, g ? { groupId: g } : {}), [p, groupId]);
const groupsInfo = (page) => page.evaluate(async () => {
  const m = await import('./scripts/editor-groups.js');
  return {
    count: m.groupCount(),
    focused: m.focusedGroup().id,
    groups: m.getGroups().map((g) => ({ id: g.id, tabs: g.tabs.map((p) => p.split(/[\\/]/).pop()), active: g.active && g.active.split(/[\\/]/).pop() })),
  };
});
// Divide e espera terminar (runCommand não espera a promessa)
const split = (page, dir = 'right') => page.evaluate(async (d) => {
  const m = await import('./scripts/editor-groups.js');
  await m.splitEditor(d);
}, dir);
const run = (page, id) => page.evaluate(async (c) => {
  const m = await import('./scripts/command-palette.js');
  return m.runCommand(c);
}, id);

test.describe('Layout do Editor (grupos)', () => {
  let ctx;
  test.beforeEach(async () => {
    const launched = await launchApp({ settings: SETTINGS });
    const dir = makeWorkspace();
    await openWorkspace(launched.app, launched.page, dir);
    ctx = { ...launched, dir };
  });
  test.afterEach(async () => {
    await ctx?.app.close();
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  });

  test('Ctrl+\\ divide à direita com o mesmo arquivo; edição sincronizada', async () => {
    const { page, dir, errors } = ctx;
    await open(page, path.join(dir, 'app.js'));
    await page.locator('.editor-group .monaco-editor .view-lines').first().click();
    await page.keyboard.press('Control+\\');
    await expect(page.locator('.editor-group')).toHaveCount(2);
    let info = await groupsInfo(page);
    expect(info.groups.map((g) => g.tabs)).toEqual([['app.js'], ['app.js']]);
    expect(info.focused).toBe(info.groups[1].id);

    // Os dois Monaco usam o mesmo modelo
    const shared = await page.evaluate(async () => {
      const m = await import('./scripts/editor-groups.js');
      const [a, b] = m.getGroups();
      return !!a.editor.getModel() && a.editor.getModel() === b.editor.getModel();
    });
    expect(shared).toBe(true);
    await page.keyboard.type('// editado ');
    await expect.poll(() => page.evaluate(async () => {
      const m = await import('./scripts/editor-groups.js');
      return m.getGroups()[0].editor.getValue();
    })).toContain('// editado');
    // Aba suja nos dois grupos
    await expect(page.locator('.editor-group .tab.dirty')).toHaveCount(2);
    await shot(page, '01-dividir-direita');

    // Fechar a aba num grupo não pergunta (o arquivo segue aberto no outro) e fecha o grupo vazio
    let asked = false;
    page.once('dialog', (d) => { asked = true; d.dismiss(); });
    await page.locator('.editor-group.focused .tab .close').click();
    await expect(page.locator('.editor-group')).toHaveCount(1);
    expect(asked).toBe(false);
    info = await groupsInfo(page);
    expect(info.groups[0].tabs).toEqual(['app.js']);
    expect(errors).toEqual([]);
  });

  test('Ctrl+1/Ctrl+2 focam grupos; título e barra de status seguem o editor focado', async () => {
    const { page, dir, errors } = ctx;
    await open(page, path.join(dir, 'app.js'));
    await split(page);
    await expect(page.locator('.editor-group')).toHaveCount(2);
    await expect.poll(async () => (await groupsInfo(page)).groups[1].active).toBe('app.js');
    await open(page, path.join(dir, 'notas.md'));
    await expect(page.locator('#status-lang')).toHaveText('Markdown');
    await expect.poll(() => page.title()).toContain('notas.md');

    await page.locator('.editor-group').first().locator('.view-lines').click();
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Control+1');
    await expect.poll(() => page.title()).toContain('app.js');
    await expect(page.locator('#status-lang')).toHaveText('JavaScript');
    expect(await page.evaluate(() => window.AgzosState.activePath.split('/').pop())).toBe('app.js');
    await expect(page.locator('.editor-group').first()).toHaveClass(/focused/);
    // #tabs fica no grupo focado
    await expect(page.locator('#tabs .tab.active')).toContainText('app.js');

    await page.keyboard.press('Control+2');
    await expect.poll(() => page.title()).toContain('notas.md');
    await expect(page.locator('#tabs .tab.active')).toContainText('notas.md');
    // Ctrl+3 com dois grupos cria o terceiro à direita
    await page.keyboard.press('Control+3');
    await expect(page.locator('.editor-group')).toHaveCount(3);
    expect(errors).toEqual([]);
  });

  test('layouts prontos, inverter e unir todos os grupos', async () => {
    const { page, dir, errors } = ctx;
    await open(page, path.join(dir, 'app.js'));
    await open(page, path.join(dir, 'util.js'));
    await run(page, 'editor.layout.grid');
    await expect(page.locator('.editor-group')).toHaveCount(4);
    await expect(page.locator('.editor-group.is-empty')).toHaveCount(3);
    await expect(page.locator('.editor-group.is-empty .eg-empty-title').first()).toHaveText('Grupo vazio');
    await open(page, path.join(dir, 'notas.md'), (await groupsInfo(page)).groups[3].id);
    await shot(page, '02-grade');

    await run(page, 'editor.layout.twoColumns');
    await expect(page.locator('.editor-group')).toHaveCount(2);
    let info = await groupsInfo(page);
    // Grupos que sobram são juntados no último
    expect(info.groups[0].tabs).toEqual(['app.js', 'util.js']);
    expect(info.groups[1].tabs).toEqual(['notas.md']);
    const before = await page.locator('.editor-group').first().boundingBox();
    expect(await page.locator('.eg-root > .eg-row').count()).toBe(1);

    await page.keyboard.press('Shift+Alt+0');
    await expect(page.locator('.eg-root > .eg-column')).toHaveCount(1);
    const after = await page.locator('.editor-group').first().boundingBox();
    expect(after.width).toBeGreaterThan(before.width);

    await run(page, 'editor.joinAllGroups');
    await expect(page.locator('.editor-group')).toHaveCount(1);
    info = await groupsInfo(page);
    expect(info.groups[0].tabs.sort()).toEqual(['app.js', 'notas.md', 'util.js']);
    expect(errors).toEqual([]);
  });

  test('divisória redimensiona os grupos', async () => {
    const { page, dir, errors } = ctx;
    await open(page, path.join(dir, 'app.js'));
    await split(page);
    await expect(page.locator('.editor-group')).toHaveCount(2);
    const g1 = await page.locator('.editor-group').first().boundingBox();
    const sash = await page.locator('.eg-sash').boundingBox();
    await page.mouse.move(sash.x + sash.width / 2, sash.y + sash.height / 2);
    await page.mouse.down();
    await page.mouse.move(sash.x + 120, sash.y + sash.height / 2, { steps: 6 });
    await page.mouse.up();
    const g1b = await page.locator('.editor-group').first().boundingBox();
    expect(g1b.width).toBeGreaterThan(g1.width + 80);
    expect(errors).toEqual([]);
  });

  test('arrastar aba para outro grupo e para a borda (divide)', async () => {
    const { page, dir, errors } = ctx;
    await open(page, path.join(dir, 'app.js'));
    await open(page, path.join(dir, 'util.js'));
    await split(page);
    await expect(page.locator('.editor-group')).toHaveCount(2);
    const first = page.locator('.editor-group').nth(0);
    const second = page.locator('.editor-group').nth(1);

    // app.js do grupo 1 → faixa de abas do grupo 2
    await first.locator('.tab', { hasText: 'app.js' }).dragTo(second.locator('.eg-tabs-bar'));
    await expect.poll(async () => (await groupsInfo(page)).groups.map((g) => g.tabs)).toEqual([['util.js'], ['util.js', 'app.js']]);

    // util.js do grupo 2 → borda de baixo do grupo 2: divide para baixo
    const body = await second.locator('.eg-body').boundingBox();
    await second.locator('.tab', { hasText: 'util.js' }).dragTo(second.locator('.eg-body'), {
      targetPosition: { x: body.width / 2, y: body.height - 10 },
    });
    await expect(page.locator('.editor-group')).toHaveCount(3);
    const info = await groupsInfo(page);
    expect(info.groups.map((g) => g.tabs)).toEqual([['util.js'], ['app.js'], ['util.js']]);
    await expect(page.locator('.eg-column')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('visualizadores (imagem) funcionam dentro de um grupo ao lado do texto', async () => {
    const { page, dir, errors } = ctx;
    await open(page, path.join(dir, 'app.js'));
    await split(page);
    await open(page, path.join(dir, 'logo.png'));
    const second = page.locator('.editor-group').nth(1);
    await expect(second.locator('.viewer-host .viewer-image')).toBeVisible();
    await expect(page.locator('#viewer-host .viewer-image')).toBeVisible();
    await expect(page.locator('#status-lang')).toHaveText('Imagem');
    // O primeiro grupo segue com o texto
    await expect(page.locator('.editor-group').nth(0).locator('.viewer-host')).toBeHidden();
    await expect(page.locator('.editor-group').nth(0).locator('.view-lines')).toContainText('soma');
    await page.locator('.editor-group').nth(0).locator('.view-lines').click();
    await expect(page.locator('#status-lang')).toHaveText('JavaScript');
    await shot(page, '03-visualizador-ao-lado');
    expect(errors).toEqual([]);
  });

  test('depurador: ponto de interrupção aparece no grupo certo (modelo compartilhado)', async () => {
    const { page, dir, errors } = ctx;
    await open(page, path.join(dir, 'util.js'));
    await split(page);
    await open(page, path.join(dir, 'app.js'));
    await split(page);
    // grupos: [util.js] [app.js] [app.js]; F9 na linha 2 do app.js no grupo focado
    await page.evaluate(() => import('./scripts/editor.js').then((m) => {
      const ed = m.getActiveEditor();
      ed.setPosition({ lineNumber: 2, column: 1 });
      ed.focus();
    }));
    await page.keyboard.press('F9');
    const groups = page.locator('.editor-group');
    await expect(groups.nth(1).locator('.debug-bp-glyph')).toHaveCount(1);
    await expect(groups.nth(2).locator('.debug-bp-glyph')).toHaveCount(1);
    await expect(groups.nth(0).locator('.debug-bp-glyph')).toHaveCount(0);
    expect(await page.evaluate(async () => {
      const m = await import('./scripts/editor-groups.js');
      return m.getGroups().map((g) => g.editor.getModel()?.__agzosPath?.split('/').pop());
    })).toEqual(['util.js', 'app.js', 'app.js']);
    expect(errors).toEqual([]);
  });

  test('menu Ver › Layout do Editor funciona (sem "Em breve")', async () => {
    const { page, dir, errors } = ctx;
    test.skip(!(await page.locator('#menubar').isVisible()), 'barra de menus in-app oculta');
    await open(page, path.join(dir, 'app.js'));
    await page.locator('#menubar .mb-title', { hasText: 'Ver' }).click();
    const layoutItem = page.locator('[data-id="view.editorLayout"]');
    await expect(layoutItem).not.toHaveClass(/coming-soon/);
    await layoutItem.hover();
    await shot(page, '04-menu-layout');
    await page.locator('[data-id="layout.threeColumns"]').click();
    await expect(page.locator('.editor-group')).toHaveCount(3);
    expect(errors).toEqual([]);
  });
});

test('layout e abas são restaurados ao reabrir a pasta', async () => {
  test.setTimeout(90000);
  const dir = makeWorkspace();
  const first = await launchApp({ settings: SETTINGS });
  try {
    await openWorkspace(first.app, first.page, dir);
    await open(first.page, path.join(dir, 'app.js'));
    await split(first.page);
    await open(first.page, path.join(dir, 'util.js'));
    await expect.poll(() => first.page.evaluate((d) => {
      const raw = localStorage.getItem(`agzos.editorLayout:${d}`);
      return raw ? JSON.parse(raw).groups.length : 0;
    }, dir)).toBe(2);
  } finally {
    await first.app.close();
  }
  const second = await launchApp({ settings: SETTINGS, userData: first.userData });
  try {
    await openWorkspace(second.app, second.page, dir);
    await expect(second.page.locator('.editor-group')).toHaveCount(2);
    await expect.poll(async () => (await groupsInfo(second.page)).groups.map((g) => g.tabs)).toEqual([['app.js'], ['app.js', 'util.js']]);
    await expect.poll(async () => (await groupsInfo(second.page)).focused).toBe((await groupsInfo(second.page)).groups[1].id);
    const info = await groupsInfo(second.page);
    expect(info.groups[1].active).toBe('util.js');
    expect(info.focused).toBe(info.groups[1].id);
    expect(second.errors).toEqual([]);
  } finally {
    await second.app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

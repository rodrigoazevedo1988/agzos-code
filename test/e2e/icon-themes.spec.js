const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchApp, readSettings } = require('./helpers');

const SHOTS = path.join(__dirname, '..', '..', 'test-results', 'icon-themes');

function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-icons-'));
  const write = (rel, body = '') => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  for (const f of ['src/App.vue', 'src/index.ts', 'src/main.js', 'src/styles.css', 'src/api.go', 'src/lib.rs', 'src/page.astro',
    'tests/app.test.ts', 'docs/guia.md', '.github/workflows/ci.yml', 'components/Botao.svelte']) write(f, '// x\n');
  for (const f of ['package.json', 'tsconfig.json', 'Dockerfile', 'docker-compose.yml', '.env', '.gitignore', 'README.md',
    'LICENSE', 'vite.config.ts', 'Makefile', 'yarn.lock', 'logo.png', 'dados.csv', 'schema.prisma', 'query.sql', 'notas.ipynb']) write(f, '');
  return root;
}

async function openWorkspace(app, page, dir) {
  await app.evaluate((_electron, d) => global.__agzosAllowRoot(d), dir);
  await page.evaluate(async (d) => {
    const mod = await import('./scripts/file-tree.js');
    await mod.openWorkspace(d);
  }, dir);
  await expect(page.locator('.tree-node').filter({ hasText: 'package.json' })).toBeVisible();
}

/** Assinatura dos ícones do Explorer (classe + marcação) para comparar temas. */
function treeSignature(page) {
  return page.evaluate(() => [...document.querySelectorAll('#file-tree .tree-icon')].slice(0, 12)
    .map((el) => `${el.className}|${el.innerHTML}|${el.textContent}`).join('\n'));
}

async function openAppearance(page) {
  await page.locator('#btn-settings').click();
  await expect(page.locator('#settings-modal-overlay')).toBeVisible();
  await page.locator('.settings-category-item[data-cat="appearance"]').click();
  await expect(page.locator('#icon-theme-gallery-host .icon-gallery-card').first()).toBeVisible();
}

test('galeria lista os temas, aplica no Explorer e nas abas e persiste após reiniciar', async () => {
  const ws = makeWorkspace();
  let { app, page, userData, errors } = await launchApp({
    settings: { welcomeSeen: true, onboardingCompleted: true, iconTheme: 'lucide-color' },
  });
  try {
    await openWorkspace(app, page, ws);
    await page.evaluate(async (p) => (await import('./scripts/editor.js')).openFile(p), path.join(ws, 'package.json'));
    await expect(page.locator('.tab .tab-icon').first()).toBeVisible();
    const before = await treeSignature(page);
    const tabBefore = await page.locator('.tab .tab-icon').first().evaluate((el) => el.outerHTML);

    await openAppearance(page);
    const cards = page.locator('#icon-theme-gallery-host .icon-gallery-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(34);
    // Cada cartão tem a mini árvore de prévia
    await expect(cards.first().locator('.icon-gallery-row')).toHaveCount(12);
    await expect(page.locator('#icon-theme-gallery-host .icon-gallery-card[aria-pressed="true"]')).toHaveAttribute('data-theme-id', 'lucide-color');

    // Busca e filtro por estilo
    await page.locator('.icon-gallery-search').fill('colmeia');
    await expect(cards).toHaveCount(1);
    await page.locator('.icon-gallery-search').fill('');
    await page.locator('.icon-gallery-chip[data-style="solid"]').click();
    const solids = await cards.count();
    expect(solids).toBeGreaterThanOrEqual(3);
    expect(solids).toBeLessThan(34);
    await page.locator('.icon-gallery-chip[data-style="all"]').click();

    await page.locator('.icon-gallery-card[data-theme-id="hexagonos"]').click();
    await expect.poll(() => readSettings(userData).iconTheme).toBe('hexagonos');
    await expect(page.locator('.icon-gallery-card[data-theme-id="hexagonos"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.settings-control-select[data-key="iconTheme"]')).toHaveValue('hexagonos');
    await page.keyboard.press('Escape');
    await expect(page.locator('#settings-modal-overlay')).toBeHidden();

    await expect(page.locator('#file-tree .tree-icon.ith-hexagon').first()).toBeVisible();
    expect(await treeSignature(page)).not.toBe(before);
    const tabAfter = await page.locator('.tab .tab-icon').first().evaluate((el) => el.outerHTML);
    expect(tabAfter).not.toBe(tabBefore);
    expect(tabAfter).toContain('ith-hexagon');
    expect(errors).toEqual([]);

    // Reinicia com o mesmo userData: o tema continua
    await app.close();
    ({ app, page, errors } = await launchApp({ userData }));
    await openWorkspace(app, page, ws);
    await expect(page.locator('#file-tree .tree-icon.ith-hexagon').first()).toBeVisible();
    expect(readSettings(userData).iconTheme).toBe('hexagonos');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('paleta "Tema de Ícones…": prévia ao vivo nas setas, Esc restaura e Enter confirma', async () => {
  const ws = makeWorkspace();
  const { app, page, userData, errors } = await launchApp({
    settings: { welcomeSeen: true, onboardingCompleted: true, iconTheme: 'lucide-color' },
  });
  try {
    await openWorkspace(app, page, ws);
    const original = await treeSignature(page);
    const runPicker = () => page.evaluate(async () => (await import('./scripts/command-palette.js')).runCommand('pref.iconTheme'));

    await runPicker();
    await expect(page.locator('#cmd-overlay')).toBeVisible();
    await expect(page.locator('#cmd-list li')).toHaveCount(await page.evaluate(async () => (await import('./scripts/icon-theme.js')).ICON_THEME_REGISTRY.length));
    await page.keyboard.press('ArrowDown');
    // Prévia: a árvore muda sem gravar
    await expect.poll(() => treeSignature(page)).not.toBe(original);
    expect(readSettings(userData).iconTheme).toBe('lucide-color');
    await page.keyboard.press('Escape');
    await expect(page.locator('#cmd-overlay')).toBeHidden();
    await expect.poll(() => treeSignature(page)).toBe(original);
    expect(await page.evaluate(() => window.AgzosState.settings.iconTheme)).toBe('lucide-color');

    // Filtra e confirma com Enter
    await runPicker();
    await page.locator('#cmd-input').fill('Retrô');
    await page.keyboard.press('Enter');
    await expect.poll(() => readSettings(userData).iconTheme).toBe('retro-8bit');
    await expect(page.locator('#file-tree .tree-icon.ith-pixel').first()).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('screenshots de 6 temas nos temas de cor claro e escuro', async () => {
  test.setTimeout(120000);
  const ws = makeWorkspace();
  const { app, page, errors } = await launchApp({
    settings: { welcomeSeen: true, onboardingCompleted: true, iconTheme: 'lucide-color' },
  });
  try {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.setViewportSize({ width: 1100, height: 760 }).catch(() => {});
    await openWorkspace(app, page, ws);
    for (const dir of ['src', 'tests', '.github']) {
      await page.locator('#file-tree .tree-node .name').getByText(dir, { exact: true }).first().click();
    }
    for (const f of ['src/index.ts', 'package.json', 'README.md']) {
      await page.evaluate(async (p) => (await import('./scripts/editor.js')).openFile(p), path.join(ws, f));
    }
    // Desempenho: 2000 ícones (arquivos variados + pastas) não ficam visivelmente mais lentos que o tema padrão
    const timing = await page.evaluate(async () => {
      const m = await import('./scripts/icon-theme.js');
      const exts = ['js', 'ts', 'vue', 'css', 'md', 'json', 'png', 'go', 'rs', 'py', 'yml', 'sql', 'lock', 'svg', 'txt', 'zzz'];
      const run = (theme) => {
        m.clearIconCache();
        const host = document.createElement('div');
        const t0 = performance.now();
        for (let i = 0; i < 2000; i++) {
          host.appendChild(i % 8 === 0 ? m.renderFolderIcon(i % 16 === 0, `pasta${i % 40}`, theme) : m.renderFileIcon(`arquivo${i}.${exts[i % exts.length]}`, theme));
        }
        return performance.now() - t0;
      };
      const best = (theme) => Math.min(run(theme), run(theme), run(theme));
      run('lucide-color'); run('vitral'); // aquece
      return { base: best('lucide-color'), solid: best('agzos-solid'), vitral: best('vitral'), retro: best('retro-8bit') };
    });
    console.log('[ícones] 2000 nós (ms):', JSON.stringify(timing));
    for (const v of [timing.solid, timing.vitral, timing.retro]) expect(v).toBeLessThan(Math.max(timing.base * 3, timing.base + 40));

    const themes = ['agzos-duotone', 'agzos-solid', 'siglas-quadradas', 'retro-8bit', 'etiquetas', 'acento', 'vitral', 'alto-contraste'];
    for (const color of ['agzos-dark', 'agzos-light']) {
      await page.evaluate(async (c) => {
        (await import('./scripts/editor.js')).applyTheme(c);
        document.body.className = document.body.className.replace(/theme-[\w-]+/g, '').trim() + ` theme-${c}`;
      }, color);
      for (const id of themes) {
        await page.evaluate(async (t) => (await import('./scripts/icon-theme-apply.js')).applyIconTheme(t, { persist: false }), id);
        await page.waitForTimeout(80);
        await page.screenshot({ path: path.join(SHOTS, `${id}-${color}.png`), clip: { x: 0, y: 0, width: 760, height: 560 } });
      }
      await openAppearance(page);
      await page.locator('#icon-theme-gallery-card').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, `galeria-${color}.png`) });
      await page.keyboard.press('Escape');
      await expect(page.locator('#settings-modal-overlay')).toBeHidden();
    }
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

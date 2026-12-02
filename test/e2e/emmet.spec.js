const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launchApp, readSettings } = require('./helpers');

const base = { welcomeSeen: true, onboardingCompleted: true };

test.describe.configure({ timeout: 90_000 });

async function setup(files, settings = {}) {
  const workspace = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-emmet-e2e-')));
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(workspace, name), content);
  const launched = await launchApp({ settings: { ...base, ...settings } });
  const { app, page } = launched;
  await app.evaluate((_e, d) => global.__agzosAllowRoot(d), workspace);
  await page.evaluate((d) => import('./scripts/file-tree.js').then((m) => m.openWorkspace(d)), workspace);
  const open = async (rel) => {
    await page.evaluate((p) => window.AgzosEditor.openFile(p), path.join(workspace, rel));
    // Clique real: focus() no textarea não atualiza o editorTextFocus depois de trocar o modelo.
    await page.locator('#editor-host .monaco-editor .view-lines').first().click();
  };
  const close = async () => { await app.close(); fs.rmSync(workspace, { recursive: true, force: true }); };
  return { ...launched, workspace, open, close };
}

const text = (page) => page.evaluate(() => import('./scripts/editor.js').then((m) => m.getActiveEditor().getValue()));
/** Troca o texto e põe o cursor no fim da linha `line` (1-based). */
const setText = (page, value, line) => page.evaluate(({ v, l }) => import('./scripts/editor.js').then((m) => {
  const ed = m.getActiveEditor();
  ed.setValue(v);
  const ln = l || ed.getModel().getLineCount();
  ed.setPosition({ lineNumber: ln, column: ed.getModel().getLineMaxColumn(ln) });
  ed.focus();
}), { v: value, l: line });

async function typeAndTab(page, abbr) {
  await page.keyboard.type(abbr, { delay: 20 });
  // Sugestão aberta (chega assíncrona no JS/TS): Esc fecha — o Tab dela aceitaria a sugestão.
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
}

test('Emmet: Tab expande em HTML com tabstops, palavra solta indenta, JS comum não expande', async () => {
  const env = await setup({ 'index.html': '', 'app.js': '', 'App.jsx': '', 'style.scss': '' });
  const { page } = env;
  try {
    await env.open('index.html');
    await setText(page, '');
    await typeAndTab(page, 'ul>li*3');
    await expect.poll(() => text(page)).toBe('<ul>\n  <li></li>\n  <li></li>\n  <li></li>\n</ul>');
    // Tabstops: digita no 1º li, Tab vai ao 2º.
    await page.keyboard.type('um');
    await page.keyboard.press('Tab');
    await page.keyboard.type('dois');
    await expect.poll(() => text(page)).toBe('<ul>\n  <li>um</li>\n  <li>dois</li>\n  <li></li>\n</ul>');

    await setText(page, '');
    await typeAndTab(page, 'div.card>h2+p');
    await expect.poll(() => text(page)).toBe('<div class="card">\n  <h2></h2>\n  <p></p>\n</div>');

    // Palavra desconhecida: Tab normal (espaços até a próxima parada de tab).
    await setText(page, 'foo');
    await page.keyboard.press('Tab');
    await expect.poll(() => text(page)).toBe('foo ');

    // JSX: className.
    await env.open('App.jsx');
    await setText(page, '');
    await typeAndTab(page, 'div.card');
    await expect.poll(() => text(page)).toBe('<div className="card"></div>');

    // JS comum: sem Emmet.
    await env.open('app.js');
    await setText(page, 'ul>li');
    await page.keyboard.press('Tab');
    await expect.poll(() => text(page)).toBe('ul>li ');

    // SCSS: m10 → margin.
    await env.open('style.scss');
    await setText(page, 'a {\n  \n}', 2);
    await typeAndTab(page, 'm10');
    await expect.poll(() => text(page)).toBe('a {\n  margin: 10px;\n}');
    expect(env.errors).toEqual([]);
  } finally { await env.close(); }
});

test('Emmet: sugestão com prévia, comando do menu, Envolver com Abreviação e configuração desligada', async () => {
  const env = await setup({ 'index.html': '' });
  const { page } = env;
  try {
    await env.open('index.html');
    await setText(page, '');
    await page.keyboard.type('ul>li*2', { delay: 20 });
    await page.keyboard.press('Control+Space');
    const suggest = page.locator('.monaco-editor .suggest-widget');
    await expect(suggest).toContainText('ul>li*2');
    await expect(suggest).toContainText('Emmet');
    await page.keyboard.press('Escape');

    // Menu Editar › Expandir Abreviação Emmet (aceita palavra solta).
    await setText(page, 'section');
    await page.locator('#menubar .mb-title', { hasText: 'Editar' }).click();
    const item = page.locator('.mb-dropdown .mb-item[data-id="edit.emmet"]');
    await expect(item).not.toHaveClass(/coming-soon/);
    await item.click();
    await expect.poll(() => text(page)).toBe('<section></section>');

    // Envolver: seleção vai para dentro da abreviação (pela paleta → diálogo).
    await setText(page, 'Olá\nmundo');
    await page.evaluate(() => import('./scripts/editor.js').then((m) => m.getActiveEditor().setSelection({ startLineNumber: 1, startColumn: 1, endLineNumber: 2, endColumn: 6 })));
    await page.evaluate(() => import('./scripts/command-palette.js').then((m) => m.runCommand('emmet.wrap')));
    const dlg = page.locator('#emmet-wrap-dialog');
    await dlg.locator('input').fill('ul>li*');
    await dlg.locator('.git-btn-primary').click();
    await expect.poll(() => text(page)).toBe('<ul>\n  <li>Olá</li>\n  <li>mundo</li>\n</ul>');

    // Configuração desligada: Tab volta a ser só Tab.
    await page.evaluate(async () => {
      window.AgzosState.settings.editor.emmetTabExpand = false;
      (await import('./scripts/emmet.js')).refreshEmmet();
    });
    await setText(page, '');
    await typeAndTab(page, 'div');
    await expect.poll(() => text(page)).toBe('div ');
    expect(env.errors).toEqual([]);
  } finally { await env.close(); }
});

test('Emmet: configuração aparece nas Configurações e é salva', async () => {
  const { app, page, userData } = await launchApp({ settings: base });
  try {
    await page.evaluate(() => import('./scripts/settings-modal.js').then((m) => m.openSettingsModal()));
    await page.fill('#settings-search-input', 'Emmet');
    const row = page.locator('.setting-item-row[data-key="editor.emmetTabExpand"]');
    await expect(row).toContainText('Emmet: Expandir com Tab');
    const box = row.locator('input[type="checkbox"]');
    await expect(box).toBeChecked();
    await box.uncheck();
    await expect.poll(() => readSettings(userData).editor?.emmetTabExpand).toBe(false);
  } finally { await app.close(); }
});

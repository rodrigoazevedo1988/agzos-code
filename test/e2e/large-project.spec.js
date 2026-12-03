// Desempenho em projeto grande (1.2.6): Explorer virtualizado, Quick Open com índice
// e arquivo grande aberto no modo leve. Tempos com folga para CI/xvfb.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchApp } = require('./helpers');

const SETTINGS = { welcomeSeen: true, onboardingCompleted: true };

function makeProject() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-big-')));
  const write = (rel, text = '') => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  };
  for (let i = 0; i < 3000; i++) write(`big/item${String(i).padStart(4, '0')}.txt`, 'x');
  for (let m = 0; m < 50; m++) for (let f = 0; f < 40; f++) write(`src/mod${m}/file${f}.js`, `export const v = ${f};\n`);
  for (let p = 0; p < 200; p++) for (let f = 0; f < 5; f++) write(`node_modules/pkg${p}/f${f}.js`, '');
  const line = 'const valor = chamada(argumento1, argumento2) + outra("texto", 12345); // comentário\n';
  write('grande.js', line.repeat(Math.ceil((3 * 1024 * 1024) / line.length)));
  return root;
}

test('projeto grande: Explorer virtualizado, Ctrl+P acha arquivo fundo e arquivo grande abre leve', async () => {
  test.setTimeout(150000);
  const root = makeProject();
  const { app, page, errors } = await launchApp({ settings: SETTINGS });
  try {
    await app.evaluate((_e, d) => global.__agzosAllowRoot(d), root);
    await page.evaluate(async (d) => (await import('./scripts/file-tree.js')).openWorkspace(d), root);
    const bigRow = page.locator('#file-tree .tree-row[data-path$="/big"]');
    await expect(bigRow).toBeVisible();

    // Pasta com 3 mil itens: abre rápido e só a parte visível vai para o DOM.
    const t0 = Date.now();
    await bigRow.click();
    await expect(page.locator('#file-tree .tree-row[data-path$="item0000.txt"]')).toBeVisible();
    expect(Date.now() - t0).toBeLessThan(5000);
    const domRows = await page.locator('#file-tree .tree-row').count();
    expect(domRows).toBeGreaterThan(10);
    expect(domRows).toBeLessThan(300);
    await expect(page.locator('#file-tree')).toHaveClass(/tree-virtual/);

    // Rolar até o fim desenha as últimas linhas (e a barra tem a altura da lista toda).
    await page.evaluate(() => { document.getElementById('file-tree').closest('.sidebar-content').scrollTop = 1e9; });
    const last = page.locator('#file-tree .tree-row[data-path$="/src"]');
    await expect(last).toBeVisible();
    await expect(page.locator('#file-tree .tree-row[data-path$="item0000.txt"]')).toHaveCount(0);

    // Clique na linha desenhada depois da rolagem ainda funciona (eventos delegados).
    await last.click();
    await expect(page.locator('#file-tree .tree-row[data-path$="/src/mod0"]')).toBeVisible();
    await page.evaluate(() => { document.getElementById('file-tree').closest('.sidebar-content').scrollTop = 0; });
    await page.locator('#file-tree .tree-row[data-path$="item0001.txt"]').click();
    await expect(page.locator('.tab.active .label')).toHaveText('item0001.txt');

    // Recolher a pasta grande volta ao desenho completo.
    await page.locator('#file-tree .tree-row[data-path$="/big"]').click();
    await expect(page.locator('#file-tree')).not.toHaveClass(/tree-virtual/);

    // Ctrl+P: arquivo que antes ficava fora do limite de 1.500 (a pasta grande enchia a lista).
    const t1 = Date.now();
    await page.evaluate(async () => (await import('./scripts/command-palette.js')).showQuickOpen());
    await page.locator('#cmd-input').fill('mod49/file39');
    await expect(page.locator('#cmd-list li', { hasText: 'file39.js' }).first()).toBeVisible({ timeout: 10000 });
    expect(Date.now() - t1).toBeLessThan(10000);
    await expect(page.locator('#cmd-list li', { hasText: 'node_modules' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Arquivo de 3 MB: abre como texto simples, sem minimapa, com aviso; continua editável.
    await page.evaluate((f) => window.AgzosEditor.openFile(f), path.join(root, 'grande.js'));
    await expect(page.locator('.toast', { hasText: 'Arquivo grande' })).toBeVisible();
    const info = await page.evaluate(async () => {
      const m = await import('./scripts/editor.js');
      const ed = m.getActiveEditor();
      const monaco = m.getMonaco();
      return {
        lang: ed.getModel().getLanguageId(),
        minimap: ed.getOption(monaco.editor.EditorOption.minimap).enabled,
        folding: ed.getOption(monaco.editor.EditorOption.folding),
      };
    });
    expect(info).toEqual({ lang: 'plaintext', minimap: false, folding: false });
    await page.locator('.monaco-editor').first().click();
    await page.keyboard.type('// editado');
    const dirty = await page.evaluate((f) => {
      const file = window.AgzosState.files.get(f);
      return { dirty: file.dirty, has: file.content.includes('// editado') };
    }, path.join(root, 'grande.js'));
    expect(dirty).toEqual({ dirty: true, has: true });

    // Voltar a um arquivo comum religa os recursos do editor.
    await page.evaluate((f) => window.AgzosEditor.openFile(f), path.join(root, 'src', 'mod0', 'file0.js'));
    const back = await page.evaluate(async () => {
      const m = await import('./scripts/editor.js');
      const ed = m.getActiveEditor();
      const monaco = m.getMonaco();
      return { lang: ed.getModel().getLanguageId(), folding: ed.getOption(monaco.editor.EditorOption.folding) };
    });
    expect(back).toEqual({ lang: 'javascript', folding: true });
    // O texto editado do arquivo grande sobrevive à troca de aba (modelo liberado).
    const kept = await page.evaluate((f) => window.AgzosState.files.get(f).content.includes('// editado'), path.join(root, 'grande.js'));
    expect(kept).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

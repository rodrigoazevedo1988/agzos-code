#!/usr/bin/env node
/* global window, document */ // usados dentro de page.evaluate (rodam no renderer)
/**
 * Capturas reais dos Módulos Agzos para o modal expandido e a Central de Ajuda.
 *
 * Abre o app (Playwright + Electron, mesmo launchApp dos e2e) num projeto de exemplo,
 * usa cada módulo habilitado e salva src/renderer/help/img/modulos/<id>.png
 * (1280×800, reduzido a 256 cores com o ImageMagick quando disponível; alvo < 200 KB).
 *
 * Uso (Linux sem tela): xvfb-run -a node tools/capture-module-shots.js [id …]
 * Sem ids, captura todos.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { launchApp } = require('../test/e2e/helpers');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'src', 'renderer', 'help', 'img', 'modulos');
const WIDTH = 1280;
const HEIGHT = 800;
const MAX_BYTES = 200 * 1024;

const FILES = {
  'src/carrinho.js': `import { formatarMoeda, calcularFrete } from './util.js';
import { log } from './debug.js';

// calcula o total do carrinho
export function totalCarrinho(itens) {
  console.log('itens recebidos', itens);
  let total = 0;
  for (const item of itens) {
    total += item.preco * item.qtd; // soma
  }
  console.debug('total', total);
  return formatarMoeda(total);
  console.log('nunca roda');
}
`,
  'src/util.js': `export const formatarMoeda = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const calcularFrete = (cep) => (cep.startsWith('0') ? 15 : 25);
`,
  'src/pedido.ts': `type Item = { sku: string; preco: number; qtd: number };
type Cupom = { codigo: string; desconto: number };
type Pedido = { id: string; itens: Item[]; cupom?: Cupom };

// ! não chame antes de validar o estoque
// ? o desconto entra antes ou depois do frete
// TODO: aplicar o cupom por categoria
// * regra fiscal: arredondar no fim
// // const legado = calcularLegado(pedido);
export function total(pedido: Pedido): number {
  const bruto = pedido.itens.reduce((s, i) => s + i.preco * i.qtd, 0);
  const desconto: string = pedido.cupom?.desconto ?? 0;
  return bruto - desconto;
}

export const exemplo: Pedido = {
  id: 1,
  itens: [{ sku: 'A1', preco: 10, qtd: 2 }],
};
`,
  'src/estilo.css': `.botao{color:#fff;background:#d10a11;padding:8px 16px}
.botao:hover{filter:brightness(1.1)}
`,
  'index.html': `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>Loja Agzos</title><link rel="stylesheet" href="src/estilo.css"></head>
<body><h1>Loja Agzos</h1><button class="botao">Comprar</button></body>
</html>
`,
  '.env': 'DATABASE_URL=postgres://loja:s3nh4@localhost:5432/loja\nSTRIPE_SECRET_KEY=sk_live_51HxExemploNaoReal\nAPP_PORT=3000\nMAIL_FROM=contato@loja.example\n',
  '.env.example': 'DATABASE_URL=\nAPP_PORT=3000\n',
  '.gitignore': 'node_modules\n',
  'README.md': '# Loja Agzos\n\nProjeto de exemplo.\n',
};

function makeWorkspace() {
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-shots-')));
  const dir = path.join(parent, 'loja-agzos');
  fs.mkdirSync(dir);
  for (const [name, content] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  // Histórico do Git para o Git Slider
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  try {
    git('init', '-q');
    git('config', 'user.email', 'dev@loja.example');
    git('config', 'user.name', 'Dev Loja');
    git('add', '-A', '--', 'src', 'index.html', '.gitignore', 'README.md');
    git('commit', '-q', '-m', 'feat: carrinho inicial');
    const f = path.join(dir, 'src/carrinho.js');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf-8').replace('let total = 0;', 'let total = 0;\n  const frete = calcularFrete(\'01000\');'));
    git('commit', '-q', '-am', 'feat: frete no carrinho');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf-8').replace('return formatarMoeda(total);', 'return formatarMoeda(total + frete);'));
    git('commit', '-q', '-am', 'fix: soma o frete no total');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf-8').replace('// soma', '// soma o item'));
  } catch (err) {
    console.warn('git indisponível; Git Slider sem commits:', err.message);
  }
  return dir;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function openFile(page, dir, rel) {
  await page.evaluate((p) => window.AgzosEditor.openFile(p), path.join(dir, rel));
  await page.waitForTimeout(500);
}

async function run(page, id) {
  await page.evaluate((cmd) => import('./scripts/command-palette.js').then((m) => m.runCommand(cmd)), id);
}

async function module(page, id) {
  await page.evaluate((m) => import('./scripts/modules-hub.js').then((x) => x.openModule(m)), id);
}

/** Espera os diagnósticos do TypeScript chegarem ao editor (o worker demora na 1ª vez). */
async function waitMarkers(page) {
  await page.waitForFunction(() => {
    const monaco = window.monaco;
    return !!monaco && monaco.editor.getModelMarkers({}).some((m) => m.severity >= 8);
  }, null, { timeout: 20000 }).catch(() => console.warn('sem diagnósticos do TypeScript'));
  await page.waitForTimeout(800);
}

async function reset(page) {
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    document.querySelectorAll('.tool-dialog-overlay, .broom-overlay, .overlay.active').forEach((o) => {
      if (o.id !== 'settings-modal-overlay') o.remove?.();
    });
  });
  await page.evaluate(() => import('./scripts/editor.js').then((m) => m.closeAllTabs?.()));
  await page.evaluate(() => import('./scripts/modules-hub.js').then((m) => m.showModulesHub()));
  await page.waitForTimeout(200);
}

/** Cursor no começo da 1ª ocorrência de `text` no arquivo ativo. */
async function cursorAt(page, text) {
  await page.evaluate((t) => import('./scripts/editor.js').then((m) => {
    const ed = m.getActiveEditor();
    const [match] = ed.getModel().findMatches(t, false, false, true, null, false);
    const pos = { lineNumber: match.range.startLineNumber, column: match.range.startColumn + 1 };
    ed.setPosition(pos);
    ed.revealLineInCenter(pos.lineNumber);
    ed.focus();
  }), text);
}

const SCENES = {
  async broom(page, dir) {
    await openFile(page, dir, 'src/carrinho.js');
    await run(page, 'broom.cleanFile');
    await page.waitForTimeout(1500);
  },
  async envVault(page, dir) {
    await openFile(page, dir, 'src/carrinho.js');
    await module(page, 'envVault');
    await page.waitForTimeout(1500);
  },
  async snippets(page, dir) {
    await openFile(page, dir, 'index.html');
    await module(page, 'snippets');
    await page.waitForTimeout(3000);
  },
  async gitSlider(page, dir) {
    await openFile(page, dir, 'src/carrinho.js');
    await run(page, 'history.timeline');
    await page.waitForTimeout(1500);
    // seleciona o penúltimo marcador para mostrar um diff
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(1500);
  },
  async inlineErrors(page, dir) {
    await openFile(page, dir, 'src/pedido.ts');
    await module(page, 'inlineErrors');
    await waitMarkers(page);
  },
  async prettyErrors(page, dir) {
    await openFile(page, dir, 'src/pedido.ts');
    await module(page, 'prettyErrors');
    await waitMarkers(page);
    await cursorAt(page, 'id: 1');
    await page.evaluate(() => import('./scripts/editor.js').then((m) => m.getActiveEditor().trigger('captura', 'editor.action.showHover', {})));
    await page.waitForTimeout(1500);
  },
  async highlighter(page, dir) {
    await openFile(page, dir, 'src/pedido.ts');
    await module(page, 'highlighter');
    await page.waitForTimeout(2500);
  },
  async formatter(page, dir) {
    await openFile(page, dir, 'src/estilo.css');
    await module(page, 'formatter');
    await page.waitForTimeout(500);
    await page.evaluate(() => import('./scripts/editor.js').then((m) => m.getActiveEditor().trigger('captura', 'editor.action.formatDocument', {})));
    await page.waitForTimeout(2500);
  },
  async tree(page, dir) {
    await openFile(page, dir, 'README.md');
    await module(page, 'tree');
    await run(page, 'agzos.tree.generate');
    await page.waitForTimeout(1500);
  },
  async snap(page, dir) {
    await openFile(page, dir, 'src/util.js');
    await module(page, 'snap');
    await page.evaluate(() => import('./scripts/editor.js').then((m) => {
      const ed = m.getActiveEditor();
      ed.setSelection({ startLineNumber: 1, startColumn: 1, endLineNumber: 2, endColumn: 200 });
    }));
    await run(page, 'agzos.snap.capture');
    await page.waitForTimeout(2500);
  },
  async liveServer(page, dir) {
    await openFile(page, dir, 'index.html');
    await run(page, 'agzos.live.start');
    await page.waitForTimeout(1200);
    await module(page, 'liveServer');
    await page.waitForTimeout(800);
  },
};

function optimize(file) {
  try {
    execFileSync('convert', [file, '-strip', '-colors', '256', `PNG8:${file}`], { stdio: 'ignore' });
  } catch {
    console.warn('ImageMagick (convert) indisponível: PNG sem redução de cores.');
  }
  return fs.statSync(file).size;
}

async function main() {
  const only = process.argv.slice(2);
  const ids = only.length ? only : Object.keys(SCENES);
  fs.mkdirSync(OUT, { recursive: true });
  const dir = makeWorkspace();
  const { app, page } = await launchApp({
    settings: { welcomeSeen: true, onboardingCompleted: true, theme: 'agzos-dark', update: { autoDownload: false } },
  });
  try {
    await app.evaluate(({ BrowserWindow, shell }, size) => {
      // Ao Vivo/links: nada abre o navegador do sistema durante a captura.
      shell.openExternal = async () => {};
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('renderer/index.html'));
      w.setContentSize(size.w, size.h);
    }, { w: WIDTH, h: HEIGHT });
    await app.evaluate((_e, d) => global.__agzosAllowRoot(d), dir);
    await page.evaluate((d) => import('./scripts/file-tree.js').then((m) => m.openWorkspace(d)), dir);
    // Sem o painel da IA: sobra largura para o editor (mensagens no fim da linha).
    await page.evaluate(() => window.AgzosAiDock?.hide?.());
    await page.click('.activity-btn[data-view="modules"]');
    await wait(800);
    for (const id of ids) {
      if (!SCENES[id]) { console.warn(`cena desconhecida: ${id}`); continue; }
      await reset(page);
      await SCENES[id](page, dir);
      // Sem anel de foco do botão clicado por último na foto.
      await page.evaluate(() => { if (document.activeElement?.closest?.('#activitybar, .activity-bar, nav')) document.activeElement.blur(); });
      const file = path.join(OUT, `${id}.png`);
      await page.screenshot({ path: file });
      const size = optimize(file);
      console.log(`${id}.png ${(size / 1024).toFixed(0)} KB${size >= MAX_BYTES ? '  (acima de 200 KB!)' : ''}`);
    }
  } finally {
    await app.close();
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
}

main().catch((err) => { console.error(err); process.exit(1); });

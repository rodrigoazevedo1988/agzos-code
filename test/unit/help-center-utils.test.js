// Central de Ajuda — funções puras do renderer (índice, busca, navegação, links e imagens).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/help-center-utils.js')).href);

const DOCS = [
  { slug: 'editor', title: 'Editor', category: 'Editor', order: 20, text: 'O editor usa o Monaco.' },
  { slug: 'central-de-ajuda', title: 'Central de Ajuda', category: 'Primeiros passos', order: 1, text: 'Como usar a ajuda.' },
  { slug: 'modulos', title: 'Módulos Agzos', category: 'Módulos', order: 1, text: '## Vassoura de Produção\nRemove console.log antes do deploy.' },
  { slug: 'atalhos', title: 'Atalhos', category: 'Editor', order: 10, text: 'Ctrl+P abre arquivos.' },
  { slug: 'extra', title: 'Extra', category: 'Zeta', order: 999, text: 'outra coisa' },
];

test('groupByCategory: "Primeiros passos" primeiro, depois pela menor ordem; docs por ordem', async () => {
  const { groupByCategory } = await load();
  const groups = groupByCategory(DOCS);
  assert.deepEqual(groups.map((g) => g.category), ['Primeiros passos', 'Módulos', 'Editor', 'Zeta']);
  assert.deepEqual(groups.find((g) => g.category === 'Editor').docs.map((d) => d.slug), ['atalhos', 'editor']);
});

test('flatOrder e neighbors seguem o índice', async () => {
  const { flatOrder, neighbors } = await load();
  const order = flatOrder(DOCS);
  assert.deepEqual(order.map((d) => d.slug), ['central-de-ajuda', 'modulos', 'atalhos', 'editor', 'extra']);
  assert.deepEqual(neighbors(order, 'modulos'), { prev: order[0], next: order[2] });
  assert.equal(neighbors(order, 'central-de-ajuda').prev, null);
  assert.equal(neighbors(order, 'extra').next, null);
  assert.deepEqual(neighbors(order, 'nao-existe'), { prev: null, next: null });
});

test('searchDocs: ignora acento/caixa, título pesa mais e traz trecho', async () => {
  const { searchDocs } = await load();
  assert.deepEqual(searchDocs(DOCS, ''), []);
  const r = searchDocs(DOCS, 'modulos');
  assert.equal(r[0].doc.slug, 'modulos');
  const c = searchDocs(DOCS, 'CONSOLE.LOG');
  assert.equal(c.length, 1);
  assert.match(c[0].snippet, /console\.log/);
  const multi = searchDocs(DOCS, 'ctrl arquivos');
  assert.deepEqual(multi.map((x) => x.doc.slug), ['atalhos']);
  assert.deepEqual(searchDocs(DOCS, 'zzz'), []);
});

test('parseHelpHref: help:slug e help:slug#ancora', async () => {
  const { parseHelpHref } = await load();
  assert.deepEqual(parseHelpHref('help:modulos'), { slug: 'modulos', anchor: '' });
  assert.deepEqual(parseHelpHref('help:modulos#vassoura'), { slug: 'modulos', anchor: 'vassoura' });
  assert.equal(parseHelpHref('https://x.com'), null);
  assert.equal(parseHelpHref('help:../x'), null);
  assert.equal(parseHelpHref(null), null);
});

test('slugifyHeading: remove acentos e pontuação', async () => {
  const { slugifyHeading } = await load();
  assert.equal(slugifyHeading('Vassoura de Produção'), 'vassoura-de-producao');
  assert.equal(slugifyHeading('  Cofre .env — atalhos!  '), 'cofre-env-atalhos');
});

test('resolveHelpAsset: relativo vira caminho dentro de help/; absoluto/data ficam', async () => {
  const { resolveHelpAsset } = await load();
  const base = 'file:///app/src/renderer/index.html';
  assert.equal(resolveHelpAsset('img/modulos/broom.png', base), 'file:///app/src/renderer/help/img/modulos/broom.png');
  assert.equal(resolveHelpAsset('./img/a b.png', base), 'file:///app/src/renderer/help/img/a%20b.png');
  assert.equal(resolveHelpAsset('data:image/png;base64,AA', base), 'data:image/png;base64,AA');
  assert.equal(resolveHelpAsset('https://x.com/a.png', base), null, 'imagem remota bloqueada');
  assert.equal(resolveHelpAsset('../../main/main.js', base), null, 'não sai da pasta help');
});

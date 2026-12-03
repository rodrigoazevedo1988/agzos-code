const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/tree-virtual.js')).href);

const dir = (name, children, expanded = true) => ({ name, path: `/${name}`, isDirectory: true, expanded, children });
const file = (name) => ({ name, path: `/${name}`, isDirectory: false });

test('flattenVisible: só pastas expandidas e já lidas, na ordem da tela', async () => {
  const { flattenVisible } = await load();
  const root = dir('root', [dir('a', [file('a1'), file('a2')]), dir('b', [file('b1')], false), dir('c', null), file('z')]);
  const rows = flattenVisible(root);
  assert.deepEqual(rows.map((r) => `${r.depth}:${r.node.name}`), ['0:root', '1:a', '2:a1', '2:a2', '1:b', '1:c', '1:z']);
});

test('flattenVisible: raiz virtual (workspace) não aparece; pastas dela com depth 0', async () => {
  const { flattenVisible } = await load();
  const rows = flattenVisible({ virtual: true, isDirectory: true, expanded: true, children: [dir('api', [file('x')]), dir('web', null, false)] });
  assert.deepEqual(rows.map((r) => `${r.depth}:${r.node.name}`), ['0:api', '1:x', '0:web']);
});

test('flattenVisible: pasta com 50 mil itens sem estourar a pilha', async () => {
  const { flattenVisible } = await load();
  const children = Array.from({ length: 50000 }, (_, i) => file(`f${i}`));
  let deep = dir('fundo', [file('ultimo')]);
  for (let i = 0; i < 3000; i++) deep = dir(`n${i}`, [deep]);
  const rows = flattenVisible(dir('root', [deep, ...children]));
  assert.equal(rows.length, 1 + 3001 + 1 + 50000);
});

test('visibleWindow: janela com margem e espaçadores do tamanho certo', async () => {
  const { visibleWindow } = await load();
  const w = visibleWindow({ count: 5000, rowHeight: 20, scrollTop: 1000, viewHeight: 400, overscan: 10 });
  assert.deepEqual(w, { first: 40, last: 80, padTop: 800, padBottom: (5000 - 80) * 20 });
  // Início e fim da lista: limites respeitados
  assert.deepEqual(visibleWindow({ count: 5000, rowHeight: 20, scrollTop: 0, viewHeight: 400, overscan: 10 }).first, 0);
  const end = visibleWindow({ count: 5000, rowHeight: 20, scrollTop: 1e9, viewHeight: 400, overscan: 10 });
  assert.equal(end.last, 5000);
  assert.equal(end.padBottom, 0);
  assert.ok(end.first <= end.last);
  // Valores inválidos não quebram
  const bad = visibleWindow({ count: 10, rowHeight: 0, scrollTop: -5, viewHeight: NaN });
  assert.equal(bad.first, 0);
  assert.equal(bad.last, 10);
});

test('compareEntries: pastas primeiro, depois por nome', async () => {
  const { compareEntries } = await load();
  const list = [file('b.js'), dir('z', null), file('a.js'), dir('m', null)].sort(compareEntries);
  assert.deepEqual(list.map((e) => e.name), ['m', 'z', 'a.js', 'b.js']);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/view-registry.js')).href);

test('view-registry: registra, lista por grupo e remove', async () => {
  const { createViewRegistry } = await load();
  const reg = createViewRegistry();
  const off = reg.registerView({ id: 'b', label: 'Busca', group: 'sidebar', open() {} });
  reg.registerView({ id: 'term', label: 'Terminal', group: 'panel', open() {} });
  reg.registerView({ id: 'a', label: 'Explorer', group: 'sidebar', order: 1, open() {} });
  reg.registerView({ id: 'cfg', label: 'Configurações', group: 'editor', open() {} });
  assert.deepEqual(reg.listViews().map((v) => v.id), ['a', 'b', 'term', 'cfg']);
  off();
  assert.deepEqual(reg.listViews().map((v) => v.id), ['a', 'term', 'cfg']);
});

test('view-registry: valida a definição e substitui pelo mesmo id', async () => {
  const { createViewRegistry } = await load();
  const reg = createViewRegistry();
  assert.throws(() => reg.registerView({ label: 'x', open() {} }), /id/);
  assert.throws(() => reg.registerView({ id: 'x', open() {} }), /label/);
  assert.throws(() => reg.registerView({ id: 'x', label: 'X' }), /open/);
  reg.registerView({ id: 'x', label: 'Um', open() {} });
  reg.registerView({ id: 'x', label: 'Dois', open() {} });
  assert.equal(reg.listViews().length, 1);
  assert.equal(reg.listViews()[0].label, 'Dois');
  assert.equal(reg.listViews()[0].group, 'other');
});

test('view-registry: grupo desconhecido vai para "Outras", grupos novos podem ser registrados', async () => {
  const { createViewRegistry } = await load();
  const reg = createViewRegistry();
  reg.registerView({ id: 'x', label: 'X', group: 'nada', open() {} });
  reg.registerGroup({ id: 'debug', label: 'Depuração', order: 15 });
  reg.registerView({ id: 'dbg', label: 'Executar e Depurar', group: 'debug', open() {} });
  reg.registerView({ id: 'e', label: 'Explorer', group: 'sidebar', open() {} });
  assert.deepEqual(reg.listViews().map((v) => v.id), ['e', 'dbg', 'x']);
});

test('view-registry: itens do seletor com cabeçalho de grupo e abertura', async () => {
  const { createViewRegistry } = await load();
  const reg = createViewRegistry();
  const opened = [];
  reg.registerView({ id: 'e', label: 'Explorer', group: 'sidebar', icon: 'files', hint: 'Ctrl+Shift+E', open: () => opened.push('e') });
  reg.registerView({ id: 's', label: 'Busca', group: 'sidebar', open: () => opened.push('s') });
  reg.registerView({ id: 't', label: 'Terminal', group: 'panel', open: () => opened.push('t') });
  const items = reg.pickerItems();
  assert.deepEqual(items.map((i) => i.label), ['Explorer', 'Busca', 'Terminal']);
  assert.equal(items[0].groupStart, 'Barra Lateral');
  assert.equal(items[1].groupStart, undefined);
  assert.equal(items[2].groupStart, 'Painel');
  assert.equal(items[0].icon, 'files');
  assert.equal(items[0].hint, 'Ctrl+Shift+E');
  assert.equal(items[0].description, 'Barra Lateral');
  items[2].run();
  assert.deepEqual(opened, ['t']);
  assert.equal(reg.openView('s'), true);
  assert.equal(reg.openView('nada'), false);
  assert.deepEqual(opened, ['t', 's']);
});

test('view-registry: when() esconde a visualização indisponível', async () => {
  const { createViewRegistry } = await load();
  const reg = createViewRegistry();
  let ok = false;
  reg.registerView({ id: 'x', label: 'X', group: 'panel', when: () => ok, open() {} });
  assert.equal(reg.pickerItems().length, 0);
  ok = true;
  assert.equal(reg.pickerItems().length, 1);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/editor-layout.js')).href);

const g = (id) => ({ type: 'group', id });

test('editor-layout: dividir à direita cria linha com dois grupos meio a meio', async () => {
  const { splitGroup, groupIds } = await load();
  const root = splitGroup(g(1), 1, 'right', 2);
  assert.equal(root.type, 'branch');
  assert.equal(root.dir, 'row');
  assert.deepEqual(groupIds(root), [1, 2]);
  assert.deepEqual(root.sizes, [0.5, 0.5]);
});

test('editor-layout: dividir à esquerda/acima põe o novo grupo antes', async () => {
  const { splitGroup, groupIds } = await load();
  assert.deepEqual(groupIds(splitGroup(g(1), 1, 'left', 2)), [2, 1]);
  const up = splitGroup(g(1), 1, 'up', 2);
  assert.equal(up.dir, 'column');
  assert.deepEqual(groupIds(up), [2, 1]);
});

test('editor-layout: dividir na mesma orientação insere irmão (sem aninhar)', async () => {
  const { splitGroup, groupIds } = await load();
  let root = splitGroup(g(1), 1, 'right', 2);
  root = splitGroup(root, 2, 'right', 3);
  assert.equal(root.dir, 'row');
  assert.equal(root.children.length, 3);
  assert.deepEqual(groupIds(root), [1, 2, 3]);
  assert.ok(Math.abs(root.sizes.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.deepEqual(root.sizes, [0.5, 0.25, 0.25]);
});

test('editor-layout: dividir na outra orientação aninha um ramo', async () => {
  const { splitGroup, groupIds } = await load();
  let root = splitGroup(g(1), 1, 'right', 2);
  root = splitGroup(root, 2, 'down', 3);
  assert.equal(root.dir, 'row');
  assert.equal(root.children[1].type, 'branch');
  assert.equal(root.children[1].dir, 'column');
  assert.deepEqual(groupIds(root), [1, 2, 3]);
});

test('editor-layout: remover grupo colapsa ramos de um filho só', async () => {
  const { splitGroup, removeGroup, groupIds } = await load();
  let root = splitGroup(g(1), 1, 'right', 2);
  root = splitGroup(root, 2, 'down', 3);
  root = removeGroup(root, 3);
  assert.equal(root.dir, 'row');
  assert.deepEqual(root.children.map((c) => c.type), ['group', 'group']);
  root = removeGroup(root, 1);
  assert.deepEqual(root, { type: 'group', id: 2 });
  assert.equal(removeGroup(root, 2), null);
  assert.deepEqual(groupIds(removeGroup(splitGroup(g(1), 1, 'right', 2), 9)), [1, 2]);
});

test('editor-layout: remover grupo redistribui o tamanho entre os irmãos', async () => {
  const { splitGroup, removeGroup } = await load();
  let root = splitGroup(g(1), 1, 'right', 2);
  root = splitGroup(root, 2, 'right', 3);
  root = removeGroup(root, 3);
  assert.ok(Math.abs(root.sizes.reduce((a, b) => a + b, 0) - 1) < 1e-9);
});

test('editor-layout: layouts prontos têm a quantidade certa de grupos', async () => {
  const { PRESETS, presetLayout, groupIds } = await load();
  const expected = { single: 1, twoColumns: 2, threeColumns: 3, twoRows: 2, threeRows: 3, grid: 4, twoRowsRight: 3, twoColumnsBottom: 3 };
  for (const [name, n] of Object.entries(expected)) {
    assert.ok(PRESETS.some((p) => p.id === name), `preset ${name} existe`);
    assert.equal(groupIds(presetLayout(name)).length, n, name);
  }
  assert.equal(presetLayout('nada'), null);
  for (const p of PRESETS) assert.match(p.label, /\S/);
});

test('editor-layout: aplicar layout reaproveita grupos e junta os excedentes no último', async () => {
  const { applyPreset, splitGroup, groupIds } = await load();
  let next = 10;
  const alloc = () => next++;
  let root = splitGroup(splitGroup(g(1), 1, 'right', 2), 2, 'right', 3);
  const single = applyPreset(root, 'single', alloc);
  assert.deepEqual(groupIds(single.root), [1]);
  assert.deepEqual(single.merged, [[2, 1], [3, 1]]);

  const grid = applyPreset(g(1), 'grid', alloc);
  assert.deepEqual(groupIds(grid.root), [1, 10, 11, 12]);
  assert.deepEqual(grid.merged, []);
  assert.deepEqual(grid.created, [10, 11, 12]);
});

test('editor-layout: inverter troca linhas por colunas em todos os níveis', async () => {
  const { flipLayout, presetLayout } = await load();
  const flipped = flipLayout(presetLayout('grid'));
  assert.equal(flipped.dir, 'row');
  assert.ok(flipped.children.every((c) => c.dir === 'column'));
  assert.deepEqual(flipLayout(g(1)), g(1));
});

test('editor-layout: redimensionar respeita o mínimo e mantém a soma', async () => {
  const { resizeSizes } = await load();
  assert.deepEqual(resizeSizes([0.5, 0.5], 0, 0.1, 0.1), [0.6, 0.4]);
  const clamped = resizeSizes([0.5, 0.5], 0, 0.9, 0.1);
  assert.ok(Math.abs(clamped[1] - 0.1) < 1e-9);
  assert.ok(Math.abs(clamped[0] - 0.9) < 1e-9);
  const three = resizeSizes([0.3, 0.3, 0.4], 1, -0.25, 0.1);
  assert.ok(Math.abs(three[1] - 0.1) < 1e-9);
  assert.ok(Math.abs(three[2] - 0.6) < 1e-9);
  assert.equal(three[0], 0.3);
});

test('editor-layout: zona de soltar pela posição do mouse', async () => {
  const { dropZone } = await load();
  const r = { left: 0, top: 0, width: 400, height: 300 };
  assert.equal(dropZone(r, 200, 150), 'center');
  assert.equal(dropZone(r, 10, 150), 'left');
  assert.equal(dropZone(r, 390, 150), 'right');
  assert.equal(dropZone(r, 200, 10), 'up');
  assert.equal(dropZone(r, 200, 290), 'down');
  assert.equal(dropZone({ ...r, width: 0 }, 0, 0), 'center');
});

test('editor-layout: serializar/normalizar valida a árvore salva', async () => {
  const { normalizeLayout, splitGroup } = await load();
  const root = splitGroup(g(1), 1, 'right', 2);
  const data = {
    root, focused: 2,
    groups: [{ id: 1, tabs: ['/a.js', 'untitled:x', 5], active: '/a.js' }, { id: 2, tabs: ['/b.js'], active: '/zzz' }],
  };
  const n = normalizeLayout(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(n.groups, [{ id: 1, tabs: ['/a.js'], active: '/a.js' }, { id: 2, tabs: ['/b.js'], active: '/b.js' }]);
  assert.equal(n.focused, 2);
  assert.equal(normalizeLayout(null), null);
  assert.equal(normalizeLayout({ root: { type: 'x' } }), null);
  assert.equal(normalizeLayout({ root: { type: 'branch', dir: 'row', children: [g(1), g(1)], sizes: [0.5, 0.5] }, groups: [] }), null);
  const fixed = normalizeLayout({ root: { type: 'branch', dir: 'row', children: [g(1), g(2)], sizes: ['a', -1] }, groups: [] });
  assert.deepEqual(fixed.root.sizes, [0.5, 0.5]);
  assert.equal(fixed.focused, 1);
});

test('editor-layout: atalhos de grupos (Ctrl+\\, Ctrl+1..9, Shift+Alt+0)', async () => {
  const { matchGroupShortcut } = await load();
  assert.equal(matchGroupShortcut({ ctrlKey: true, key: '\\', code: 'Backslash' }), 'split.right');
  assert.equal(matchGroupShortcut({ ctrlKey: true, key: ']', code: 'Backslash' }), 'split.right');
  assert.equal(matchGroupShortcut({ ctrlKey: true, key: '1', code: 'Digit1' }), 'focus.1');
  assert.equal(matchGroupShortcut({ metaKey: true, key: '3', code: 'Digit3' }), 'focus.3');
  assert.equal(matchGroupShortcut({ ctrlKey: true, key: '0', code: 'Digit0' }), null);
  assert.equal(matchGroupShortcut({ ctrlKey: true, shiftKey: true, key: '!', code: 'Digit1' }), null);
  assert.equal(matchGroupShortcut({ shiftKey: true, altKey: true, key: ')', code: 'Digit0' }), 'layout.flip');
  assert.equal(matchGroupShortcut({ key: '1', code: 'Digit1' }), null);
});

test('menu Ver: Abrir Visualização… e Layout do Editor deixaram de ser "Em breve"', async () => {
  const { MENUS, findItem } = await import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/menu-model.js')).href);
  const openView = findItem(MENUS, 'view.openView');
  assert.equal(openView.comingSoon, undefined);
  assert.equal(openView.run, 'view.openView');
  const layout = findItem(MENUS, 'view.editorLayout');
  assert.ok(Array.isArray(layout.submenu));
  const runs = layout.submenu.filter((i) => i.type !== 'separator').map((i) => i.run);
  for (const r of ['editor.splitUp', 'editor.splitDown', 'editor.splitLeft', 'editor.splitRight', 'editor.layout.single',
    'editor.layout.twoColumns', 'editor.layout.threeColumns', 'editor.layout.twoRows', 'editor.layout.grid',
    'editor.layout.twoRowsRight', 'editor.joinAllGroups', 'editor.flipLayout']) {
    assert.ok(runs.includes(r), r);
  }
  const { PRESETS } = await load();
  for (const p of PRESETS) assert.ok(runs.includes(`editor.layout.${p.id}`), p.id);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/command-center-utils.js')).href);

test('parseQuery: sem prefixo é arquivos', async () => {
  const { parseQuery } = await load();
  assert.deepEqual(parseQuery(''), { mode: 'files', term: '' });
  assert.deepEqual(parseQuery('app.js'), { mode: 'files', term: 'app.js' });
  assert.deepEqual(parseQuery('  editor '), { mode: 'files', term: 'editor' });
  assert.deepEqual(parseQuery(null), { mode: 'files', term: '' });
});

test('parseQuery: prefixos > : @ % ?', async () => {
  const { parseQuery } = await load();
  assert.deepEqual(parseQuery('>'), { mode: 'commands', term: '' });
  assert.deepEqual(parseQuery('> Git: Push '), { mode: 'commands', term: 'Git: Push' });
  assert.deepEqual(parseQuery(':12'), { mode: 'line', term: '12' });
  assert.deepEqual(parseQuery(':12:5'), { mode: 'line', term: '12:5' });
  assert.deepEqual(parseQuery('@'), { mode: 'symbols', term: '' });
  assert.deepEqual(parseQuery('@ soma'), { mode: 'symbols', term: 'soma' });
  assert.deepEqual(parseQuery('%TODO'), { mode: 'text', term: 'TODO' });
  assert.deepEqual(parseQuery('?'), { mode: 'help', term: '' });
});

test('parseQuery: busca de texto preserva espaços internos e no fim', async () => {
  const { parseQuery } = await load();
  // No modo texto só o espaço logo após o prefixo sai: "% a b " busca "a b "
  assert.deepEqual(parseQuery('% a b '), { mode: 'text', term: 'a b ' });
});

test('parseLineColumn: linha, linha:coluna e linha,coluna', async () => {
  const { parseLineColumn } = await load();
  assert.deepEqual(parseLineColumn('12'), { line: 12, column: null });
  assert.deepEqual(parseLineColumn('12:5'), { line: 12, column: 5 });
  assert.deepEqual(parseLineColumn('12,5'), { line: 12, column: 5 });
  assert.deepEqual(parseLineColumn(' 7 : 3 '), { line: 7, column: 3 });
  assert.deepEqual(parseLineColumn('12:'), { line: 12, column: null });
});

test('parseLineColumn: inválidos devolvem null', async () => {
  const { parseLineColumn } = await load();
  for (const bad of ['', '  ', 'abc', '0', '-3', '12:x', '1.5', ':5', '12:0']) {
    assert.equal(parseLineColumn(bad), null, `"${bad}" deveria ser inválido`);
  }
});

test('clampPosition: limita linha e coluna ao documento', async () => {
  const { clampPosition } = await load();
  const maxColumn = (n) => [0, 11, 21, 6][n];
  assert.deepEqual(clampPosition({ line: 2, column: 5 }, 3, maxColumn), { lineNumber: 2, column: 5 });
  assert.deepEqual(clampPosition({ line: 99, column: null }, 3, maxColumn), { lineNumber: 3, column: 1 });
  assert.deepEqual(clampPosition({ line: 1, column: 50 }, 3, maxColumn), { lineNumber: 1, column: 11 });
});

test('markdownSymbols: títulos com nível e linha, ignorando blocos de código', async () => {
  const { markdownSymbols } = await load();
  const md = [
    '# Título',
    'texto',
    '## Seção A ##',
    '```sh',
    '# comentário no bloco',
    '```',
    '### Sub',
    '#semespaço',
  ].join('\n');
  assert.deepEqual(markdownSymbols(md), [
    { name: 'Título', kind: 'h1', line: 1 },
    { name: 'Seção A', kind: 'h2', line: 3 },
    { name: 'Sub', kind: 'h3', line: 7 },
  ]);
});

test('flattenNavigationTree: achata a árvore do TS, pula a raiz e guarda o contêiner', async () => {
  const { flattenNavigationTree } = await load();
  const tree = {
    text: '"arquivo"', kind: 'module', spans: [{ start: 0, length: 100 }],
    childItems: [
      { text: 'soma', kind: 'function', spans: [{ start: 0, length: 20 }], nameSpan: { start: 9, length: 4 } },
      {
        text: 'Calculadora', kind: 'class', spans: [{ start: 30, length: 50 }], nameSpan: { start: 36, length: 11 },
        childItems: [{ text: 'dobro', kind: 'method', spans: [{ start: 50, length: 10 }] }],
      },
      { text: '<function>', kind: 'function', spans: [{ start: 90, length: 5 }] },
    ],
  };
  assert.deepEqual(flattenNavigationTree(tree), [
    { name: 'soma', kind: 'function', offset: 9, container: '' },
    { name: 'Calculadora', kind: 'class', offset: 36, container: '' },
    { name: 'dobro', kind: 'method', offset: 50, container: 'Calculadora' },
  ]);
  assert.deepEqual(flattenNavigationTree(null), []);
});

test('symbolKindLabel: rótulos em pt-BR com fallback', async () => {
  const { symbolKindLabel } = await load();
  assert.equal(symbolKindLabel('function'), 'função');
  assert.equal(symbolKindLabel('class'), 'classe');
  assert.equal(symbolKindLabel('h2'), 'título 2');
  assert.equal(symbolKindLabel('desconhecido'), 'desconhecido');
});

test('commandCenterWidth: 40% da janela entre 240 e 640 px', async () => {
  const { commandCenterWidth } = await load();
  assert.equal(commandCenterWidth({ windowWidth: 1440, leftEdge: 300, rightEdge: 1290 }), 576);
  assert.equal(commandCenterWidth({ windowWidth: 2400, leftEdge: 300, rightEdge: 2250 }), 640);
  assert.equal(commandCenterWidth({ windowWidth: 1024, leftEdge: 290, rightEdge: 870 }), 410);
});

test('commandCenterWidth: encolhe para não cobrir os menus nem os botões', async () => {
  const { commandCenterWidth } = await load();
  // centro 512; menus terminam em 380 → meia largura máx. 512-380-12 = 120
  assert.equal(commandCenterWidth({ windowWidth: 1024, leftEdge: 380, rightEdge: 870 }), 240);
  // centro 450; menus em 372 → 2*(450-372-12) = 132 (abaixo de 240: encolhe)
  assert.equal(commandCenterWidth({ windowWidth: 900, leftEdge: 372, rightEdge: 750 }), 132);
  // botões à direita também limitam
  assert.equal(commandCenterWidth({ windowWidth: 1440, leftEdge: 100, rightEdge: 900 }), 336);
  // nunca abaixo do piso
  assert.equal(commandCenterWidth({ windowWidth: 900, leftEdge: 440, rightEdge: 750 }), 80);
});

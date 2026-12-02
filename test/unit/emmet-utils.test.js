const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/emmet-utils.js')).href);
const lib = () => import(pathToFileURL(path.join(__dirname, '../../node_modules/emmet/dist/emmet.es.js')).href);

const HTML = { type: 'markup', syntax: 'html' };
const JSX = { type: 'markup', syntax: 'jsx' };
const CSS = { type: 'stylesheet', syntax: 'css' };

test('emmetContext: HTML, Vue/Svelte (html), JSX/TSX, CSS/SCSS/Less; JS comum fica de fora', async () => {
  const { emmetContext } = await load();
  assert.deepEqual(emmetContext({ languageId: 'html', path: '/a/App.vue' }), HTML);
  assert.deepEqual(emmetContext({ languageId: 'javascript', path: '/a/App.jsx' }), JSX);
  assert.deepEqual(emmetContext({ languageId: 'typescript', path: 'C:\\a\\App.TSX' }), JSX);
  assert.equal(emmetContext({ languageId: 'javascript', path: '/a/app.js' }), null);
  assert.deepEqual(emmetContext({ languageId: 'scss' }), { type: 'stylesheet', syntax: 'scss' });
  assert.deepEqual(emmetContext({ languageId: 'less' }), { type: 'stylesheet', syntax: 'less' });
  assert.equal(emmetContext({ languageId: 'python' }), null);
});

test('expandToSnippet: tabstops do Monaco, className no JSX, texto literal escapado', async () => {
  const { expandToSnippet } = await load();
  const e = await lib();
  assert.equal(expandToSnippet(e, 'ul>li*3', HTML), '<ul>\n\t<li>${1}</li>\n\t<li>${2}</li>\n\t<li>${3}</li>\n</ul>');
  assert.equal(expandToSnippet(e, 'div.card>h2+p', HTML), '<div class="card">\n\t<h2>${1}</h2>\n\t<p>${2}</p>\n</div>');
  assert.equal(expandToSnippet(e, 'div.card', JSX), '<div className="card">${1}</div>');
  assert.equal(expandToSnippet(e, 'm10', CSS), 'margin: 10px;');
  assert.match(expandToSnippet(e, '!', HTML), /^<!DOCTYPE html>/);
  assert.equal(expandToSnippet(e, 'p', HTML, { text: 'custa $5 {x}' }), '<p>custa \\$5 {x\\}</p>');
  assert.equal(expandToSnippet(e, 'ul>li*', HTML, { text: ['um', 'dois'] }), '<ul>\n\t<li>um</li>\n\t<li>dois</li>\n</ul>');
  assert.equal(expandToSnippet(e, '', HTML), null);
});

test('findAbbreviation: pega só o trecho antes do cursor', async () => {
  const { findAbbreviation } = await load();
  const e = await lib();
  assert.deepEqual(findAbbreviation(e, '  ul>li*3', 10, HTML), { abbreviation: 'ul>li*3', start: 2, end: 9 });
  assert.deepEqual(findAbbreviation(e, '<div>p.x', 9, HTML), { abbreviation: 'p.x', start: 5, end: 8 });
  assert.equal(findAbbreviation(e, '   ', 4, HTML), null);
});

test('canExpandOnTab: não atrapalha o Tab normal', async () => {
  const { findAbbreviation, canExpandOnTab } = await load();
  const e = await lib();
  const tab = (line, ctx, col = line.length + 1) => canExpandOnTab(e, line, findAbbreviation(e, line, col, ctx), ctx);
  assert.ok(tab('  ul>li*3', HTML));
  assert.ok(tab('div', HTML));
  assert.ok(tab('  .card', HTML));
  assert.ok(tab('!', HTML));
  assert.ok(tab('btn', HTML)); // snippet do Emmet
  assert.equal(tab('foo', HTML), null); // palavra solta desconhecida
  assert.equal(tab('<div class="ca', HTML), null); // dentro da tag
  assert.equal(tab('divisor', HTML, 4), null); // cursor no meio da palavra
  assert.equal(tab('123', HTML), null);
  // JSX
  assert.ok(tab('    return div.card', JSX));
  assert.ok(tab('  ul>li*2', JSX));
  assert.equal(tab('const x = this.state', JSX), null);
  assert.equal(tab('foo(bar', JSX), null);
  // CSS
  assert.equal(tab('  m10', CSS), 'margin: 10px;');
  assert.equal(tab('a { df', CSS), 'display: flex;');
  assert.equal(tab('  foo', CSS), null);
  assert.equal(tab('  color: re', CSS), null);
});

test('snippetPreview e dedent', async () => {
  const { snippetPreview, dedent } = await load();
  assert.equal(snippetPreview('<a href="${1}">${2:texto}</a> \\$5 $3'), '<a href="">texto</a> $5 ');
  assert.equal(snippetPreview('width=${2:device-width}'), 'width=device-width');
  assert.deepEqual(dedent('    a\n      b\n\n    c'), { lines: ['a', '  b', '', 'c'], indent: 4 });
});

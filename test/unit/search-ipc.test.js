const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPathGuard } = require('../../src/main/lib/path-guard');
const searchIpc = require('../../src/main/ipc/search');

let root;
let outside;
let h;
let recorded;
const sender = { id: 7 };
const call = (name, ...args) => h[`search:${name}`]({ sender }, ...args);
const p = (...parts) => path.join(root, ...parts);
const write = (rel, content) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), content); };

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-search-')));
  outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-search-out-')));
  const guard = createPathGuard();
  guard.allow(root);
  h = {};
  recorded = [];
  searchIpc.register({ handle: (ch, fn) => { h[ch] = fn; } }, {
    guard,
    getFilesExclude: () => ['.DS_Store'],
    history: { recordBefore: (abs, origin, { content } = {}) => { recorded.push({ abs, origin, content: content && Buffer.from(content).toString('utf8') }); return {}; } },
  });
});
afterEach(() => {
  for (const d of [root, outside]) fs.rmSync(d, { recursive: true, force: true });
});

test('find: acha ocorrências, ignora node_modules/binários, ordena e traz a prévia da troca', async () => {
  write('b.js', 'const nome = 1;\nnome++;\n');
  write('a.txt', 'meu nome\n');
  write('node_modules/x/i.js', 'nome');
  fs.writeFileSync(p('bin.dat'), Buffer.from([0x6e, 0x6f, 0x6d, 0x65, 0]));
  const r = await call('find', root, { query: 'nome', replace: 'apelido' });
  assert.deepEqual(r.files.map((f) => f.rel), ['a.txt', 'b.js']);
  assert.equal(r.total, 3);
  const m = r.files[1].matches[0];
  assert.deepEqual([m.line, m.col, m.len, m.before, m.match, m.after, m.replacement], [1, 6, 4, 'const ', 'nome', ' = 1;', 'apelido']);
});

test('find: incluir/excluir, palavra inteira, maiúsculas e regex', async () => {
  write('src/a.js', 'Foo foo foobar');
  write('src/b.css', 'foo');
  write('lib/c.js', 'foo');
  let r = await call('find', root, { query: 'foo', include: 'src', exclude: '*.css', wholeWord: true, matchCase: true });
  assert.deepEqual(r.files.map((f) => [f.rel, f.matches.length]), [['src/a.js', 1]]);
  r = await call('find', root, { query: 'f(o+)', isRegex: true, replace: '[$1]', include: '*.js' });
  assert.equal(r.total, 4);
  assert.equal(r.files[0].matches[0].replacement, '[oo]');
  await assert.rejects(call('find', root, { query: '(', isRegex: true }), /Expressão regular inválida/);
});

test('find: overlays (arquivo aberto sujo) valem no lugar do disco', async () => {
  write('a.js', 'nada aqui');
  const r = await call('find', root, { query: 'alvo', overlays: { [p('a.js')]: 'linha\no alvo' } });
  assert.equal(r.files.length, 1);
  assert.equal(r.files[0].matches[0].line, 2);
});

test('find: raiz fora do guard é negada', async () => {
  await assert.rejects(call('find', outside, { query: 'x' }), /negado/i);
});

test('replace: grava preservando CRLF e BOM, registra o histórico e permite desfazer', async () => {
  const bom = Buffer.from([0xef, 0xbb, 0xbf]);
  fs.writeFileSync(p('a.txt'), Buffer.concat([bom, Buffer.from('um foo\r\ndois foo\r\n')]));
  write('b.txt', 'foo');
  const r = await call('replace', root, { query: 'foo', replace: 'bar', targets: [{ path: p('a.txt') }, { path: p('b.txt') }] });
  assert.equal(r.files, 2);
  assert.equal(r.count, 3);
  assert.deepEqual(r.written, [p('a.txt'), p('b.txt')]);
  assert.deepEqual(fs.readFileSync(p('a.txt')), Buffer.concat([bom, Buffer.from('um bar\r\ndois bar\r\n')]));
  assert.equal(fs.readFileSync(p('b.txt'), 'utf8'), 'bar');
  assert.deepEqual(recorded.map((x) => [path.basename(x.abs), x.origin]), [['a.txt', 'substituir'], ['b.txt', 'substituir']]);
  assert.equal(recorded[1].content, 'foo');

  // b.txt muda depois: desfazer restaura só a.txt.
  fs.writeFileSync(p('b.txt'), 'mexido');
  const u = await call('undoReplace', r.opId);
  assert.deepEqual(u.restored, [p('a.txt')]);
  assert.equal(u.skipped[0].path, p('b.txt'));
  assert.deepEqual(fs.readFileSync(p('a.txt')), Buffer.concat([bom, Buffer.from('um foo\r\ndois foo\r\n')]));
  await assert.rejects(call('undoReplace', r.opId), /Nada para desfazer/);
});

test('replace: uma ocorrência (only), UTF-16 e arquivos pulados', async () => {
  write('a.txt', 'foo foo\nfoo');
  fs.writeFileSync(p('u16.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('olá foo', 'utf16le')]));
  fs.writeFileSync(p('latin.txt'), Buffer.from([0x66, 0x6f, 0x6f, 0xe1]));
  write('nada.txt', 'xyz');
  const r = await call('replace', root, {
    query: 'foo', replace: 'X',
    targets: [
      { path: p('a.txt'), only: [{ line: 1, col: 4, text: 'foo' }] },
      { path: p('u16.txt') }, { path: p('latin.txt') }, { path: p('nada.txt') },
    ],
  });
  assert.equal(fs.readFileSync(p('a.txt'), 'utf8'), 'foo X\nfoo');
  assert.deepEqual(fs.readFileSync(p('u16.txt')), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('olá X', 'utf16le')]));
  assert.deepEqual(r.skipped.map((s) => [path.basename(s.path), s.reason]), [
    ['latin.txt', 'codificação não suportada (só UTF-8/UTF-16)'], ['nada.txt', 'nenhuma ocorrência'],
  ]);
  assert.equal(r.count, 2);
});

test('replace: caminho fora do guard é negado e nada é escrito', async () => {
  fs.writeFileSync(path.join(outside, 'x.txt'), 'foo');
  await assert.rejects(call('replace', root, { query: 'foo', replace: 'bar', targets: [{ path: path.join(outside, 'x.txt') }] }), /negado/i);
  assert.equal(fs.readFileSync(path.join(outside, 'x.txt'), 'utf8'), 'foo');
});

test('preview e replaceText', async () => {
  write('a.txt', 'foo 1\nfoo 2');
  const pv = await call('preview', p('a.txt'), { query: 'foo (\\d)', isRegex: true, replace: 'bar-$1' });
  assert.deepEqual(pv, { original: 'foo 1\nfoo 2', modified: 'bar-1\nbar-2', count: 2 });
  const rt = await call('replaceText', 'a foo\nfoo', { query: 'foo', replace: 'X' });
  assert.equal(rt.text, 'a X\nX');
  assert.deepEqual(rt.edits, [{ line: 1, col: 2, len: 3, text: 'X' }, { line: 2, col: 0, len: 3, text: 'X' }]);
});

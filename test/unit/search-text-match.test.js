const { test } = require('node:test');
const assert = require('node:assert/strict');
const tm = require('../../src/main/modules/search/text-match');

const m = (query, o = {}) => tm.buildMatcher({ query, ...o });

test('buildMatcher: literal escapa caracteres de regex e ignora maiúsculas por padrão', () => {
  const re = m('a.b(');
  assert.equal(tm.findMatches('xa.b(y A.B( axb(', re).length, 2);
  assert.equal(tm.findMatches('A.B(', m('a.b(', { matchCase: true })).length, 0);
});

test('buildMatcher: palavra inteira respeita acentos', () => {
  const re = m('ação', { wholeWord: true });
  assert.deepEqual(tm.findMatches('ação reação ação_x (ação)', re).map((x) => x.col), [0, 20]);
  assert.deepEqual(tm.findMatches('foo foobar barfoo foo', m('foo', { wholeWord: true })).map((x) => x.col), [0, 18]);
});

test('buildMatcher: regex inválida vira erro em pt-BR; regex sem flag u ainda funciona', () => {
  assert.throws(() => m('(abc', { isRegex: true }), /Expressão regular inválida/);
  assert.throws(() => m(''), /Digite o texto/);
  // `\-` é inválido com a flag u, mas válido sem ela.
  assert.equal(tm.findMatches('a-b', m('a\\-b', { isRegex: true })).length, 1);
});

test('findMatches: linha 1-based, coluna 0-based, ignora casamento vazio, respeita max', () => {
  const text = 'foo\r\nbar foo\nfoo';
  const re = m('foo');
  const all = tm.findMatches(text, re);
  assert.deepEqual(all.map(({ line, col, len }) => [line, col, len]), [[1, 0, 3], [2, 4, 3], [3, 0, 3]]);
  assert.equal(all[1].lineText, 'bar foo');
  assert.equal(tm.findMatches(text, re, { max: 2 }).length, 2);
  assert.equal(tm.findMatches('abc', m('^', { isRegex: true })).length, 0);
  assert.equal(tm.findMatches('x', m('x*', { isRegex: true })).length, 1);
});

test('replaceInText: preserva EOL misto e conta ocorrências', () => {
  const r = tm.replaceInText('foo\r\nfoo foo\nbar\rfoo', m('foo'), 'qux');
  assert.equal(r.text, 'qux\r\nqux qux\nbar\rqux');
  assert.equal(r.count, 4);
});

test('replaceInText: literal não interpreta $1; regex usa grupos, nomes, $& e \\n', () => {
  assert.equal(tm.replaceInText('ab', m('a'), '$1$&').text, '$1$&b');
  const re = m('(\\w+)@(?<dom>\\w+)', { isRegex: true });
  assert.equal(tm.replaceInText('x ana@ex y', re, '$2:$1 [$<dom>] <$&>', { isRegex: true }).text, 'x ex:ana [ex] <ana@ex> y');
  assert.equal(tm.replaceInText('a,b', m(','), '\\n', { isRegex: false }).text, 'a\\nb');
  assert.equal(tm.replaceInText('a,b', m(',', { isRegex: true }), '\\n', { isRegex: true }).text, 'a\nb');
});

test('replaceInText: lookbehind continua valendo na substituição', () => {
  const re = m('(?<=\\$)\\d+', { isRegex: true });
  assert.equal(tm.replaceInText('$10 e 20', re, '[$&]', { isRegex: true }).text, '$[10] e 20');
});

test('replaceInText: only limita às ocorrências escolhidas e marca as que mudaram', () => {
  const text = 'foo foo\nfoo';
  const re = m('foo');
  const r = tm.replaceInText(text, re, 'X', { only: [{ line: 1, col: 4, text: 'foo' }, { line: 2, col: 0, text: 'bar' }, { line: 9, col: 0 }] });
  assert.equal(r.text, 'foo X\nfoo');
  assert.equal(r.count, 1);
  assert.equal(r.stale, 2);
});

test('replacementFor e previewOf', () => {
  const re = m('(o+)', { isRegex: true });
  assert.equal(tm.replacementFor('fooo bar', re, 1, '<$1>', true), '<ooo>');
  assert.equal(tm.replacementFor('fooo bar', re, 0, '<$1>', true), null);
  const p = tm.previewOf(`    ${'x'.repeat(50)}alvo${'y'.repeat(100)}`, 54, 4);
  assert.equal(p.match, 'alvo');
  assert.ok(p.before.startsWith('…') && p.before.length === 31);
  assert.ok(p.after.endsWith('…') && p.after.length === 81);
  assert.equal(tm.previewOf('  a b', 2, 1).before, '');
});

test('decodeBuffer/encodeText: ida e volta preserva BOM e codificação', () => {
  const cases = [
    [Buffer.from('olá\r\n', 'utf8'), 'utf8'],
    [Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('olá', 'utf8')]), 'utf8bom'],
    [Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('olá', 'utf16le')]), 'utf16le'],
  ];
  for (const [buf, enc] of cases) {
    const d = tm.decodeBuffer(buf);
    assert.equal(d.encoding, enc);
    assert.ok(d.text.startsWith('ol'));
    assert.deepEqual(tm.encodeText(d.text, d.encoding), buf);
  }
  const be = tm.encodeText('olá', 'utf16be');
  assert.deepEqual([...be.subarray(0, 2)], [0xfe, 0xff]);
  assert.equal(tm.decodeBuffer(be).text, 'olá');
  assert.equal(tm.decodeBuffer(Buffer.from([0x61, 0, 0x62])).binary, true);
  assert.equal(tm.decodeBuffer(Buffer.from([0x6f, 0x6c, 0xe1])).unsupported, true); // latin-1
});

test('compileScope: incluir/excluir com vírgulas, pastas e chaves', () => {
  const s = tm.compileScope('*.js, src/**/*.{ts,tsx}', 'vendor, *.min.js');
  assert.equal(s('a.js'), true);
  assert.equal(s('lib/b.js'), true);
  assert.equal(s('src/x/y.tsx'), true);
  assert.equal(s('src/x/y.css'), false);
  assert.equal(s('vendor/c.js'), false);
  assert.equal(s('lib/vendor/c.js'), false);
  assert.equal(s('lib/d.min.js'), false);
  const all = tm.compileScope('', '');
  assert.equal(all('qualquer/coisa.txt'), true);
  assert.equal(tm.compileScope('src', '')('src/a/b.txt'), true);
  assert.equal(tm.compileScope('src', '')('lib/a.txt'), false);
});

test('buildCandidatesScript (remoto): literal com -F, regex tenta PCRE2, globs e aspas seguras', () => {
  const rs = require('../../src/main/remote/search');
  const lit = rs.buildCandidatesScript('/srv/app', "it's; rm -rf /", 50, { ignoreCase: true, globs: ['*.js', '!vendor'] });
  assert.match(lit, /rg -l -F -i/);
  assert.match(lit, /grep -rlIF -i/);
  assert.ok(lit.includes(`-e 'it'\\''s; rm -rf /'`));
  assert.ok(lit.includes("-g '*.js'") && lit.includes("-g '!vendor'"));
  assert.match(lit, /head -n 50$/);
  const rx = rs.buildCandidatesScript('/srv/app', 'a(?=b)', 10, { regex: true });
  assert.match(rx, /rg -l -P .* \|\| rg -l /);
  assert.match(rx, /grep -rlIP .* \|\| grep -rlIE /);
  assert.equal(tm.splitPatterns('*.{ts,tsx}, docs').length, 2);
});

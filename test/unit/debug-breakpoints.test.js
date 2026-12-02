const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');

const bp = require('../../src/main/debug/breakpoints');
const sm = require('../../src/main/debug/sourcemap');
const ro = require('../../src/main/debug/remote-object');
const { createDebugStore, cleanBreakpoint } = require('../../src/main/debug/store');
const { createLineSplitter, isInspectorNoise } = require('../../src/main/debug/process-runner');
const { findExecutable } = require('../../src/main/debug/detect');

test('breakpoints: regex de URL casa file:// e caminho cru, escapando o caminho', () => {
  const re = new RegExp(bp.urlRegexFor('/w/my dir/a.b.js', { platform: 'linux' }));
  assert.ok(re.test('file:///w/my%20dir/a.b.js'));
  assert.ok(re.test('/w/my dir/a.b.js'));
  assert.ok(!re.test('file:///w/my%20dir/aXb.js'));
  assert.ok(!re.test('file:///w/my%20dir/a.b.json'));
  const win = new RegExp(bp.urlRegexFor('C:\\Proj\\App.js', { platform: 'win32', toUrl: () => 'file:///C:/Proj/App.js' }));
  assert.ok(win.test('file:///c:/proj/app.js'));
  assert.ok(win.test('C:\\Proj\\App.js'));
});

test('breakpoints: contagem de acertos', () => {
  assert.deepEqual(bp.parseHitCondition('3'), { op: '>=', n: 3 });
  assert.deepEqual(bp.parseHitCondition(' == 2 '), { op: '==', n: 2 });
  assert.deepEqual(bp.parseHitCondition('= 2'), { op: '==', n: 2 });
  assert.deepEqual(bp.parseHitCondition('% 4'), { op: '%', n: 4 });
  assert.equal(bp.parseHitCondition('% 0'), null);
  assert.equal(bp.parseHitCondition('abc'), null);
});

test('breakpoints: condição final (condição, contagem e logpoint) é avaliável', () => {
  // Avalia as expressões geradas como o V8 faria.
  const run = (expr, scope) => Function(...Object.keys(scope), `return (${expr});`)(...Object.values(scope));
  globalThis.__agzosHits = undefined;
  const c = bp.conditionFor({ id: 'b1', condition: 'i > 1', hitCondition: '2' });
  const hits = [0, 1, 2, 3, 4].map((i) => run(c, { i }));
  assert.deepEqual(hits, [false, false, false, true, true]);

  const logs = [];
  const orig = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    const l = bp.conditionFor({ id: 'b2', logMessage: 'x = {x}, o = {o}, {{literal}}, erro = {nada.y}' });
    assert.equal(run(l, { x: 5, o: { a: 1 } }), false);
  } finally {
    console.log = orig;
  }
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^x = 5, o = \{"a":1\}, \{literal\}, erro = <erro: /);
  assert.equal(bp.conditionFor({ id: 'b3' }), '');
});

test('sourcemap: VLQ e mapeamento nos dois sentidos (TypeScript real)', () => {
  assert.deepEqual(sm.decodeVlq('AAgBC'), [0, 0, 16, 1]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-sm-'));
  const src = path.join(dir, 'app.ts');
  const code = 'interface P { x: number }\n\nfunction dobro(p: P): number {\n  const r: number = p.x * 2;\n  return r;\n}\nconsole.log(dobro({ x: 2 }));\n';
  const out = ts.transpileModule(code, { compilerOptions: { sourceMap: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }, fileName: 'app.ts' });
  const map = sm.parseSourceMap(out.sourceMapText, { mapUrl: `file://${dir}/app.js.map`, scriptUrl: `file://${dir}/app.js` });
  assert.deepEqual(map.sources, [src]);
  const jsLines = out.outputText.split('\n');
  const genLine = jsLines.findIndex((l) => l.includes('const r'));
  assert.ok(genLine >= 0);
  // Linha 4 do .ts (0-based 3) ↔ linha do "const r" no .js
  assert.deepEqual(map.generatedFor(src, 3).map((g) => g.line), [genLine]);
  assert.equal(map.originalFor(genLine, 4).line, 3);
  // Linha em branco no .ts → próxima linha com código
  assert.ok(map.generatedFor(src, 1).length === 1);
  assert.deepEqual(map.generatedFor('/outro.ts', 3), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sourcemap: carrega data: (base64) e arquivo relativo ao script', async () => {
  const raw = JSON.stringify({ version: 3, sources: ['a.ts'], names: [], mappings: 'AAAA' });
  const b64 = `data:application/json;base64,${Buffer.from(raw).toString('base64')}`;
  const m1 = await sm.loadSourceMap('file:///p/a.js', b64);
  assert.deepEqual(m1.sources, ['/p/a.ts']);
  const read = async (p) => { assert.equal(p, '/p/out/a.js.map'); return JSON.stringify({ version: 3, sources: ['../src/a.ts'], mappings: 'AAAA' }); };
  const m2 = await sm.loadSourceMap('file:///p/out/a.js', 'a.js.map', { readFile: read });
  assert.deepEqual(m2.sources, ['/p/src/a.ts']);
  assert.equal(await sm.loadSourceMap('file:///p/a.js', 'https://x/a.map'), null);
  assert.equal(sm.resolveSource('webpack://app/a.ts'), 'webpack://app/a.ts');
});

test('remote-object: textos de valores', () => {
  assert.equal(ro.describe({ type: 'string', value: 'oi' }), '"oi"');
  assert.equal(ro.describe({ type: 'number', value: 1, description: '1' }), '1');
  assert.equal(ro.describe({ type: 'number', unserializableValue: 'NaN', description: 'NaN' }), 'NaN');
  assert.equal(ro.describe({ type: 'object', subtype: 'null', value: null }), 'null');
  assert.equal(ro.describe({ type: 'undefined' }), 'undefined');
  assert.equal(ro.describe({ type: 'function', description: 'function soma(a, b) { return a + b; }' }), 'ƒ soma()');
  assert.equal(ro.describe({ type: 'function', description: 'class Pessoa {}' }), 'class Pessoa');
  assert.equal(ro.describe({
    type: 'object', subtype: 'array', description: 'Array(2)',
    preview: { subtype: 'array', description: 'Array(2)', properties: [{ name: '0', type: 'number', value: '1' }, { name: '1', type: 'string', value: 'a' }] },
  }), 'Array(2) [1, "a"]');
  assert.equal(ro.describe({
    type: 'object', description: 'Object', preview: { description: 'Object', overflow: true, properties: [{ name: 'a', type: 'number', value: '1' }] },
  }), '{a: 1, …}');
  const v = ro.toVariable('obj', { type: 'object', objectId: 'x1', description: 'Object' });
  assert.equal(v.expandable, true);
  assert.equal(v.objectId, 'x1');
  assert.equal(ro.toVariable('n', { type: 'number', value: 1, description: '1' }).expandable, false);
  assert.equal(ro.scopeLabel({ type: 'closure', name: 'f' }), 'Closure: f');
  assert.equal(ro.scopeLabel({ type: 'local' }), 'Local');
});

test('store: confiança por raiz + arquivo + sha256 e breakpoints por pasta', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-dbgstore-'));
  const store = createDebugStore({ dir });
  const h = store.sha256('{}');
  assert.equal(store.isTrusted('/w', '/w/.agzos/launch.json', h), false);
  store.trust('/w', '/w/.agzos/launch.json', h);
  assert.equal(store.isTrusted('/w', '/w/.agzos/launch.json', h), true);
  assert.equal(store.isTrusted('/w', '/w/.agzos/launch.json', store.sha256('{ }')), false);
  assert.equal(store.isTrusted('/outra', '/w/.agzos/launch.json', h), false);
  assert.throws(() => store.trust('/w', '/w/x', 'abc'), /inválido/);

  const saved = store.saveBreakpoints('/w', [
    { id: 'a', path: '/w/a.js', line: 3, condition: 'x > 1' },
    { path: '/w/b.js', line: 0 },
    { path: '', line: 2 },
    { id: 'c', path: '/w/c.js', line: 7, enabled: false, logMessage: 'oi' },
  ]);
  assert.equal(saved.length, 2);
  assert.deepEqual(store.loadBreakpoints('/w').map((b) => [b.path, b.line, b.enabled]), [['/w/a.js', 3, true], ['/w/c.js', 7, false]]);
  assert.deepEqual(store.loadBreakpoints('/outra'), []);
  store.saveBreakpoints('/w', []);
  assert.deepEqual(store.loadBreakpoints('/w'), []);
  const boot = store.bootloaderPath();
  assert.match(fs.readFileSync(boot, 'utf8'), /inspector'\)\.open\(0, '127\.0\.0\.1', true\)/);
  assert.equal(cleanBreakpoint({ path: '/a', line: 1.5 }), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('process-runner: linhas e ruído do inspector', async () => {
  const lines = [];
  const s = createLineSplitter((l) => lines.push(l), { flushMs: 10 });
  s.push('a\nb');
  s.push('c\nprompt> ');
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(lines, ['a\n', 'bc\n', 'prompt> ']);
  assert.ok(isInspectorNoise('Debugger listening on ws://127.0.0.1:1/x'));
  assert.ok(isInspectorNoise('Waiting for the debugger to disconnect...'));
  assert.ok(!isInspectorNoise('Erro: Debugger listening'));
});

test('detect: procura executável no PATH (com PATHEXT no Windows)', () => {
  const exists = (p) => ['/opt/x/node', 'C:\\Node\\node.exe'].includes(p);
  assert.equal(findExecutable('node', { env: { PATH: '/nada:/opt/x' }, platform: 'linux', exists, home: '/h' }), '/opt/x/node');
  assert.equal(findExecutable('node', { env: { PATH: 'C:\\Node', PATHEXT: '.EXE;.CMD' }, platform: 'win32', exists, home: 'C:\\h' }), 'C:\\Node\\node.exe');
  assert.equal(findExecutable('python', { env: { PATH: '/opt/x' }, platform: 'linux', exists, home: '/h' }), null);
});

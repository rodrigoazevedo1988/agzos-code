const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { register } = require('../../src/main/ipc/fs');
const { createPathGuard } = require('../../src/main/lib/path-guard');

function setup() {
  const handlers = {};
  const ipcMain = { handle: (name, fn) => { handlers[name] = fn; } };
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-find-')));
  const guard = createPathGuard();
  guard.allow(root);
  register(ipcMain, { guard });
  return { handlers, root };
}

test('fs:findFiles limita maxResults e trata valores inválidos', async () => {
  const { handlers, root } = setup();
  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(root, `f${i}.txt`), '');
  assert.equal((await handlers['fs:findFiles'](null, root, 2)).length, 2);
  assert.equal((await handlers['fs:findFiles'](null, root, 'abc')).length, 5);
  assert.equal((await handlers['fs:findFiles'](null, root, Infinity)).length, 5);
});

test('fs:findFiles recusa caminho fora das raízes liberadas', async () => {
  const { handlers } = setup();
  await assert.rejects(handlers['fs:findFiles'](null, os.homedir() + '/../'), /Acesso negado/);
});

test('fs:findFiles varre o caminho real resolvido pelo guard', async () => {
  const { handlers, root } = setup();
  fs.mkdirSync(path.join(root, 'sub'));
  fs.writeFileSync(path.join(root, 'sub', 'a.js'), '');
  const results = await handlers['fs:findFiles'](null, path.join(root, 'sub', '..'));
  assert.deepEqual(results.map((r) => r.relativePath), ['sub/a.js']);
  assert.equal(results[0].path, path.join(root, 'sub', 'a.js'));
});

test('fs:findFiles guarda o índice; fresh e escritas do app o refazem', async () => {
  const { handlers, root } = setup();
  fs.writeFileSync(path.join(root, 'a.js'), '');
  const names = async (opts) => (await handlers['fs:findFiles'](null, root, 100, opts)).map((r) => r.relativePath).sort();
  assert.deepEqual(await names(), ['a.js']);
  // Criado por fora sem aviso do observador: continua o índice guardado…
  fs.writeFileSync(path.join(root, 'b.js'), '');
  assert.deepEqual(await names(), ['a.js']);
  // …até o renderer pedir uma lista nova.
  assert.deepEqual(await names({ fresh: true }), ['a.js', 'b.js']);
  // Arquivo novo gravado pelo app entra sem precisar de fresh.
  await handlers['fs:writeFile'](null, path.join(root, 'c.js'), 'x');
  assert.deepEqual(await names(), ['a.js', 'b.js', 'c.js']);
  // Ignora node_modules mesmo com o índice.
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.writeFileSync(path.join(root, 'node_modules', 'x.js'), '');
  assert.deepEqual(await names({ fresh: true }), ['a.js', 'b.js', 'c.js']);
});

test('fs:findFiles acha arquivo fundo num projeto com pasta grande (antes: parava em 1.500)', async () => {
  const { handlers, root } = setup();
  fs.mkdirSync(path.join(root, 'aaa-big'));
  for (let i = 0; i < 2000; i++) fs.writeFileSync(path.join(root, 'aaa-big', `f${i}.txt`), '');
  fs.mkdirSync(path.join(root, 'src', 'deep'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'deep', 'alvo.js'), '');
  const results = await handlers['fs:findFiles'](null, root, 100000);
  assert.equal(results.length, 2001);
  assert.ok(results.some((r) => r.relativePath === 'src/deep/alvo.js'));
});

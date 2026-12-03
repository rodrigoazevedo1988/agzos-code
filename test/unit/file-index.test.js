const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFileIndex, scanFiles } = require('../../src/main/lib/file-index');

function tree(spec) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-index-')));
  for (const rel of spec) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, '');
  }
  return root;
}

test('scanFiles: largura primeiro, ignora pastas pesadas e files.exclude', async () => {
  const root = tree(['z.js', 'src/deep/c.js', 'src/b.js', 'node_modules/x/i.js', '.git/HEAD', 'tmp.log']);
  const { files, truncated } = await scanFiles(root, { excluded: (n) => n.endsWith('.log') });
  assert.equal(truncated, false);
  assert.deepEqual(files.map((f) => f.relativePath), ['z.js', 'src/b.js', 'src/deep/c.js']);
  assert.equal(files[1].path, path.join(root, 'src', 'b.js'));
  assert.equal(files[1].name, 'b.js');
});

test('scanFiles: para no limite de arquivos e avisa truncated', async () => {
  const root = tree(Array.from({ length: 30 }, (_, i) => `d${i % 3}/f${i}.txt`));
  const { files, truncated } = await scanFiles(root, { maxFiles: 10 });
  assert.equal(files.length, 10);
  assert.equal(truncated, true);
});

test('scanFiles: pasta enorme (5 mil itens) em tempo razoável', async () => {
  const root = tree(Array.from({ length: 5000 }, (_, i) => `big/item${i}.txt`));
  const t = Date.now();
  const { files } = await scanFiles(root);
  assert.equal(files.length, 5000);
  assert.ok(Date.now() - t < 3000, `varredura levou ${Date.now() - t} ms`);
});

test('createFileIndex: guarda o resultado e só refaz quando invalidado', async () => {
  let scans = 0;
  const scan = async () => { scans++; return { files: [{ name: `s${scans}`, path: `/r/s${scans}`, relativePath: `s${scans}` }], truncated: false }; };
  const idx = createFileIndex({ scan });
  assert.equal((await idx.list('/r'))[0].name, 's1');
  assert.equal((await idx.list('/r'))[0].name, 's1');
  assert.equal(scans, 1);
  idx.invalidate('/outra/pasta');
  await idx.list('/r');
  assert.equal(scans, 1);
  idx.invalidate(path.join('/r', 'sub'));
  assert.equal((await idx.list('/r'))[0].name, 's2');
  // files.exclude mudou: reconstrói
  await idx.list('/r', { excludeKey: 'novo' });
  assert.equal(scans, 3);
});

test('createFileIndex: velho sem mudança conhecida devolve na hora e refaz em segundo plano', async () => {
  let clock = 0;
  let scans = 0;
  const scan = async () => { scans++; return { files: [{ name: `v${scans}` }], truncated: false }; };
  const idx = createFileIndex({ scan, maxAgeMs: 1000, now: () => clock });
  await idx.list('/r');
  clock = 5000;
  assert.equal((await idx.list('/r'))[0].name, 'v1');
  await new Promise((r) => setImmediate(r));
  assert.equal(scans, 2);
  assert.equal((await idx.list('/r'))[0].name, 'v2');
});

test('createFileIndex: consultas simultâneas compartilham a varredura; poucas raízes em memória', async () => {
  let scans = 0;
  const scan = async () => { scans++; await new Promise((r) => setTimeout(r, 10)); return { files: [], truncated: false }; };
  const idx = createFileIndex({ scan, maxRoots: 2 });
  await Promise.all([idx.list('/a'), idx.list('/a'), idx.list('/a')]);
  assert.equal(scans, 1);
  await idx.list('/b');
  await idx.list('/c');
  assert.equal(idx.size(), 2);
});

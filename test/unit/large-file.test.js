const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/large-file.js')).href);

test('isLargeText: por tamanho e por número de linhas', async () => {
  const { isLargeText, LARGE_FILE_CHARS } = await load();
  assert.equal(isLargeText(''), false);
  assert.equal(isLargeText(null), false);
  assert.equal(isLargeText('x'.repeat(LARGE_FILE_CHARS)), false);
  assert.equal(isLargeText('x'.repeat(LARGE_FILE_CHARS + 1)), true);
  assert.equal(isLargeText('a\n'.repeat(60000)), true);
  assert.equal(isLargeText('a\n'.repeat(1000)), false);
  assert.equal(isLargeText('a\nb\nc\n', { maxLines: 2 }), true);
});

test('opções: modo grande desliga o pesado; normal respeita settings.editor', async () => {
  const { largeFileEditorOptions, normalEditorOptions } = await load();
  const big = largeFileEditorOptions();
  assert.equal(big.minimap.enabled, false);
  assert.equal(big.folding, false);
  assert.equal(big.bracketPairColorization.enabled, false);
  const normal = normalEditorOptions({ minimap: false, renderWhitespace: 'all' });
  assert.equal(normal.minimap.enabled, false);
  assert.equal(normal.renderWhitespace, 'all');
  assert.equal(normal.folding, true);
  assert.equal(normalEditorOptions().minimap.enabled, true);
  // Mesmas chaves: voltar ao normal desfaz tudo o que o modo grande mudou.
  assert.deepEqual(Object.keys(big).sort(), Object.keys(normal).sort());
});

test('formatMegabytes', async () => {
  const { formatMegabytes } = await load();
  assert.equal(formatMegabytes(10 * 1024 * 1024), '10,0 MB');
});

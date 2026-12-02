// Sobre o Agzos Code (1.2.5): texto para suporte e status de atualização no modal.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/about-utils.js')).href);

const INFO = {
  name: 'Agzos Code', version: '1.2.5', channel: 'Estável', releaseDate: '2026-12-03',
  electron: '32.3.3', chrome: '128.0.6613.186', node: '20.18.1', v8: '12.8.374.38-electron.0', monaco: '0.50.0',
  os: 'Linux 6.8.0 (x64)', userData: '/home/u/.config/Agzos Code',
};

test('formatSupportText: uma linha por item, sem campos vazios', async () => {
  const { formatSupportText } = await load();
  const text = formatSupportText(INFO);
  assert.equal(text.split('\n')[0], 'Agzos Code 1.2.5 (Estável, 2026-12-03)');
  for (const line of ['Electron: 32.3.3', 'Chromium: 128.0.6613.186', 'Node.js: 20.18.1', 'V8: 12.8.374.38-electron.0', 'Monaco: 0.50.0', 'Sistema: Linux 6.8.0 (x64)']) {
    assert.ok(text.includes(line), line);
  }
  // A pasta de dados expõe o nome do usuário: fica fora do texto de suporte.
  assert.doesNotMatch(text, /\.config/);
  const partial = formatSupportText({ name: 'Agzos Code', version: '1.0.0', electron: '32' });
  assert.equal(partial, 'Agzos Code 1.0.0\nElectron: 32');
});

test('formatReleaseDate: data por extenso em pt-BR', async () => {
  const { formatReleaseDate } = await load();
  assert.equal(formatReleaseDate('2026-12-03'), '3 de dezembro de 2026');
  assert.equal(formatReleaseDate('2026-01-31'), '31 de janeiro de 2026');
  assert.equal(formatReleaseDate(''), '');
  assert.equal(formatReleaseDate('ontem'), '');
});

test('updateStatusFor: mensagem e tom de cada aviso do updater', async () => {
  const { updateStatusFor } = await load();
  assert.deepEqual(updateStatusFor({ type: 'not-available' }), { tone: 'ok', text: 'Você já está na versão mais recente.' });
  assert.deepEqual(updateStatusFor({ type: 'available', version: '1.2.6' }), { tone: 'busy', text: 'Baixando a versão 1.2.6…' });
  assert.deepEqual(updateStatusFor({ type: 'progress', percent: 42 }), { tone: 'busy', text: 'Baixando a atualização: 42%' });
  assert.deepEqual(updateStatusFor({ type: 'ready', version: '1.2.6' }), { tone: 'ok', text: 'A versão 1.2.6 foi baixada. Reinicie o app para instalar.' });
  assert.equal(updateStatusFor({ type: 'manual-download', version: '1.2.6' }).tone, 'info');
  assert.deepEqual(updateStatusFor({ type: 'error', message: 'ECONNRESET' }), { tone: 'error', text: 'Não foi possível verificar: ECONNRESET' });
  assert.equal(updateStatusFor({ type: 'qualquer' }), null);
});

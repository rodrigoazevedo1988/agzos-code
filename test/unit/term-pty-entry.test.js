const test = require('node:test');
const assert = require('node:assert');
const { ptyEntry } = require('../../src/main/ipc/term');

const ASAR = '/Applications/Agzos Code.app/Contents/Resources/app.asar/node_modules/node-pty/lib/index.js';

test('ptyEntry: macOS/Linux mantêm o caminho do asar (o node-pty acrescenta .unpacked ao spawn-helper sozinho)', () => {
  assert.strictEqual(ptyEntry(ASAR, 'darwin', '/'), ASAR);
  assert.strictEqual(ptyEntry(ASAR, 'linux', '/'), ASAR);
});

test('ptyEntry: Windows carrega de app.asar.unpacked (worker do ConPTY)', () => {
  const win = 'C:\\Agzos\\resources\\app.asar\\node_modules\\node-pty\\lib\\index.js';
  assert.strictEqual(ptyEntry(win, 'win32', '\\'), 'C:\\Agzos\\resources\\app.asar.unpacked\\node_modules\\node-pty\\lib\\index.js');
});

test('ptyEntry: fora do asar (dev) não muda', () => {
  const dev = '/home/x/agzos/node_modules/node-pty/lib/index.js';
  assert.strictEqual(ptyEntry(dev, 'darwin', '/'), dev);
  assert.strictEqual(ptyEntry(dev, 'win32', '/'), dev);
});

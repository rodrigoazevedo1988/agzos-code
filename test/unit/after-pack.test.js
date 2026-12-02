const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fixExecBits, findHelpers } = require('../../tools/after-pack');

function mode(file) {
  return fs.statSync(file).mode & 0o777;
}

test('afterPack: spawn-helper do node-pty sai executável (macOS precisa para o PTY)', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-afterpack-'));
  try {
    const pre = path.join(dir, 'Agzos Code.app', 'Contents', 'Resources', 'app.asar.unpacked', 'node_modules', 'node-pty', 'prebuilds', 'darwin-arm64');
    fs.mkdirSync(pre, { recursive: true });
    const helper = path.join(pre, 'spawn-helper');
    const node = path.join(pre, 'pty.node');
    fs.writeFileSync(helper, 'x');
    fs.writeFileSync(node, 'x');
    fs.chmodSync(helper, 0o644);
    fs.chmodSync(node, 0o644);

    assert.deepStrictEqual(findHelpers(dir), [helper]);
    const fixed = await fixExecBits({ appOutDir: dir });
    assert.deepStrictEqual(fixed, [helper]);
    assert.strictEqual(mode(helper), 0o755);
    assert.strictEqual(mode(node), 0o644);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

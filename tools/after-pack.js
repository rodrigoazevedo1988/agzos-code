/**
 * electron-builder afterPack: devolve o bit de execução ao `spawn-helper` do
 * node-pty. O pacote do npm traz o arquivo como 0644; sem +x o macOS recusa o
 * posix_spawn, o PTY falha e o terminal cai no modo simples (pipes) — aí
 * programas que exigem TTY (claude, opencode, vim...) não funcionam.
 * Roda antes da assinatura (rcodesign), então a assinatura cobre o arquivo final.
 */

const fs = require('fs');
const path = require('path');

const HELPER = 'spawn-helper';

function findHelpers(root) {
  const found = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && e.name === HELPER && full.includes(`${path.sep}node-pty${path.sep}`)) found.push(full);
    }
  };
  walk(root);
  return found.sort();
}

async function fixExecBits(context) {
  const helpers = findHelpers(context.appOutDir);
  for (const file of helpers) fs.chmodSync(file, 0o755);
  if (helpers.length) console.log(`[after-pack] +x em ${helpers.length} spawn-helper`);
  return helpers;
}

module.exports = fixExecBits;
module.exports.default = fixExecBits;
module.exports.fixExecBits = fixExecBits;
module.exports.findHelpers = findHelpers;

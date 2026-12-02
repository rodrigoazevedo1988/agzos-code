/**
 * IPC: informações do app e links externos (app:*).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { openExternalSafe } = require('../lib/external-url');
const { extractChangelogSection, parseMonacoVersion, describeOs, releaseChannel } = require('../lib/about-info');

const MONACO_LOADER = path.join(__dirname, '..', '..', 'renderer', 'vendor', 'monaco', 'vs', 'loader.js');

function readHead(file, bytes = 512) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.toString('utf-8', 0, n);
  } catch {
    return '';
  } finally {
    if (fd !== null) try { fs.closeSync(fd); } catch { /* já fechado */ }
  }
}

function readText(file) {
  try { return fs.readFileSync(file, 'utf-8'); } catch { return ''; }
}

function register(ipcMain, { app, shell, isDev, APP_NAME }) {
  const appPath = () => (typeof app.getAppPath === 'function' ? app.getAppPath() : process.cwd());
  // CHANGELOG.md só existe no app empacotado se entrar em build.files; senão, fica vazio.
  const changelogSection = () => extractChangelogSection(readText(path.join(appPath(), 'CHANGELOG.md')), app.getVersion());
  let monaco = null;
  let homepage = null;

  ipcMain.handle('app:info', () => {
    if (monaco === null) monaco = parseMonacoVersion(readHead(MONACO_LOADER));
    if (homepage === null) {
      try { homepage = JSON.parse(readText(path.join(appPath(), 'package.json'))).homepage || ''; } catch { homepage = ''; }
    }
    const version = app.getVersion();
    const isPackaged = Boolean(app.isPackaged);
    let systemVersion = '';
    try { systemVersion = typeof process.getSystemVersion === 'function' ? process.getSystemVersion() : ''; } catch { /* sem API */ }
    let userData = '';
    try { userData = app.getPath('userData'); } catch { /* sem app pronto */ }
    return {
      name: APP_NAME,
      version,
      electron: process.versions.electron,
      node: process.versions.node,
      chrome: process.versions.chrome,
      v8: process.versions.v8,
      monaco,
      platform: process.platform,
      arch: process.arch,
      os: describeOs({ platform: process.platform, systemVersion, release: os.release(), arch: process.arch }),
      channel: releaseChannel({ version, isPackaged }),
      releaseDate: changelogSection()?.date || '',
      userData,
      homepage,
      isPackaged,
      isDev,
    };
  });

  // Trecho do CHANGELOG da versão atual (Sobre › Novidades) ou null.
  ipcMain.handle('app:changelog', () => changelogSection());

  // Sobre › pasta de dados: abre no gerenciador de arquivos.
  ipcMain.handle('app:openDataFolder', async () => {
    const err = await shell.openPath(app.getPath('userData'));
    return !err;
  });

  // Só https:, http: e mailto: (lib/external-url.js).
  ipcMain.handle('app:openExternal', (_evt, url) => openExternalSafe(shell, url));
}

module.exports = { register };

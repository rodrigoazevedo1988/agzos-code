/**
 * IPC da Central de Ajuda (window.agzos.help).
 *
 * help:list()      → [{ slug, title, category, order, text }] — descobre os .md de src/renderer/help
 * help:read(slug)  → { slug, title, category, order, text } | null (slug validado: [a-z0-9-])
 * Só leitura, de uma pasta fixa do app: não passa pelo path-guard.
 */

const { HELP_DIR, listDocs, readDoc } = require('../lib/help-docs');

function register(ipcMain, { dir = HELP_DIR } = {}) {
  ipcMain.handle('help:list', () => listDocs(dir));
  ipcMain.handle('help:read', (_evt, slug) => readDoc(dir, slug));
}

module.exports = { register };

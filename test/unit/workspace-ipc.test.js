/**
 * Workspaces com várias pastas (ipc/workspace.js): guard por janela, arquivo de
 * workspace só por diálogo/recentes, sessão restaurada e aviso ao fechar.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('node:events');
const { createWindowGuards } = require('../../src/main/lib/window-guards');

function tmp(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}
function wc(id) {
  const s = new EventEmitter();
  s.id = id;
  s.isDestroyed = () => false;
  s.send = () => {};
  return s;
}

function setup({ dialog = null, sessionFile = null, recent = [], createWindow = null } = {}) {
  const reg = createWindowGuards();
  const handlers = {};
  const ipcMain = { handle: (ch, fn) => { handlers[ch] = fn; } };
  const state = { recent: [...recent] };
  const api = require('../../src/main/ipc/workspace').register(ipcMain, {
    guardFor: reg.guardFor,
    getRecentFolders: () => state.recent,
    addRecentFolder: (p) => { state.recent = [p, ...state.recent.filter((x) => x !== p)]; },
    dialog,
    getWindowFor: () => null,
    sessionFile,
    createWindow,
    log: { warn() {} },
  });
  const call = (ch, sender, ...args) => handlers[ch]({ sender }, ...args);
  return { reg, handlers, api, call, state };
}

test('addFolder: só pasta liberada por diálogo ou recente; vira workspace sem título', async () => {
  const { reg, api, call } = setup();
  const a = tmp('agzos-wsm-a-');
  const b = tmp('agzos-wsm-b-');
  const x = tmp('agzos-wsm-x-');
  const w = wc(1);
  reg.guardFor(w).allow(a);
  assert.equal(await call('workspace:open', w, a), true);
  assert.equal((await call('workspace:state', w)).isWorkspace, false);

  assert.equal(await call('workspace:addFolder', w, x), null, 'não escolhida em diálogo');
  assert.equal(reg.guardFor(w).isAllowed(path.join(x, 'f')), false);

  reg.guardFor(w).allow(b); // diálogo
  const st = await call('workspace:addFolder', w, b);
  assert.deepEqual(st.folders.map((f) => f.path), [a, b]);
  assert.equal(st.isWorkspace, true);
  assert.equal(st.untitled, true);
  assert.equal(st.dirty, true);
  assert.deepEqual(api.rootsFor(1), [a, b]);
  assert.equal(api.rootFor(1), a);

  // outra janela não ganha acesso
  assert.equal(reg.guardFor(wc(2)).isAllowed(path.join(b, 'f')), false);

  // reordenar e remover
  const moved = await call('workspace:moveFolder', w, b, -1);
  assert.deepEqual(moved.folders.map((f) => f.path), [b, a]);
  const removed = await call('workspace:removeFolder', w, b);
  assert.deepEqual(removed.folders.map((f) => f.path), [a]);
  assert.equal(reg.guardFor(w).isAllowed(path.join(b, 'f')), false, 'remover revoga');
  assert.equal(reg.guardFor(w).isAllowed(path.join(a, 'f')), true);

  // arquivo não é pasta
  const file = path.join(a, 'f.txt');
  fs.writeFileSync(file, 'x');
  assert.equal(await call('workspace:addFolder', w, file), null);
});

test('saveAs grava .agzos-workspace relativo; openFile pelo diálogo libera as pastas', async () => {
  const base = tmp('agzos-wsm-save-');
  const a = path.join(base, 'api'); fs.mkdirSync(a);
  const b = path.join(base, 'web'); fs.mkdirSync(b);
  const target = path.join(base, 'loja');
  let openPick = null;
  const dialog = {
    showSaveDialog: async () => ({ canceled: false, filePath: target }),
    showOpenDialog: async () => ({ canceled: false, filePaths: [openPick] }),
  };
  const { reg, call, state } = setup({ dialog });
  const w = wc(1);
  reg.guardFor(w).allow(a);
  reg.guardFor(w).allow(b);
  await call('workspace:open', w, a);
  await call('workspace:addFolder', w, b);
  const saved = await call('workspace:saveAs', w);
  assert.equal(saved.file, `${target}.agzos-workspace`);
  assert.equal(saved.name, 'loja');
  assert.equal(saved.dirty, false);
  const data = JSON.parse(fs.readFileSync(saved.file, 'utf-8'));
  assert.deepEqual(data.folders, [{ path: 'api' }, { path: 'web' }]);
  assert.ok(state.recent.includes(saved.file));

  // adicionar pasta num workspace salvo atualiza o arquivo
  const c = path.join(base, 'docs'); fs.mkdirSync(c);
  reg.guardFor(w).allow(c);
  await call('workspace:addFolder', w, c);
  assert.equal(JSON.parse(fs.readFileSync(saved.file, 'utf-8')).folders.length, 3);

  // outra janela abre o arquivo pelo diálogo
  const w2 = wc(2);
  openPick = saved.file;
  const opened = await call('workspace:openFile', w2);
  assert.deepEqual(opened.folders.map((f) => f.path), [a, b, c]);
  assert.equal(opened.isWorkspace, true);
  assert.equal(reg.guardFor(w2).isAllowed(path.join(b, 'x')), true);
});

test('openFile sem diálogo só aceita arquivo dos recentes; .code-workspace fica só leitura', async () => {
  const base = tmp('agzos-wsm-code-');
  const a = path.join(base, 'a'); fs.mkdirSync(a);
  const evil = path.join(base, 'evil.code-workspace');
  fs.writeFileSync(evil, JSON.stringify({ folders: [{ path: 'a' }, { path: 'nao-existe' }] }));
  const { reg, call, state } = setup();
  const w = wc(1);
  const denied = await call('workspace:openFile', w, evil);
  assert.match(denied.error, /diálogo/);
  assert.equal(reg.guardFor(w).isAllowed(a), false);

  state.recent.push(evil);
  const st = await call('workspace:openFile', w, evil);
  assert.deepEqual(st.folders.map((f) => f.path), [a]);
  assert.deepEqual(st.missing, [path.join(base, 'nao-existe')]);
  assert.equal(st.kind, 'code');
  assert.equal(st.dirty, false);
  const other = tmp('agzos-wsm-code2-');
  reg.guardFor(w).allow(other);
  const after = await call('workspace:addFolder', w, other);
  assert.equal(after.dirty, true, 'mudança num .code-workspace não é gravada nele');
  assert.equal(JSON.parse(fs.readFileSync(evil, 'utf-8')).folders.length, 2);
});

test('workspace:open recusa arquivo de workspace (mesmo nos recentes)', async () => {
  const base = tmp('agzos-wsm-open-');
  const file = path.join(base, 'x.agzos-workspace');
  fs.writeFileSync(file, '{"folders":[]}');
  const { reg, call } = setup({ recent: [file] });
  const w = wc(1);
  assert.equal(await call('workspace:open', w, file), false);
  assert.equal(reg.guardFor(w).isAllowed(file), false);
});

test('sessão: grava as pastas da janela e restaura na próxima abertura', async () => {
  const dir = tmp('agzos-wsm-sess-');
  const sessionFile = path.join(dir, 'workspace-session.json');
  const a = tmp('agzos-wsm-sa-');
  const b = tmp('agzos-wsm-sb-');
  {
    const { reg, call } = setup({ sessionFile });
    const w = wc(1);
    reg.guardFor(w).allow(a);
    reg.guardFor(w).allow(b);
    assert.equal(await call('workspace:restore', w), null, 'nada a restaurar');
    await call('workspace:open', w, a);
    await call('workspace:addFolder', w, b);
    w.emit('destroyed'); // última janela: mantém a sessão
  }
  const saved = JSON.parse(fs.readFileSync(sessionFile, 'utf-8'));
  assert.deepEqual(saved.windows[0].folders.map((f) => f.path), [a, b]);
  {
    let created = 0;
    const { reg, call } = setup({ sessionFile, createWindow: () => { created++; } });
    const w = wc(7);
    const st = await call('workspace:restore', w);
    assert.deepEqual(st.folders.map((f) => f.path), [a, b]);
    assert.equal(st.untitled, true);
    assert.equal(reg.guardFor(w).isAllowed(path.join(b, 'x')), true);
    assert.equal(created, 0);
    assert.equal(await call('workspace:restore', w), null, 'só uma vez por janela');
    assert.equal(await call('workspace:restore', wc(8)), null, 'outra janela não herda');
  }
});

test('fechar janela com workspace sem título pergunta; Cancelar mantém aberta', async () => {
  const answers = [];
  const dialog = { showMessageBox: async () => ({ response: answers.shift() }) };
  const { reg, api, call } = setup({ dialog });
  const a = tmp('agzos-wsm-ca-');
  const b = tmp('agzos-wsm-cb-');
  const w = wc(1);
  reg.guardFor(w).allow(a);
  reg.guardFor(w).allow(b);
  await call('workspace:open', w, a);
  await call('workspace:addFolder', w, b);

  const win = new EventEmitter();
  win.webContents = w;
  win.isDestroyed = () => false;
  let closed = 0;
  win.close = () => { closed++; win.emit('close', { preventDefault() {} }); };
  api.attachWindow(win);

  answers.push(2); // Cancelar
  let prevented = false;
  win.emit('close', { preventDefault: () => { prevented = true; } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(prevented, true);
  assert.equal(closed, 0);

  answers.push(1); // Não Salvar
  win.emit('close', { preventDefault() {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(closed, 1);

  // confirmClose (Fechar Workspace) também pergunta
  answers.push(2);
  assert.equal(await call('workspace:confirmClose', w), false);
  answers.push(1);
  assert.equal(await call('workspace:confirmClose', w), true);
});

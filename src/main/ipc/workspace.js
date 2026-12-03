/**
 * IPC: abrir pasta como workspace (workspace:open), fechar (workspace:close)
 * e limpar recentes (workspace:clearRecent).
 * Libera a pasta no guard só se ela já foi escolhida em diálogo ou está em recentFolders.
 * recentFolders é controlado só pelo main (settings:save ignora o valor vindo do renderer);
 * senão o renderer poderia gravar qualquer pasta ali e liberá-la.
 *
 * Várias janelas: cada uma tem a sua pasta, guardada por webContents.id (rootFor),
 * e o seu guard (guardFor(sender), lib/window-guards.js). Trocar ou fechar a pasta
 * revoga a anterior no guard daquela janela; recentes continuam podendo ser
 * reabertos por este mesmo fluxo.
 *
 * Workspaces com várias pastas (1.2.5), como no VS Code:
 *   workspace:addFolder(p) · workspace:removeFolder(p) · workspace:moveFolder(p, delta)
 *   workspace:openFile(arquivo?) · workspace:saveAs() · workspace:confirmClose()
 *   workspace:state() · workspace:restore()
 * Cada pasta do workspace é uma raiz liberada no guard da janela. As pastas de um
 * arquivo `.agzos-workspace`/`.code-workspace` só são liberadas quando o usuário
 * escolhe o arquivo no diálogo (ou ele já está nos recentes, que só o main grava).
 * A sessão (pastas de cada janela) fica em userData/workspace-session.json, escrita
 * só pelo main, e é restaurada na próxima abertura do app (workspace:restore).
 * rootFor(id) continua devolvendo a primeira pasta (agente, módulos).
 */

const fs = require('fs');
const path = require('path');
const { createWorkspaceWatcher } = require('../lib/workspace-watcher');
const { guardResolver } = require('../lib/window-guards');
const { isRemote, parseRemoteUri, toRemoteUri, providerFor, getRemoteManager } = require('../workspace/provider-for');
const {
  isWorkspaceFilePath, workspaceKind, workspaceNameFromFile, parseWorkspaceText, serializeWorkspace, AGZOS_EXT,
} = require('../lib/workspace-file');

const MAX_WORKSPACE_BYTES = 1024 * 1024;

function register(ipcMain, {
  guard, guardFor, getRecentFolders, addRecentFolder, clearRecentFolders = () => {},
  remoteManager = () => getRemoteManager(),
  dialog = null, getWindowFor = null, sessionFile = null, createWindow = null, log = console,
  onFsChanged = null,
}) {
  const guardOf = guardResolver({ guard, guardFor });
  // webContents.id → { folders: [{ path, name? }], file, kind, settings, dirty }
  const states = new Map();
  const senders = new Map(); // webContents.id → webContents (para avisar mudanças no disco)
  const watchKeys = new Map(); // chave do observador → webContents.id
  const restored = new Set(); // janelas que já pediram workspace:restore
  const skipCloseCheck = new Set();
  let quitting = false;
  let pendingRestore = loadSession();

  const watcher = createWorkspaceWatcher({
    send: (key, dirs, { structural = dirs } = {}) => {
      const id = watchKeys.get(key);
      const s = senders.get(id);
      if (s && !s.isDestroyed?.()) s.send('fs:changed', dirs);
      if (structural.length) {
        try { onFsChanged?.(structural); } catch { /* índice do Quick Open é cache */ }
      }
    },
  });

  /* ---------------------------------------------------------------- sessão */
  function loadSession() {
    if (!sessionFile) return [];
    try {
      const data = JSON.parse(fs.readFileSync(sessionFile, 'utf-8'));
      return Array.isArray(data?.windows) ? data.windows.filter((w) => w && Array.isArray(w.folders)) : [];
    } catch { return []; }
  }

  function persist() {
    if (!sessionFile) return;
    const windows = [];
    for (const st of states.values()) {
      if (!st.folders.length && !st.file) continue;
      windows.push({ folders: st.folders.map((f) => ({ ...f })), file: st.file || null });
    }
    try {
      fs.mkdirSync(path.dirname(sessionFile), { recursive: true });
      fs.writeFileSync(sessionFile, JSON.stringify({ version: 1, windows }, null, 2));
    } catch (err) {
      log.warn?.('[workspace] não foi possível gravar a sessão:', err.message);
    }
  }

  /* ---------------------------------------------------------------- estado */
  function stateOf(id) {
    let st = states.get(id);
    if (!st) {
      st = { folders: [], file: null, kind: null, settings: {}, dirty: false };
      states.set(id, st);
    }
    return st;
  }

  function track(sender) {
    if (!sender || sender.id === undefined) return false;
    if (!senders.has(sender.id) && typeof sender.once === 'function') {
      sender.once('destroyed', () => onDestroyed(sender.id));
    }
    senders.set(sender.id, sender);
    return true;
  }

  function onDestroyed(id) {
    // Fechar a última janela (ou sair do app) mantém a sessão para a próxima abertura.
    const last = senders.size <= 1;
    unwatchAll(id);
    senders.delete(id);
    skipCloseCheck.delete(id);
    if (quitting || last) { states.delete(id); return; }
    states.delete(id);
    persist();
  }

  function unwatchAll(id) {
    for (const [key, owner] of [...watchKeys]) {
      if (owner !== id) continue;
      watcher.unwatch(key);
      watchKeys.delete(key);
    }
  }

  /** Um observador por raiz local; mantém os que continuam (Linux guarda as subpastas já lidas). */
  function rewatch(id) {
    const st = states.get(id);
    const wanted = new Set((st?.folders || []).filter((f) => !isRemote(f.path)).map((f) => `${id}|${f.path}`));
    for (const [key, owner] of [...watchKeys]) {
      if (owner !== id || wanted.has(key)) continue;
      watcher.unwatch(key);
      watchKeys.delete(key);
    }
    for (const key of wanted) {
      if (watchKeys.has(key)) continue;
      watchKeys.set(key, id);
      if (!watcher.watch(key, key.slice(String(id).length + 1))) watchKeys.delete(key);
    }
  }

  function isWorkspace(st) {
    return !!st && (!!st.file || st.folders.length > 1);
  }

  function needsSave(st) {
    if (!st) return false;
    if (!st.file) return st.folders.length > 1;
    return st.kind === 'code' && st.dirty;
  }

  function publicState(id) {
    const st = states.get(id) || { folders: [], file: null, kind: null, settings: {}, dirty: false };
    return {
      folders: st.folders.map((f) => ({ ...f })),
      file: st.file,
      kind: st.kind,
      name: st.file ? workspaceNameFromFile(st.file) : null,
      isWorkspace: isWorkspace(st),
      untitled: !st.file && st.folders.length > 1,
      dirty: needsSave(st),
    };
  }

  function samePath(a, b) {
    if (isRemote(a) || isRemote(b)) return a === b;
    return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  }

  function revokeFolders(sender, keep = []) {
    const st = states.get(sender.id);
    const g = guardOf(sender);
    if (!st || typeof g?.revoke !== 'function') return;
    for (const f of st.folders) {
      if (!keep.some((k) => samePath(k, f.path))) g.revoke(f.path);
    }
  }

  /** Arquivo .agzos-workspace aberto: grava as mudanças nele. .code-workspace fica só leitura. */
  function writeBack(id) {
    const st = states.get(id);
    if (!st?.file) return;
    if (st.kind !== 'agzos') { st.dirty = true; return; }
    try {
      fs.writeFileSync(st.file, serializeWorkspace({ folders: st.folders, settings: st.settings }, st.file));
      st.dirty = false;
    } catch (err) {
      st.dirty = true;
      log.warn?.('[workspace] não foi possível gravar o arquivo de workspace:', err.message);
    }
  }

  function changed(id) {
    rewatch(id);
    persist();
  }

  /* ------------------------------------------------------------- validação */
  async function remoteDirOk(sender, uri) {
    const r = parseRemoteUri(uri);
    if (!r || !sender || sender.id === undefined) return null;
    const m = remoteManager();
    if (!m || !m.get(sender.id, r.authority)) return null;
    const norm = toRemoteUri(r.authority, r.path);
    try {
      // statRaw: a pasta nova ainda não é raiz (stat normal contém nas raízes atuais).
      const prov = providerFor(norm, sender);
      const st = await (typeof prov.statRaw === 'function' ? prov.statRaw(norm) : prov.stat(norm));
      return st.isDirectory ? norm : null;
    } catch {
      return null;
    }
  }

  function localDirOk(p) {
    try { return fs.statSync(p).isDirectory(); } catch { return false; }
  }

  /* ------------------------------------------------------------ abrir pasta */
  /**
   * Pasta remota (ssh://…): só com conexão SSH aberta por esta janela para o host
   * (o usuário conectou e autenticou nela) e se o caminho for uma pasta no host.
   * Recentes remotos passam pelo mesmo fluxo (o renderer reconecta antes).
   */
  async function openRemote(evt, folderPath) {
    const sender = evt?.sender;
    const uri = await remoteDirOk(sender, folderPath);
    if (!uri) return false;
    const g = guardOf(sender);
    track(sender);
    revokeFolders(sender, [uri]);
    g.allow(uri);
    addRecentFolder(uri);
    setSingle(sender, uri);
    return true;
  }

  function setSingle(sender, folderPath) {
    if (!sender || sender.id === undefined) return;
    states.set(sender.id, { folders: [{ path: folderPath }], file: null, kind: null, settings: {}, dirty: false });
    changed(sender.id);
  }

  ipcMain.handle('workspace:open', (evt, folderPath) => {
    if (typeof folderPath !== 'string' || !folderPath) return false;
    if (isRemote(folderPath)) return openRemote(evt, folderPath);
    // Arquivo de workspace não é pasta: o renderer usa workspace:openFile.
    if (isWorkspaceFilePath(folderPath)) return false;
    const sender = evt?.sender;
    const g = guardOf(sender);
    if (!g.isAllowed(folderPath)) {
      if (!getRecentFolders().includes(folderPath)) return false;
      g.allow(folderPath);
    }
    track(sender);
    if (sender) revokeFolders(sender, [folderPath]);
    // Raiz explícita no guard (mesmo se liberada por estar dentro de outra raiz).
    g.allow(folderPath);
    addRecentFolder(folderPath);
    setSingle(sender, folderPath);
    return true;
  });

  ipcMain.handle('workspace:close', (evt) => {
    const sender = evt?.sender;
    if (sender && sender.id !== undefined) {
      revokeFolders(sender);
      states.set(sender.id, { folders: [], file: null, kind: null, settings: {}, dirty: false });
      unwatchAll(sender.id);
      persist();
    }
    return true;
  });

  ipcMain.handle('workspace:clearRecent', () => {
    clearRecentFolders();
    return getRecentFolders();
  });

  ipcMain.handle('workspace:state', (evt) => publicState(evt?.sender?.id));

  /* --------------------------------------------------------- várias pastas */
  ipcMain.handle('workspace:addFolder', async (evt, folderPath) => {
    const sender = evt?.sender;
    if (!sender || sender.id === undefined || typeof folderPath !== 'string' || !folderPath) return null;
    if (isWorkspaceFilePath(folderPath)) return null;
    const g = guardOf(sender);
    let p = folderPath;
    if (isRemote(folderPath)) {
      p = await remoteDirOk(sender, folderPath);
      if (!p) return null;
    } else {
      if (!g.isAllowed(p) && !getRecentFolders().includes(p)) return null;
      if (!localDirOk(p)) return null;
    }
    track(sender);
    const st = stateOf(sender.id);
    if (!st.folders.some((f) => samePath(f.path, p))) {
      g.allow(p);
      st.folders.push({ path: p });
      addRecentFolder(p);
      writeBack(sender.id);
      changed(sender.id);
    }
    return publicState(sender.id);
  });

  ipcMain.handle('workspace:removeFolder', (evt, folderPath) => {
    const sender = evt?.sender;
    if (!sender || sender.id === undefined) return null;
    const st = states.get(sender.id);
    const i = st ? st.folders.findIndex((f) => samePath(f.path, folderPath)) : -1;
    if (i < 0) return null;
    const [gone] = st.folders.splice(i, 1);
    const g = guardOf(sender);
    if (typeof g?.revoke === 'function') g.revoke(gone.path);
    writeBack(sender.id);
    changed(sender.id);
    return publicState(sender.id);
  });

  ipcMain.handle('workspace:moveFolder', (evt, folderPath, delta) => {
    const sender = evt?.sender;
    if (!sender || sender.id === undefined) return null;
    const st = states.get(sender.id);
    const i = st ? st.folders.findIndex((f) => samePath(f.path, folderPath)) : -1;
    const j = i + (Number(delta) < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= st.folders.length) return st ? publicState(sender.id) : null;
    [st.folders[i], st.folders[j]] = [st.folders[j], st.folders[i]];
    writeBack(sender.id);
    persist();
    return publicState(sender.id);
  });

  /* ---------------------------------------------------- arquivo de workspace */
  async function chooseWorkspaceFile(evt) {
    if (!dialog) return null;
    const win = getWindowFor?.(evt);
    const opts = {
      title: 'Abrir Workspace a partir de Arquivo',
      properties: ['openFile'],
      filters: [
        { name: 'Workspaces', extensions: ['agzos-workspace', 'code-workspace'] },
        { name: 'Todos os arquivos', extensions: ['*'] },
      ],
    };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return r.canceled || !r.filePaths?.length ? null : r.filePaths[0];
  }

  ipcMain.handle('workspace:openFile', async (evt, filePath) => {
    const sender = evt?.sender;
    if (!sender || sender.id === undefined) return null;
    let file = null;
    if (typeof filePath === 'string' && filePath) {
      // Sem diálogo, só arquivo que o usuário já abriu antes (recentes são do main).
      if (!getRecentFolders().includes(filePath)) return { error: 'Abra o arquivo de workspace pelo diálogo.' };
      file = filePath;
    } else {
      file = await chooseWorkspaceFile(evt);
      if (!file) return null;
    }
    const kind = workspaceKind(file);
    if (!kind) return { error: 'Escolha um arquivo .agzos-workspace ou .code-workspace.' };
    let parsed;
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile()) return { error: 'O caminho escolhido não é um arquivo.' };
      if (stat.size > MAX_WORKSPACE_BYTES) return { error: 'Arquivo de workspace grande demais.' };
      parsed = parseWorkspaceText(fs.readFileSync(file, 'utf-8'), file);
    } catch (err) {
      return { error: err.message };
    }
    const folders = [];
    const missing = [];
    const pendingRemote = [];
    for (const f of parsed.folders) {
      if (isRemote(f.path)) {
        const uri = await remoteDirOk(sender, f.path);
        if (uri) folders.push({ ...f, path: uri });
        else pendingRemote.push(f);
      } else if (localDirOk(f.path)) folders.push(f);
      else missing.push(f.path);
    }
    track(sender);
    const g = guardOf(sender);
    revokeFolders(sender, folders.map((f) => f.path));
    for (const f of folders) g.allow(f.path);
    states.set(sender.id, { folders, file, kind, settings: parsed.settings, dirty: false });
    addRecentFolder(file);
    changed(sender.id);
    return { ...publicState(sender.id), missing, pendingRemote, skipped: parsed.skipped };
  });

  async function saveAs(evt) {
    const sender = evt?.sender;
    if (!sender || sender.id === undefined || !dialog) return null;
    const st = states.get(sender.id);
    if (!st || !st.folders.length) return null;
    const win = getWindowFor?.(evt);
    const first = st.folders.find((f) => !isRemote(f.path))?.path;
    const baseName = st.file ? workspaceNameFromFile(st.file) : (first ? path.basename(first) : 'workspace');
    const baseDir = st.file ? path.dirname(st.file) : (first ? path.dirname(first) : undefined);
    const opts = {
      title: 'Salvar Workspace Como',
      defaultPath: baseDir ? path.join(baseDir, `${baseName}${AGZOS_EXT}`) : `${baseName}${AGZOS_EXT}`,
      filters: [{ name: 'Workspace do Agzos Code', extensions: ['agzos-workspace'] }],
    };
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return null;
    let file = r.filePath;
    if (workspaceKind(file) !== 'agzos') file += AGZOS_EXT;
    try {
      fs.writeFileSync(file, serializeWorkspace({ folders: st.folders, settings: st.settings }, file));
    } catch (err) {
      return { error: `Não foi possível salvar o workspace: ${err.message}` };
    }
    st.file = file;
    st.kind = 'agzos';
    st.dirty = false;
    addRecentFolder(file);
    persist();
    return publicState(sender.id);
  }

  ipcMain.handle('workspace:saveAs', (evt) => saveAs(evt));

  /**
   * Workspace sem título (ou .code-workspace alterado): pergunta antes de descartar.
   * → true (pode seguir) | false (cancelou).
   */
  async function confirmDiscard(sender, { closing = false } = {}) {
    const st = states.get(sender?.id);
    if (!needsSave(st) || !dialog) return true;
    const win = getWindowFor?.({ sender });
    const opts = {
      type: 'warning',
      title: 'Workspace não salvo',
      message: st.file
        ? `Salvar as mudanças do workspace "${workspaceNameFromFile(st.file)}" num arquivo .agzos-workspace?`
        : 'Salvar este workspace com várias pastas antes de fechar?',
      detail: closing
        ? 'Sem salvar, a lista de pastas continua só nesta sessão e não vira um arquivo que você possa reabrir depois.'
        : 'Sem salvar, a lista de pastas deste workspace será perdida.',
      buttons: ['Salvar…', 'Não Salvar', 'Cancelar'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    };
    const res = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
    if (res.response === 2) return false;
    if (res.response === 1) return true;
    const saved = await saveAs({ sender });
    return !!saved && !saved.error;
  }

  ipcMain.handle('workspace:confirmClose', (evt) => confirmDiscard(evt?.sender));

  /* ---------------------------------------------------------------- restaurar */
  ipcMain.handle('workspace:restore', (evt) => {
    const sender = evt?.sender;
    if (!sender || sender.id === undefined) return null;
    track(sender);
    if (restored.has(sender.id)) return null;
    restored.add(sender.id);
    const entry = pendingRestore.shift();
    if (!entry) return null;
    // Outras janelas da sessão anterior: uma nova janela para cada (cada uma pede a sua).
    if (pendingRestore.length && typeof createWindow === 'function') {
      try { createWindow(); } catch { /* segue só com esta */ }
    }
    const folders = [];
    const skippedRemote = [];
    for (const f of entry.folders) {
      if (!f || typeof f.path !== 'string') continue;
      if (isRemote(f.path)) { if (parseRemoteUri(f.path)) skippedRemote.push(f); continue; }
      if (localDirOk(f.path)) folders.push(f.name ? { path: f.path, name: String(f.name) } : { path: f.path });
    }
    const file = typeof entry.file === 'string' && workspaceKind(entry.file) && fs.existsSync(entry.file) ? entry.file : null;
    if (!folders.length && !file) return skippedRemote.length ? { ...publicState(sender.id), skippedRemote } : null;
    let settings = {};
    if (file) {
      try { settings = parseWorkspaceText(fs.readFileSync(file, 'utf-8'), file).settings; } catch { /* sem settings */ }
    }
    const g = guardOf(sender);
    for (const f of folders) g.allow(f.path);
    states.set(sender.id, { folders, file, kind: file ? workspaceKind(file) : null, settings, dirty: false });
    changed(sender.id);
    return { ...publicState(sender.id), skippedRemote };
  });

  /**
   * Fechar a janela com workspace sem título pergunta antes (main.js chama ao criar
   * cada janela). Saindo do app, a pergunta vem por janela, e "Cancelar" cancela a saída.
   */
  function attachWindow(win) {
    if (!win || typeof win.on !== 'function') return;
    const wc = win.webContents;
    win.on('close', (e) => {
      const id = wc?.id;
      if (id === undefined || skipCloseCheck.has(id) || !needsSave(states.get(id))) return;
      e.preventDefault();
      quitting = false; // a saída (se havia) foi interrompida por esta janela
      confirmDiscard(wc, { closing: true }).then((ok) => {
        if (!ok || win.isDestroyed?.()) return;
        skipCloseCheck.add(id);
        win.close();
      }).catch((err) => log.warn?.('[workspace] confirmação ao fechar falhou:', err.message));
    });
  }

  return {
    rootFor: (id) => states.get(id)?.folders[0]?.path || null,
    rootsFor: (id) => (states.get(id)?.folders || []).map((f) => f.path),
    /** fs:readDir leu `dir` nesta janela: observa (se dentro de uma raiz e fora de node_modules/.git/…). */
    watchDir: (sender, dir) => {
      if (!sender || sender.id === undefined) return false;
      let ok = false;
      for (const [key, owner] of watchKeys) {
        if (owner === sender.id && watcher.watchDir(key, dir)) ok = true;
      }
      return ok;
    },
    attachWindow,
    setQuitting: (v) => { quitting = !!v; },
  };
}

module.exports = { register };

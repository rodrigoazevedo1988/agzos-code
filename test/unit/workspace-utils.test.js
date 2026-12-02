const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/workspace-utils.js')).href);

const folders = [{ path: '/p/api' }, { path: '/p/web', name: 'Frontend' }, { path: '/p/web/pkg' }];

test('isWorkspaceFilePath / workspaceNameFromFile', async () => {
  const u = await load();
  assert.equal(u.isWorkspaceFilePath('/a/Loja.agzos-workspace'), true);
  assert.equal(u.isWorkspaceFilePath('C:\\a\\x.code-workspace'), true);
  assert.equal(u.isWorkspaceFilePath('/a/pasta'), false);
  assert.equal(u.isWorkspaceFilePath('ssh://h/a.code-workspace'), false);
  assert.equal(u.workspaceNameFromFile('C:\\a\\Loja.agzos-workspace'), 'Loja');
});

test('rootOf pega a pasta mais específica; activeFolder cai na primeira', async () => {
  const u = await load();
  assert.equal(u.rootOf(folders, '/p/web/pkg/a.js').path, '/p/web/pkg');
  assert.equal(u.rootOf(folders, '/p/web/b.js').path, '/p/web');
  assert.equal(u.rootOf(folders, '/p/webx/b.js'), null);
  assert.equal(u.rootOf([{ path: 'C:\\P\\Api' }], 'c:\\p\\api\\x.js', { caseInsensitive: true }).path, 'C:\\P\\Api');
  assert.equal(u.activeFolder(folders, '/p/web/b.js').path, '/p/web');
  assert.equal(u.activeFolder(folders, null).path, '/p/api');
  assert.equal(u.activeFolder([], '/x'), null);
});

test('workspaceRelative prefixa o nome da pasta quando há várias', async () => {
  const u = await load();
  assert.equal(u.workspaceRelative(folders, '/p/web/src/a.js'), 'Frontend/src/a.js');
  assert.equal(u.workspaceRelative([folders[0]], '/p/api/src/a.js'), 'src/a.js');
  assert.equal(u.workspaceRelative(folders, '/fora/a.js'), '/fora/a.js');
});

test('mergeFolderFiles junta as listas com prefixo e limite', async () => {
  const u = await load();
  const merged = u.mergeFolderFiles([
    { folder: folders[0], files: [{ name: 'a.js', path: '/p/api/a.js', relativePath: 'a.js' }] },
    { folder: folders[1], files: [{ name: 'b.js', path: '/p/web/src/b.js', relativePath: 'src/b.js' }, { name: 'c', path: '/p/web/c', relativePath: 'c' }] },
  ], 2);
  assert.deepEqual(merged.map((f) => f.relativePath), ['api/a.js', 'Frontend/src/b.js']);
  const single = u.mergeFolderFiles([{ folder: folders[0], files: [{ name: 'a.js', relativePath: 'a.js' }] }]);
  assert.equal(single[0].relativePath, 'a.js');
});

test('workspaceLabel', async () => {
  const u = await load();
  assert.equal(u.workspaceLabel({ isWorkspace: false, name: 'x' }), null);
  assert.equal(u.workspaceLabel({ isWorkspace: true, name: 'Loja' }), 'Loja (Workspace)');
  assert.equal(u.workspaceLabel({ isWorkspace: true }), 'Sem título (Workspace)');
  assert.equal(u.foldersKey(folders), '/p/api\n/p/web\n/p/web/pkg');
});

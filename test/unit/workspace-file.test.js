const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const wf = require('../../src/main/lib/workspace-file');

const base = path.resolve('/tmp/projetos');
const file = path.join(base, 'meu.agzos-workspace');

test('workspaceKind / isWorkspaceFilePath / nome', () => {
  assert.equal(wf.workspaceKind('/a/x.agzos-workspace'), 'agzos');
  assert.equal(wf.workspaceKind('/a/X.CODE-WORKSPACE'), 'code');
  assert.equal(wf.workspaceKind('/a/pasta'), null);
  assert.equal(wf.isWorkspaceFilePath('/a/x.code-workspace'), true);
  assert.equal(wf.isWorkspaceFilePath('ssh://host/a/x.code-workspace'), false);
  assert.equal(wf.isWorkspaceFilePath(null), false);
  assert.equal(wf.workspaceNameFromFile('/a/Loja.agzos-workspace'), 'Loja');
  assert.equal(wf.workspaceNameFromFile('/a/Loja.code-workspace'), 'Loja');
});

test('stripJsonComments tira comentários e vírgulas finais sem mexer em strings', () => {
  const txt = `{
    // comentário
    "a": "http://x//y", /* bloco */
    "b": [1, 2,],
    "c": "vírgula, }",
  }`;
  assert.deepEqual(JSON.parse(wf.stripJsonComments(txt)), { a: 'http://x//y', b: [1, 2], c: 'vírgula, }' });
});

test('parseWorkspaceText resolve relativos à pasta do arquivo e mantém nome/settings', () => {
  const r = wf.parseWorkspaceText(JSON.stringify({
    folders: [{ path: 'api' }, { path: '../web', name: 'Frontend' }, { path: 'api' }],
    settings: { 'editor.tabSize': 4 },
  }), file);
  assert.deepEqual(r.folders, [
    { path: path.join(base, 'api') },
    { path: path.resolve(base, '../web'), name: 'Frontend' },
  ]);
  assert.deepEqual(r.settings, { 'editor.tabSize': 4 });
  assert.deepEqual(r.skipped, []);
});

test('parseWorkspaceText lê .code-workspace (uri file:// e ssh-remote, comentários)', () => {
  const abs = path.resolve('/srv/app');
  const txt = `{
    "folders": [
      { "uri": "${pathToFileURL(abs).href}" },
      { "uri": "vscode-remote://ssh-remote+meuhost/home/u/site", "name": "Site" },
      { "uri": "vscode-vfs://github/x/y" }, // não suportado
    ],
  }`;
  const r = wf.parseWorkspaceText(txt, path.join(base, 'x.code-workspace'));
  assert.deepEqual(r.folders, [{ path: abs }, { path: 'ssh://meuhost/home/u/site', name: 'Site' }]);
  assert.equal(r.skipped.length, 1);
});

test('parseWorkspaceText recusa JSON inválido ou sem folders e URIs remotas com ..', () => {
  assert.throws(() => wf.parseWorkspaceText('{', file), /inválido/);
  assert.throws(() => wf.parseWorkspaceText('{"x":1}', file), /folders/);
  const r = wf.parseWorkspaceText(JSON.stringify({ folders: [{ path: 'ssh://h/a/../etc' }] }), file);
  assert.deepEqual(r.folders, []);
  assert.equal(r.skipped.length, 1);
});

test('serializeWorkspace grava relativo quando dá e remoto como URI', () => {
  const text = wf.serializeWorkspace({
    folders: [{ path: path.join(base, 'api') }, { path: path.resolve(base, '../web'), name: 'Frontend' }, { path: base }, { path: 'ssh://h/srv' }],
    settings: { a: 1 },
  }, file);
  const data = JSON.parse(text);
  assert.deepEqual(data.folders, [{ path: 'api' }, { path: '../web', name: 'Frontend' }, { path: '.' }, { path: 'ssh://h/srv' }]);
  assert.deepEqual(data.settings, { a: 1 });
  // ida e volta
  assert.deepEqual(wf.parseWorkspaceText(text, file).folders.map((f) => f.path),
    [path.join(base, 'api'), path.resolve(base, '../web'), base, 'ssh://h/srv']);
});

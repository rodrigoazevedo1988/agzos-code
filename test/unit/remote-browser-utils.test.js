const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/remote-browser-utils.js')).href);

test('splitBrowseInput: pasta digitada e filtro (parte após a última "/")', async () => {
  const { splitBrowseInput } = await load();
  assert.deepEqual(splitBrowseInput('/home/ana/'), { dir: '/home/ana', filter: '' });
  assert.deepEqual(splitBrowseInput('/home/ana/pro'), { dir: '/home/ana', filter: 'pro' });
  assert.deepEqual(splitBrowseInput('/'), { dir: '/', filter: '' });
  assert.deepEqual(splitBrowseInput('/va'), { dir: '/', filter: 'va' });
  assert.deepEqual(splitBrowseInput('proj'), { dir: '', filter: 'proj' });
  assert.deepEqual(splitBrowseInput('~/a/b'), { dir: '~/a', filter: 'b' });
});

test('resolveBrowsePath: absoluto, ~, ~/…, relativo e ".."', async () => {
  const { resolveBrowsePath } = await load();
  const ctx = { cwd: '/home/ana/proj', home: '/home/ana' };
  assert.equal(resolveBrowsePath('/var/www', ctx), '/var/www');
  assert.equal(resolveBrowsePath('/var/www/', ctx), '/var/www');
  assert.equal(resolveBrowsePath('~', ctx), '/home/ana');
  assert.equal(resolveBrowsePath('~/sites/a', ctx), '/home/ana/sites/a');
  assert.equal(resolveBrowsePath('src', ctx), '/home/ana/proj/src');
  assert.equal(resolveBrowsePath('..', ctx), '/home/ana');
  assert.equal(resolveBrowsePath('/a/./b/../c', ctx), '/a/c');
  assert.equal(resolveBrowsePath('/../..', ctx), '/');
  assert.equal(resolveBrowsePath('  ', ctx), null);
  assert.equal(resolveBrowsePath('~outro', ctx), null);
  // Sem home conhecida, "~" fica para o main resolver.
  assert.equal(resolveBrowsePath('~/x', { cwd: '/' }), '~/x');
});

test('filterDirs: começa-com primeiro, depois contém; sem diferenciar maiúsculas', async () => {
  const { filterDirs } = await load();
  const dirs = ['www', 'Projetos', 'backup-www', 'logs'].map((name) => ({ name, path: `/x/${name}` }));
  assert.deepEqual(filterDirs(dirs, '').map((d) => d.name), ['www', 'Projetos', 'backup-www', 'logs']);
  assert.deepEqual(filterDirs(dirs, 'ww').map((d) => d.name), ['www', 'backup-www']);
  assert.deepEqual(filterDirs(dirs, 'PRO').map((d) => d.name), ['Projetos']);
  assert.deepEqual(filterDirs(dirs, 'zzz'), []);
});

test('recentsForHost: só pastas recentes daquele host, com caminho e nome', async () => {
  const { recentsForHost } = await load();
  const list = ['/local/a', 'ssh://prod/var/www', 'ssh://web/srv', 'ssh://prod/', 'ssh://prod/home/u/app'];
  assert.deepEqual(recentsForHost(list, 'prod'), [
    { uri: 'ssh://prod/var/www', path: '/var/www', name: 'www' },
    { uri: 'ssh://prod/', path: '/', name: '/' },
    { uri: 'ssh://prod/home/u/app', path: '/home/u/app', name: 'app' },
  ]);
  assert.deepEqual(recentsForHost(null, 'prod'), []);
});

test('browseError: SFTP ausente, permissão negada, pasta inexistente e conexão perdida', async () => {
  const { browseError } = await load();
  const sftp = browseError({ code: 'SFTP_FAILED', error: 'SFTP indisponível em prod: Unable to start subsystem: sftp' }, { host: 'prod', path: '/x' });
  assert.equal(sftp.kind, 'sftp');
  assert.match(sftp.message, /não oferece SFTP/);
  assert.match(sftp.message, /subsystem request failed/);
  assert.equal(browseError({ error: 'subsystem request failed on channel 0' }, { host: 'h' }).kind, 'sftp');
  const perm = browseError({ code: 'PERMISSION_DENIED', error: 'Permission denied' }, { host: 'prod', path: '/root' });
  assert.equal(perm.kind, 'permission');
  assert.equal(perm.message, 'Permissão negada em /root.');
  assert.equal(browseError({ code: 3, error: 'x' }, { path: '/r' }).kind, 'permission');
  const missing = browseError({ code: 'NO_SUCH_FILE', error: 'No such file' }, { path: '/nada' });
  assert.equal(missing.kind, 'missing');
  assert.equal(missing.message, 'Pasta não encontrada: /nada.');
  for (const res of [{ code: 'NOT_CONNECTED' }, { error: 'Not connected' }, { error: 'No response from server' }, { error: 'Sem conexão com este host nesta janela.' }]) {
    const lost = browseError(res, { host: 'prod' });
    assert.equal(lost.kind, 'lost', JSON.stringify(res));
    assert.equal(lost.message, 'Conexão com prod perdida.');
  }
  assert.deepEqual(browseError({ error: 'outro erro' }, { host: 'h' }), { kind: 'other', message: 'outro erro' });
  assert.equal(browseError(null, {}).kind, 'other');
});

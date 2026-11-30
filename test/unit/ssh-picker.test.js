const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/ssh-utils.js')).href);

test('remotePickerItems (janela local): hosts com botão de terminal, depois ações', async () => {
  const { remotePickerItems } = await load();
  const items = remotePickerItems({
    hosts: [
      { host: 'prod', hostName: '10.0.0.5', user: 'deploy', port: 2222 },
      { host: 'web' },
    ],
    hasWsl: false,
  });
  assert.deepEqual(items.map((i) => i.id), ['host:prod', 'host:web', 'connect', 'add', 'config']);
  assert.equal(items[0].label, 'prod');
  assert.equal(items[0].description, 'deploy@10.0.0.5:2222');
  assert.equal(items[1].description, '');
  // Ação principal = abrir pasta; terminal é botão secundário (Ctrl+Enter).
  assert.deepEqual(items[0].buttons, [{ id: 'terminal', icon: 'square-terminal', title: 'Abrir terminal SSH (Ctrl+Enter)' }]);
  assert.equal(items.filter((i) => i.disabled).length, 0);
});

test('remotePickerItems (janela remota): ações do servidor primeiro, depois os hosts', async () => {
  const { remotePickerItems } = await load();
  const items = remotePickerItems({ hosts: [{ host: 'prod' }], remote: { authority: 'prod', label: 'prod' } });
  assert.deepEqual(items.map((i) => i.id), ['remote:open-folder', 'remote:new-terminal', 'remote:disconnect', 'host:prod', 'connect', 'add', 'config']);
  assert.equal(items[0].label, 'Abrir outra pasta neste servidor');
  assert.equal(items[1].label, 'Novo terminal no servidor');
  assert.equal(items[2].label, 'Desconectar');
  assert.match(items[2].description, /prod/);
});

test('remotePickerItems (modo terminal, perfil "SSH…"): hosts sem botão extra, sem ações de pasta', async () => {
  const { remotePickerItems } = await load();
  const items = remotePickerItems({ hosts: [{ host: 'prod' }], mode: 'terminal', remote: { authority: 'prod', label: 'prod' } });
  assert.deepEqual(items.map((i) => i.id), ['host:prod', 'connect', 'add', 'config']);
  assert.equal(items[0].buttons, undefined);
  assert.match(items.find((i) => i.id === 'connect').description, /terminal/);
});

test('remotePickerItems: WSL só quando o perfil existe', async () => {
  const { remotePickerItems } = await load();
  assert.ok(remotePickerItems({ hosts: [], hasWsl: true }).some((i) => i.id === 'wsl'));
  assert.ok(!remotePickerItems({ hosts: [], hasWsl: false }).some((i) => i.id === 'wsl'));
});

test('hostDescription: combina User/HostName/Port', async () => {
  const { hostDescription } = await load();
  assert.equal(hostDescription({ host: 'a', hostName: 'h' }), 'h');
  assert.equal(hostDescription({ host: 'a', user: 'u' }), 'u@a');
  assert.equal(hostDescription({ host: 'a', port: 2 }), 'a:2');
  assert.equal(hostDescription({ host: 'a' }), '');
});

test('suggestAlias: apelido a partir do alvo', async () => {
  const { suggestAlias } = await load();
  assert.equal(suggestAlias({ host: 'srv.example.com' }), 'srv');
  assert.equal(suggestAlias({ host: '10.0.0.5' }), '10.0.0.5');
  assert.equal(suggestAlias({ host: '::1' }), 'ipv6-host');
});

test('remoteStatus: destaque só com sessão SSH ativa e viva', async () => {
  const { remoteStatus } = await load();
  assert.deepEqual(remoteStatus(null), { connected: false, label: '', title: 'Abrir uma conexão remota' });
  assert.deepEqual(remoteStatus({ ssh: { alias: 'prod' }, exited: false }),
    { connected: true, label: 'SSH: prod', title: 'Conectado a prod via SSH (terminal ativo)' });
  assert.equal(remoteStatus({ ssh: { host: 'h' }, exited: true }).connected, false);
  assert.equal(remoteStatus({ ssh: null }).connected, false);
  // Pasta remota aberta tem prioridade sobre o terminal.
  assert.deepEqual(remoteStatus(null, 'srv'), { connected: true, label: 'SSH: srv', title: 'Pasta remota em srv via SSH' });
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../src/renderer/scripts/debug-model.js')).href);
const { parseJsonc } = require('../../src/main/debug/jsonc');
const { parseLaunchFile } = require('../../src/main/debug/launch-config');

test('debug-model: alternar, condicional, habilitar/desabilitar e remover todos', async () => {
  const m = await load();
  const changes = [];
  const s = m.createBreakpointStore({ onChange: (l) => changes.push(l.length) });
  const a = s.toggle('/w/a.js', 3);
  assert.equal(a.line, 3);
  assert.equal(s.toggle('/w/a.js', 3), null);
  assert.deepEqual(s.all(), []);
  s.toggle('/w/a.js', 10);
  const c = s.set('/w/a.js', 4, { condition: 'x > 1', hitCondition: '2' });
  s.set('/w/b.js', 1, { logMessage: 'oi {x}' });
  assert.equal(m.breakpointKind(c), 'conditional');
  assert.equal(m.breakpointKind(s.at('/w/b.js', 1)), 'log');
  assert.equal(m.describeBreakpoint(c), 'se x > 1 · acertos 2');
  assert.deepEqual(s.forFile('/w/a.js').map((b) => b.line), [4, 10]);
  s.setEnabledAll(false);
  assert.ok(s.all().every((b) => !b.enabled));
  s.setEnabled(c.id, true);
  assert.equal(s.get(c.id).enabled, true);
  assert.deepEqual(Object.keys(s.forSession()), ['/w/a.js', '/w/b.js']);
  s.moveLines('/w/a.js', [{ id: c.id, line: 10 }]);
  assert.equal(s.forFile('/w/a.js').length, 1, 'pontos na mesma linha se unem');
  s.removeAll();
  assert.deepEqual(s.all(), []);
  assert.ok(changes.length >= 8);
  const win = m.createBreakpointStore({ platform: 'win32' });
  win.toggle('C:\\A.js', 1);
  assert.equal(win.toggle('c:\\a.js', 1), null);
});

test('debug-model: launch.json novo e inserção preservando comentários', async () => {
  const m = await load();
  const fresh = m.launchFileContent();
  const parsed = parseLaunchFile(fresh);
  assert.equal(parsed.error, null);
  assert.equal(parsed.configurations[0].program, '${file}');
  assert.match(fresh, /^\{\n {2}\/\/ Configurações de depuração/);

  const existing = '{\n  // meu comentário [ ]\n  "version": "0.2.0",\n  "configurations": [\n    { "type": "node", "name": "a ]", "request": "launch", "program": "x.js" } // fim\n  ]\n}\n';
  const tpl = m.LAUNCH_TEMPLATES.find((t) => t.id === 'node-attach').config;
  const { text, line } = m.insertConfiguration(existing, tpl);
  assert.match(text, /meu comentário/);
  const cfgs = parseJsonc(text).configurations;
  assert.deepEqual(cfgs.map((c) => c.name), ['a ]', 'Anexar (porta 9229)']);
  assert.equal(text.split('\n')[line - 1].trim(), '{');

  const empty = m.insertConfiguration('{ "configurations": [] }', tpl);
  assert.deepEqual(parseJsonc(empty.text).configurations.map((c) => c.request), ['attach']);
  const trailing = m.insertConfiguration('{ "configurations": [ { "name": "x" }, ] }', tpl);
  assert.equal(parseJsonc(trailing.text).configurations.length, 2);
  const none = m.insertConfiguration('', tpl);
  assert.equal(parseLaunchFile(none.text).configurations[0].request, 'attach');
  for (const t of m.LAUNCH_TEMPLATES) {
    assert.equal(parseLaunchFile(m.launchFileContent([t.config])).configurations[0].problem, null, t.id);
  }
});

test('debug-model: atalhos F5/F9/F10/F11 conforme a sessão', async () => {
  const m = await load();
  const k = (key, mods = {}, ctx = {}) => m.parseDebugKey({ key, ...mods }, ctx);
  assert.equal(k('F5'), 'debug.start');
  assert.equal(k('F5', {}, { active: true, paused: true }), 'debug.continue');
  assert.equal(k('F5', {}, { active: true, paused: false }), null);
  assert.equal(k('F5', { ctrlKey: true }), 'debug.runWithoutDebugging');
  assert.equal(k('F5', { shiftKey: true }), null);
  assert.equal(k('F5', { shiftKey: true }, { active: true }), 'debug.stop');
  assert.equal(k('F5', { ctrlKey: true, shiftKey: true }, { active: true }), 'debug.restart');
  assert.equal(k('F9'), 'debug.toggleBreakpoint');
  assert.equal(k('F10'), null);
  assert.equal(k('F10', {}, { active: true, paused: true }), 'debug.stepOver');
  assert.equal(k('F11'), null, 'F11 sem pausa = tela cheia');
  assert.equal(k('F11', {}, { active: true, paused: true }), 'debug.stepInto');
  assert.equal(k('F11', { shiftKey: true }, { active: true, paused: true }), 'debug.stepOut');
  assert.equal(k('F6', {}, { active: true }), 'debug.pause');
  assert.equal(m.pauseReasonLabel('breakpoint'), 'Pausado no ponto de interrupção');
});

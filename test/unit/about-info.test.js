// Sobre o Agzos Code (1.2.5): dados do modal vindos do main.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractChangelogSection, parseMonacoVersion, describeOs, releaseChannel } = require('../../src/main/lib/about-info');

const MD = `# Changelog

## 1.2.5 — 2026-12-03

### Sobre

- Modal novo.

## 1.2.4 — 2026-12-01

### Correções

- macOS: terminal.
`;

test('extractChangelogSection: pega só o trecho da versão, com data', () => {
  const s = extractChangelogSection(MD, '1.2.4');
  assert.equal(s.version, '1.2.4');
  assert.equal(s.date, '2026-12-01');
  assert.match(s.body, /### Correções/);
  assert.doesNotMatch(s.body, /1\.2\.5|Modal novo/);
  const first = extractChangelogSection(MD, '1.2.5');
  assert.match(first.body, /Modal novo/);
  assert.doesNotMatch(first.body, /Correções/);
});

test('extractChangelogSection: versão ausente ou texto inválido dá null', () => {
  assert.equal(extractChangelogSection(MD, '9.9.9'), null);
  assert.equal(extractChangelogSection('', '1.2.4'), null);
  assert.equal(extractChangelogSection(null, '1.2.4'), null);
  // 1.2.4 não pode casar com 1.2.40
  assert.equal(extractChangelogSection('## 1.2.40 — 2027-01-01\n\n- x\n', '1.2.4'), null);
});

test('extractChangelogSection: aceita cabeçalho sem data e com hífen', () => {
  assert.deepEqual(extractChangelogSection('## 2.0.0\n\n- a\n', '2.0.0'), { version: '2.0.0', date: '', body: '- a' });
  assert.equal(extractChangelogSection('## [2.0.0] - 2027-02-02\n\n- a\n', '2.0.0').date, '2027-02-02');
});

test('parseMonacoVersion: lê o cabeçalho do loader.js', () => {
  assert.equal(parseMonacoVersion('/*!---\n * Version: 0.50.0(c321d0fb)\n * Released'), '0.50.0');
  assert.equal(parseMonacoVersion('sem versão'), '');
  assert.equal(parseMonacoVersion(undefined), '');
});

test('describeOs: nome legível por plataforma', () => {
  assert.equal(describeOs({ platform: 'darwin', systemVersion: '14.5', arch: 'arm64' }), 'macOS 14.5 (Apple Silicon)');
  assert.equal(describeOs({ platform: 'darwin', systemVersion: '13.1', arch: 'x64' }), 'macOS 13.1 (Intel)');
  assert.equal(describeOs({ platform: 'win32', systemVersion: '10.0.22631', arch: 'x64' }), 'Windows 11 (build 22631, x64)');
  assert.equal(describeOs({ platform: 'win32', systemVersion: '10.0.19045', arch: 'x64' }), 'Windows 10 (build 19045, x64)');
  assert.equal(describeOs({ platform: 'linux', release: '6.8.0-151-generic', arch: 'x64' }), 'Linux 6.8.0-151-generic (x64)');
  assert.equal(describeOs({ platform: 'freebsd', release: '14.0', arch: 'x64' }), 'freebsd 14.0 (x64)');
});

test('releaseChannel: estável, pré-lançamento ou desenvolvimento', () => {
  assert.equal(releaseChannel({ version: '1.2.5', isPackaged: true }), 'Estável');
  assert.equal(releaseChannel({ version: '1.3.0-beta.1', isPackaged: true }), 'Pré-lançamento');
  assert.equal(releaseChannel({ version: '1.2.5', isPackaged: false }), 'Desenvolvimento');
});

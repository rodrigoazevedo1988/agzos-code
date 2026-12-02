/**
 * Sobre o Agzos Code: funções puras que montam os dados do modal (ipc/app-info.js).
 */

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Trecho do CHANGELOG.md de uma versão: { version, date, body } ou null.
 * Cabeçalhos aceitos: "## 1.2.4 — 2026-12-01", "## [1.2.4] - 2026-12-01", "## 1.2.4".
 */
function extractChangelogSection(markdown, version) {
  if (typeof markdown !== 'string' || !markdown || !version) return null;
  const lines = markdown.split(/\r?\n/);
  const head = new RegExp(`^##\\s+\\[?${escapeRegExp(version)}\\]?(?![\\w.-])\\s*(?:[—–-]\\s*(\\d{4}-\\d{2}-\\d{2}))?`);
  const start = lines.findIndex((l) => head.test(l));
  if (start < 0) return null;
  const date = lines[start].match(head)[1] || '';
  let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
  if (end < 0) end = lines.length;
  return { version: String(version), date, body: lines.slice(start + 1, end).join('\n').trim() };
}

/** Versão do Monaco no cabeçalho do vendor/monaco/vs/loader.js ("Version: 0.50.0(...)"). */
function parseMonacoVersion(text) {
  const m = typeof text === 'string' ? text.match(/Version:\s*(\d+\.\d+\.\d+[\w.-]*?)(?=\(|\s|$)/) : null;
  return m ? m[1] : '';
}

/** Nome legível do sistema: "macOS 14.5 (Apple Silicon)", "Windows 11 (build 22631, x64)", "Linux 6.8.0 (x64)". */
function describeOs({ platform, systemVersion = '', release = '', arch = '' } = {}) {
  if (platform === 'darwin') {
    const chip = arch === 'arm64' ? 'Apple Silicon' : 'Intel';
    return `macOS ${systemVersion || release} (${chip})`;
  }
  if (platform === 'win32') {
    const build = Number(String(systemVersion || release).split('.')[2]) || 0;
    const name = build >= 22000 ? 'Windows 11' : 'Windows 10';
    return build ? `${name} (build ${build}, ${arch})` : `Windows (${arch})`;
  }
  if (platform === 'linux') return `Linux ${release} (${arch})`;
  return `${platform} ${release} (${arch})`;
}

/** Canal do build mostrado no Sobre. */
function releaseChannel({ version = '', isPackaged = false } = {}) {
  if (!isPackaged) return 'Desenvolvimento';
  return String(version).includes('-') ? 'Pré-lançamento' : 'Estável';
}

module.exports = { extractChangelogSection, parseMonacoVersion, describeOs, releaseChannel };

const { test } = require('node:test');
const assert = require('node:assert/strict');
const T = require('../../src/renderer/themes/registry.js');

const { contrast } = T.color;
const LEGACY = ['agzos-dark', 'agzos-light', 'monokai'];
const COLOR_KEYS = ['bg', 'bgSoft', 'bgSoft2', 'bgSoft3', 'panel', 'line', 'line2', 'fg', 'fgDim', 'fgMute',
  'accent', 'accent2', 'accentBg', 'onAccent', 'hover', 'selection', 'shadow', 'shadowLg'];
const SYNTAX_KEYS = ['keyword', 'string', 'number', 'type', 'function', 'comment', 'variable', 'operator'];
const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
const TERM_KEYS = ['background', 'foreground', 'cursor', 'cursorAccent', 'selectionBackground',
  ...ANSI, ...ANSI.map((n) => `bright${n[0].toUpperCase()}${n.slice(1)}`)];
const HEX6 = /^#[0-9A-F]{6}$/i;
const HEX = /^#[0-9A-F]{6}([0-9A-F]{2})?$/i;

test('temas: ≥ 70, ids únicos, temas antigos presentes', () => {
  assert.ok(T.THEMES.length >= 70, `só ${T.THEMES.length} temas`);
  const ids = T.THEMES.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, 'id repetido');
  for (const id of LEGACY) assert.ok(T.isThemeId(id), id);
  assert.equal(T.DEFAULT_THEME, 'agzos-dark');
});

test('temas: toda família tem variante escura e clara', () => {
  const fams = T.families();
  assert.ok(fams.length >= 37, `só ${fams.length} famílias`);
  for (const f of fams) {
    assert.ok(f.dark && T.getTheme(f.dark).mode === 'dark', `${f.id} sem escuro`);
    assert.ok(f.light && T.getTheme(f.light).mode === 'light', `${f.id} sem claro`);
  }
  for (const fid of ['terracota', 'neon', 'roxadao', 'rosinha', 'rosao', 'espacial', 'verde-alien']) {
    const f = fams.find((x) => x.id === fid);
    assert.ok(f, `família ${fid}`);
    assert.equal(f.dark, `${fid}-dark`);
    assert.equal(f.light, `${fid}-light`);
  }
});

test('temas: nome "Claude Code" não aparece na interface', () => {
  for (const t of T.THEMES) {
    assert.doesNotMatch(`${t.label} ${t.familyLabel} ${t.description || ''}`, /claude/i, t.id);
  }
});

test('temas: chaves obrigatórias e cores hex válidas', () => {
  for (const t of T.THEMES) {
    assert.ok(t.label && t.family && t.familyLabel, t.id);
    assert.ok(t.mode === 'dark' || t.mode === 'light', t.id);
    for (const k of COLOR_KEYS) assert.ok(t.colors[k], `${t.id}.colors.${k}`);
    for (const k of COLOR_KEYS.filter((x) => !['accentBg', 'shadow', 'shadowLg'].includes(x))) {
      assert.match(t.colors[k], HEX6, `${t.id}.colors.${k}=${t.colors[k]}`);
    }
    for (const k of SYNTAX_KEYS) assert.match(t.syntax[k], HEX6, `${t.id}.syntax.${k}`);
    for (const k of TERM_KEYS) assert.match(t.terminal[k], HEX, `${t.id}.terminal.${k}`);
    for (const k of ['mod', 'add', 'del', 'ren', 'conf', 'info', 'rail']) assert.match(t.status[k], HEX6, `${t.id}.status.${k}`);
  }
});

test('contraste WCAG: texto ≥ 4.5:1, comentários ≥ 3:1, sintaxe ≥ 3:1 em todos os temas', () => {
  for (const t of T.THEMES) {
    const c = t.colors;
    assert.ok(contrast(c.fg, c.bg) >= 4.5, `${t.id}: texto ${contrast(c.fg, c.bg).toFixed(2)}`);
    assert.ok(contrast(c.fg, c.bgSoft) >= 4.5, `${t.id}: texto no painel`);
    assert.ok(contrast(c.fg, c.selection) >= 4.5, `${t.id}: texto na seleção`);
    assert.ok(contrast(t.syntax.comment, c.bg) >= 3, `${t.id}: comentário ${contrast(t.syntax.comment, c.bg).toFixed(2)}`);
    assert.ok(contrast(c.fgMute, c.bg) >= 3, `${t.id}: texto apagado`);
    assert.ok(contrast(t.terminal.foreground, t.terminal.background) >= 4.5, `${t.id}: terminal`);
    for (const k of ['keyword', 'string', 'number', 'type', 'function']) {
      assert.ok(contrast(t.syntax[k], c.bg) >= 3, `${t.id}: ${k}`);
    }
  }
});

test('contraste WCAG: temas novos têm sintaxe ≥ 4.5:1, destaque ≥ 3:1 e texto legível sobre o destaque', () => {
  for (const t of T.THEMES.filter((x) => !LEGACY.includes(x.id))) {
    const c = t.colors;
    for (const k of ['keyword', 'string', 'number', 'type', 'function']) {
      assert.ok(contrast(t.syntax[k], c.bg) >= 4.5, `${t.id}: ${k} ${contrast(t.syntax[k], c.bg).toFixed(2)}`);
    }
    assert.ok(contrast(c.accent, c.bg) >= 3, `${t.id}: destaque`);
    assert.ok(contrast(c.onAccent, c.accent) >= 4.5, `${t.id}: texto sobre o destaque`);
    for (const n of ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan']) {
      assert.ok(contrast(t.terminal[n], c.bg) >= 4.5, `${t.id}: ansi ${n}`);
    }
  }
});

test('temas antigos mantêm os valores de antes', () => {
  const d = T.getTheme('agzos-dark');
  assert.equal(d.colors.bg, '#0E0E0E');
  assert.equal(d.colors.accent, '#D10A11');
  assert.equal(d.terminal.background, '#0E0E0E');
  assert.equal(T.monacoTheme(d).colors['editor.background'], '#0E0E0E');
  const l = T.getTheme('agzos-light');
  assert.equal(l.colors.bg, '#FFFFFF');
  assert.equal(T.monacoTheme(l).base, 'vs');
  const m = T.getTheme('monokai');
  assert.equal(m.colors.bg, '#272822');
  assert.equal(m.terminal.red, '#F92672');
});

test('cssVars: gera todas as variáveis que o CSS usa', () => {
  const vars = T.cssVars(T.getTheme('neon-dark'));
  for (const v of ['--bg', '--bg-soft', '--bg-soft2', '--bg-soft3', '--bg-panel', '--line', '--line-2', '--fg', '--fg-dim',
    '--fg-mute', '--accent', '--accent-2', '--accent-bg', '--on-accent', '--hover', '--selected', '--shadow', '--shadow-lg',
    '--git-mod', '--git-new', '--git-del', '--git-ren', '--git-conf', '--git-rail', '--ev-danger', '--ev-warn', '--ev-info',
    '--ag-add', '--ag-del', '--ag-add-bg', '--ag-del-bg']) {
    assert.ok(vars[v], v);
  }
  assert.equal(vars['--bg'], '#0B0B14');
  assert.equal(T.cssVars(T.getTheme('agzos-dark'))['--accent-bg'], 'rgba(209, 10, 17, 0.12)');
  const css = T.cssText(T.getTheme('agzos-light'));
  assert.match(css, /^body \{/);
  assert.match(css, /--bg: #FFFFFF;/);
});

test('monacoTheme: base pelo modo, regras de sintaxe e cores do editor', () => {
  const t = T.getTheme('rosao-light');
  const m = T.monacoTheme(t);
  assert.equal(m.base, 'vs');
  assert.equal(m.colors['editor.background'], t.colors.bg);
  const kw = m.rules.find((r) => r.token === 'keyword');
  assert.equal(`#${kw.foreground}`, t.syntax.keyword);
  assert.equal(T.monacoTheme(T.getTheme('neon-dark')).base, 'vs-dark');
});

test('família: alterna claro/escuro e escolhe a variante pelo modo', () => {
  assert.equal(T.toggleMode('neon-dark'), 'neon-light');
  assert.equal(T.toggleMode('neon-light'), 'neon-dark');
  assert.equal(T.toggleMode('agzos-dark'), 'agzos-light');
  assert.equal(T.toggleMode('monokai'), 'monokai-light');
  assert.equal(T.variantFor('espacial', 'light'), 'espacial-light');
  assert.equal(T.variantFor('nao-existe', 'dark'), 'agzos-dark');
  assert.equal(T.familyOf('agzos-light').id, 'agzos');
});

test('destaque personalizado: normaliza, troca o destaque e mantém contraste', () => {
  assert.equal(T.normalizeAccent('#abc'), '#AABBCC');
  assert.equal(T.normalizeAccent('12ab34'), '#12AB34');
  assert.equal(T.normalizeAccent('vermelho'), '');
  assert.equal(T.normalizeAccent(''), '');
  const base = T.getTheme('agzos-dark');
  const t = T.withAccent(base, '#202020'); // escuro demais sobre fundo escuro
  assert.ok(contrast(t.colors.accent, t.colors.bg) >= 3);
  assert.ok(contrast(t.colors.onAccent, t.colors.accent) >= 4.5);
  assert.equal(t.terminal.cursor, t.colors.accent);
  assert.equal(T.monacoTheme(t).colors['editorCursor.foreground'], t.colors.accent);
  assert.equal(base.colors.accent, '#D10A11', 'não altera o registro');
  assert.equal(T.withAccent(base, ''), base);
  const light = T.withAccent(T.getTheme('agzos-light'), '#FFFF00');
  assert.ok(contrast(light.colors.accent, light.colors.bg) >= 3);
});

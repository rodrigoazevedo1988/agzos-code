/**
 * Registro de temas do Agzos Code (1.2.1).
 *
 * Um tema é só dados: { id, label, family, familyLabel, mode, colors, syntax, terminal, status }.
 * A partir dele saem as variáveis CSS (cssVars), o tema do Monaco (monacoTheme) e
 * o tema do xterm (o próprio `terminal`).
 *
 * Script clássico (sem import/export) para servir aos dois lados:
 *  - renderer: <script src="themes/registry.js"> → window.AgzosThemes
 *  - main/testes: require('…/registry.js') → module.exports
 *
 * Famílias novas são descritas por poucas sementes (fundo, texto, destaque e
 * matizes da sintaxe); o resto é derivado com contraste mínimo garantido:
 * texto ≥ 4.5:1, sintaxe ≥ 4.5:1, comentários ≥ 3:1, destaque ≥ 3:1.
 * Os temas antigos (agzos-dark, agzos-light, monokai) trazem os valores exatos.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AgzosThemes = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';

  /* ------------------------------------------------------------ cores */
  const HEX = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i;

  function parseHex(hex) {
    let h = String(hex || '').trim().replace(/^#/, '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function toHex([r, g, b]) {
    const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
  }

  /** Mistura a → b (t = 0 é a, t = 1 é b). */
  function mix(a, b, t) {
    const x = parseHex(a);
    const y = parseHex(b);
    return toHex(x.map((v, i) => v + (y[i] - v) * t));
  }

  function hsl(h, s, l) {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return toHex([f(0) * 255, f(8) * 255, f(4) * 255]);
  }

  function luminance(hex) {
    const rgb = parseHex(hex).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }

  /** Razão de contraste WCAG 2.x entre duas cores opacas. */
  function contrast(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  /** Clareia (fundo escuro) ou escurece (fundo claro) `color` até atingir `min` contra `bg`. */
  function ensureContrast(color, bg, min) {
    if (contrast(color, bg) >= min) return toHex(parseHex(color));
    const target = luminance(bg) < 0.5 ? '#FFFFFF' : '#000000';
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (contrast(mix(color, target, mid), bg) >= min) hi = mid; else lo = mid;
    }
    return mix(color, target, hi);
  }

  function rgba(hex, alpha) {
    const [r, g, b] = parseHex(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function alphaHex(hex, alpha) {
    return `${toHex(parseHex(hex))}${Math.round(alpha * 255).toString(16).padStart(2, '0').toUpperCase()}`;
  }

  /** Texto sobre o destaque: branco ou quase preto, o que contrastar mais. */
  function onColor(bg) {
    return contrast('#FFFFFF', bg) >= contrast('#111111', bg) ? '#FFFFFF' : '#111111';
  }

  /**
   * Destaque usável: ≥ 3:1 contra o fundo e texto (branco ou quase preto) ≥ 4.5:1 sobre ele.
   * Tema claro escurece o destaque; tema escuro o clareia.
   */
  function fitAccent(color, bg) {
    let a = ensureContrast(color, bg, 3);
    if (contrast(onColor(a), a) >= 4.5) return a;
    const dark = luminance(bg) < 0.5;
    const text = dark ? '#111111' : '#FFFFFF';
    a = ensureContrast(a, text, 4.5);
    return a;
  }

  /* ------------------------------------------------------------ derivação */
  const ANSI_HUES = { red: [0, 72], green: [125, 50], yellow: [44, 78], blue: [215, 78], magenta: [292, 58], cyan: [186, 62] };

  /** Paleta completa a partir das sementes de uma variante. */
  function deriveColors(seed, mode) {
    const dark = mode === 'dark';
    const { bg, fg } = seed;
    const step = (t) => mix(bg, fg, t);
    const accent = fitAccent(seed.accent, bg);
    const bgSoft = seed.bgSoft || step(dark ? 0.045 : 0.04);
    const bgSoft2 = step(dark ? 0.075 : 0.075);
    const bgSoft3 = step(dark ? 0.11 : 0.11);
    let selFrac = 0.2;
    let selected = mix(bgSoft2, accent, selFrac);
    while (contrast(fg, selected) < 4.5 && selFrac > 0.02) { selFrac -= 0.02; selected = mix(bgSoft2, accent, selFrac); }
    return {
      bg,
      bgSoft,
      bgSoft2,
      bgSoft3,
      panel: bgSoft,
      line: step(dark ? 0.14 : 0.15),
      line2: step(dark ? 0.2 : 0.22),
      fg,
      fgDim: ensureContrast(mix(fg, bg, 0.22), bgSoft, 6),
      fgMute: ensureContrast(mix(fg, bg, 0.45), bgSoft, 3.6),
      accent,
      accent2: ensureContrast(dark ? mix(accent, '#FFFFFF', 0.22) : mix(accent, '#000000', 0.18), bg, 3),
      accentBg: rgba(accent, dark ? 0.14 : 0.09),
      onAccent: onColor(accent),
      hover: bgSoft3,
      selection: selected,
      shadow: dark ? '0 6px 20px rgba(0,0,0,0.4)' : '0 4px 12px rgba(0,0,0,0.1)',
      shadowLg: dark ? '0 20px 50px rgba(0,0,0,0.55)' : '0 20px 50px rgba(0,0,0,0.18)',
    };
  }

  function deriveSyntax(seed, mode, colors) {
    const dark = mode === 'dark';
    const { bg, fg } = colors;
    const [hk, hs, hn, ht, hf] = seed.hues;
    const sat = seed.sat ?? 60;
    const L = dark ? 72 : 36;
    const tok = (h, dl = 0) => ensureContrast(hsl(h, sat, L + dl), bg, 4.5);
    const s = {
      keyword: tok(hk),
      string: tok(hs, dark ? 0 : -2),
      number: tok(hn, dark ? 2 : 0),
      type: tok(ht),
      function: tok(hf, dark ? 4 : -2),
      comment: ensureContrast(mix(mix(fg, bg, 0.5), colors.accent, 0.12), bg, 3.4),
      variable: fg,
      operator: colors.fgDim,
    };
    return { ...s, ...(seed.syntax || {}) };
  }

  function deriveTerminal(seed, mode, colors) {
    const dark = mode === 'dark';
    const { bg, fg, accent } = colors;
    const out = {
      background: bg,
      foreground: fg,
      cursor: accent,
      cursorAccent: bg,
      selectionBackground: alphaHex(accent, dark ? 0.27 : 0.16),
    };
    for (const [name, [h, s]] of Object.entries(ANSI_HUES)) {
      const base = mix(hsl(h, s, dark ? 64 : 38), accent, 0.12);
      out[name] = ensureContrast(base, bg, 4.5);
      const bright = mix(base, dark ? '#FFFFFF' : '#000000', dark ? 0.22 : 0.12);
      out[`bright${name[0].toUpperCase()}${name.slice(1)}`] = ensureContrast(bright, bg, 4.5);
    }
    if (dark) {
      out.black = mix(bg, '#000000', 0.4);
      out.brightBlack = ensureContrast(mix(fg, bg, 0.55), bg, 3);
      out.white = colors.fgDim;
      out.brightWhite = ensureContrast(mix(fg, '#FFFFFF', 0.5), bg, 4.5);
    } else {
      out.black = fg;
      out.brightBlack = ensureContrast(mix(fg, bg, 0.4), bg, 4.5);
      out.white = ensureContrast(mix(fg, bg, 0.5), bg, 3);
      out.brightWhite = ensureContrast(mix(fg, bg, 0.25), bg, 4.5);
    }
    return out;
  }

  function deriveStatus(terminal, colors) {
    return {
      mod: terminal.yellow,
      add: terminal.green,
      del: terminal.red,
      ren: terminal.blue,
      conf: terminal.magenta,
      info: terminal.blue,
      rail: colors.line2,
    };
  }

  /* ------------------------------------------------------------ temas antigos (valores exatos) */
  const LEGACY = [
    {
      id: 'agzos-dark', label: 'Agzos Escuro', family: 'agzos', familyLabel: 'Agzos', mode: 'dark',
      description: 'Preto + vermelho, a cara Agzos',
      colors: {
        bg: '#0E0E0E', bgSoft: '#181818', bgSoft2: '#202020', bgSoft3: '#2A2A2A', panel: '#181818',
        line: '#2E2E2E', line2: '#3A3A3A', fg: '#E8E8E8', fgDim: '#B0B0B0', fgMute: '#7A7A7A',
        accent: '#D10A11', accent2: '#FF3B42', accentBg: 'rgba(209, 10, 17, 0.12)', onAccent: '#FFFFFF',
        hover: '#2A2A2A', selection: '#37373D',
        shadow: '0 6px 20px rgba(0,0,0,0.4)', shadowLg: '0 20px 50px rgba(0,0,0,0.55)',
      },
      syntax: {
        keyword: '#D10A11', string: '#9ECE6A', number: '#FF9E64', type: '#7DCFFF', function: '#7AA2F7',
        comment: '#6A6A6A', variable: '#E8E8E8', operator: '#B0B0B0',
      },
      terminal: {
        background: '#0E0E0E', foreground: '#E8E8E8', cursor: '#D10A11', cursorAccent: '#0E0E0E',
        selectionBackground: '#D10A1144',
        black: '#000000', red: '#D10A11', green: '#9ECE6A', yellow: '#E0AF68',
        blue: '#7AA2F7', magenta: '#BB9AF7', cyan: '#7DCFFF', white: '#E8E8E8',
        brightBlack: '#6A6A6A', brightRed: '#FF3B42', brightGreen: '#B9E08A', brightYellow: '#F0C98A',
        brightBlue: '#9AB8FF', brightMagenta: '#D0B8FF', brightCyan: '#A6E1FF', brightWhite: '#FFFFFF',
      },
      status: { mod: '#E2B341', add: '#4CC38A', del: '#FF5A5F', ren: '#6CB6FF', conf: '#F778BA', info: '#6CB6FF', rail: '#3A3A3A' },
      agent: { add: '#3FB950', del: '#F85149', addBg: 'rgba(63, 185, 80, 0.13)', delBg: 'rgba(248, 81, 73, 0.13)' },
      monaco: {
        rules: [
          { token: 'comment', foreground: '6A6A6A', fontStyle: 'italic' },
          { token: 'keyword', foreground: 'D10A11' },
          { token: 'string', foreground: '9ECE6A' },
          { token: 'number', foreground: 'FF9E64' },
          { token: 'type', foreground: '7DCFFF' },
          { token: 'function', foreground: '7AA2F7' },
        ],
        colors: {
          'editor.background': '#0E0E0E',
          'editor.foreground': '#E8E8E8',
          'editorLineNumber.foreground': '#5A5A5A',
          'editorLineNumber.activeForeground': '#D10A11',
          'editor.selectionBackground': '#D10A1133',
          'editor.lineHighlightBackground': '#181818',
          'editorCursor.foreground': '#D10A11',
          'editorIndentGuide.background1': '#1F1F1F',
          'editorBracketMatch.background': '#2A2A2A',
          'editorWidget.background': '#181818',
          'editorWidget.border': '#2E2E2E',
          'editorSuggestWidget.background': '#181818',
          'editorSuggestWidget.border': '#2E2E2E',
          'editorSuggestWidget.selectedBackground': '#D10A11',
          'scrollbarSlider.background': '#2E2E2E80',
          'scrollbarSlider.hoverBackground': '#3A3A3A',
          'scrollbarSlider.activeBackground': '#D10A11',
        },
      },
    },
    {
      id: 'agzos-light', label: 'Agzos Claro', family: 'agzos', familyLabel: 'Agzos', mode: 'light',
      description: 'Fundo branco, mesmo DNA',
      colors: {
        bg: '#FFFFFF', bgSoft: '#F5F5F5', bgSoft2: '#EAEAEA', bgSoft3: '#E0E0E0', panel: '#F5F5F5',
        line: '#DADADA', line2: '#C8C8C8', fg: '#1A1A1A', fgDim: '#4A4A4A', fgMute: '#888888',
        accent: '#D10A11', accent2: '#B00007', accentBg: 'rgba(209, 10, 17, 0.08)', onAccent: '#FFFFFF',
        hover: '#EFEFEF', selection: '#D6D6E0',
        shadow: '0 4px 12px rgba(0,0,0,0.1)', shadowLg: '0 20px 50px rgba(0,0,0,0.18)',
      },
      syntax: {
        keyword: '#D10A11', string: '#2E7D32', number: '#098658', type: '#267F99', function: '#795E26',
        comment: '#888888', variable: '#1A1A1A', operator: '#4A4A4A',
      },
      terminal: {
        background: '#FFFFFF', foreground: '#1A1A1A', cursor: '#D10A11', cursorAccent: '#FFFFFF',
        selectionBackground: '#D10A1129',
        black: '#1A1A1A', red: '#C4060D', green: '#2E7D32', yellow: '#946200',
        blue: '#1F5FBF', magenta: '#8E3FAF', cyan: '#00798A', white: '#8A8A8A',
        brightBlack: '#5E5E5E', brightRed: '#E0161D', brightGreen: '#3C9A41', brightYellow: '#B07A00',
        brightBlue: '#2F74DB', brightMagenta: '#A552C9', brightCyan: '#0B8FA3', brightWhite: '#3A3A3A',
      },
      status: { mod: '#9A6700', add: '#1A7F37', del: '#C4141B', ren: '#0969DA', conf: '#BF3989', info: '#0969DA', rail: '#D0D0D0' },
      agent: { add: '#1A7F37', del: '#CF222E', addBg: 'rgba(26, 127, 55, 0.10)', delBg: 'rgba(207, 34, 46, 0.09)' },
      monaco: {
        rules: [
          { token: 'comment', foreground: '888888', fontStyle: 'italic' },
          { token: 'keyword', foreground: 'D10A11' },
          { token: 'string', foreground: '2E7D32' },
        ],
        colors: {
          'editor.background': '#FFFFFF',
          'editor.foreground': '#1A1A1A',
          'editorLineNumber.foreground': '#999999',
          'editorLineNumber.activeForeground': '#D10A11',
          'editorCursor.foreground': '#D10A11',
          'editor.selectionBackground': '#D10A1122',
        },
      },
    },
    {
      id: 'monokai', label: 'Monokai', family: 'monokai', familyLabel: 'Monokai', mode: 'dark',
      description: 'Clássico, alto contraste',
      colors: {
        bg: '#272822', bgSoft: '#1E1F1C', bgSoft2: '#232421', bgSoft3: '#2D2E29', panel: '#1E1F1C',
        line: '#3E3D32', line2: '#4A493B', fg: '#F8F8F2', fgDim: '#C0C0B0', fgMute: '#75715E',
        accent: '#D10A11', accent2: '#FF3B42', accentBg: 'rgba(209, 10, 17, 0.15)', onAccent: '#FFFFFF',
        hover: '#2D2E29', selection: '#3E3D32',
        shadow: '0 6px 20px rgba(0,0,0,0.4)', shadowLg: '0 20px 50px rgba(0,0,0,0.55)',
      },
      syntax: {
        keyword: '#F92672', string: '#E6DB74', number: '#AE81FF', type: '#66D9EF', function: '#A6E22E',
        comment: '#8F8B76', variable: '#F8F8F2', operator: '#C0C0B0',
      },
      terminal: {
        background: '#272822', foreground: '#F8F8F2', cursor: '#D10A11', cursorAccent: '#272822',
        selectionBackground: '#D10A1140',
        black: '#272822', red: '#F92672', green: '#A6E22E', yellow: '#E6DB74',
        blue: '#66D9EF', magenta: '#AE81FF', cyan: '#A1EFE4', white: '#F8F8F2',
        brightBlack: '#75715E', brightRed: '#FF4F8B', brightGreen: '#BEF05A', brightYellow: '#F2EA9A',
        brightBlue: '#8BE6F7', brightMagenta: '#C6A5FF', brightCyan: '#C1F6EE', brightWhite: '#FFFFFF',
      },
      status: { mod: '#E6DB74', add: '#A6E22E', del: '#F92672', ren: '#66D9EF', conf: '#FD971F', info: '#66D9EF', rail: '#4A493B' },
      agent: { add: '#A6E22E', del: '#F92672', addBg: 'rgba(166, 226, 46, 0.12)', delBg: 'rgba(249, 38, 114, 0.13)' },
    },
  ];

  /* ------------------------------------------------------------ famílias novas (sementes) */
  // [id, rótulo, descrição, matizes [keyword, string, number, type, function], saturação,
  //  escuro {bg, fg, accent}, claro {bg, fg, accent}]
  const FAMILIES = [
    ['monokai', 'Monokai', 'Clássico, alto contraste', [335, 55, 260, 190, 80], 70,
      null, { bg: '#FAF8F0', fg: '#2A2A22', accent: '#D10A11' }],
    ['terracota', 'Terracota', 'Laranja-argila sobre grafite ou creme', [16, 88, 38, 175, 220], 55,
      { bg: '#262421', fg: '#ECE5DA', accent: '#D97A54' }, { bg: '#F7F2EA', fg: '#2B2620', accent: '#B4552F' }],
    ['neon', 'Neon', 'Magenta e ciano elétricos', [312, 150, 55, 186, 200], 95,
      { bg: '#0B0B14', fg: '#F0F0FF', accent: '#FF2BD6' }, { bg: '#FAFAFF', fg: '#14142B', accent: '#C2009E' }],
    ['roxadao', 'Roxadão', 'Roxo profundo, sem medo', [276, 145, 30, 200, 300], 72,
      { bg: '#1A1029', fg: '#EEE6FF', accent: '#A855F7' }, { bg: '#F7F2FF', fg: '#2A1745', accent: '#7C2BD9' }],
    ['rosinha', 'Rosinha', 'Rosa suave e acolhedor', [330, 160, 20, 200, 290], 60,
      { bg: '#241A20', fg: '#F8E9F0', accent: '#F4A3C4' }, { bg: '#FFF5F9', fg: '#3A2530', accent: '#C24D82' }],
    ['rosao', 'Rosão', 'Pink intenso, energia total', [330, 48, 15, 190, 300], 85,
      { bg: '#1F0F18', fg: '#FFE8F3', accent: '#FF3E9A' }, { bg: '#FFF0F6', fg: '#3B0D24', accent: '#D3156E' }],
    ['espacial', 'Espacial', 'Azul-noite com brilho de nebulosa', [255, 170, 40, 195, 222], 70,
      { bg: '#0A0E1F', fg: '#E2E8FF', accent: '#6C8CFF' }, { bg: '#F2F5FF', fg: '#121A3A', accent: '#3D5BD9' }],
    ['verde-alien', 'Verde Alien', 'Verde fosforescente de outro planeta', [100, 165, 70, 180, 132], 80,
      { bg: '#0C140E', fg: '#DFFFE4', accent: '#7CFF4F' }, { bg: '#F3FFF2', fg: '#14301A', accent: '#2E8A12' }],
    ['oceano', 'Oceano', 'Azul-petróleo das águas fundas', [195, 160, 30, 215, 180], 60,
      { bg: '#0B1C26', fg: '#DCEFF7', accent: '#2BB3D9' }, { bg: '#F0F8FB', fg: '#0F2E3D', accent: '#0A7AA0' }],
    ['floresta', 'Floresta', 'Verde-musgo e madeira', [110, 80, 30, 160, 140], 45,
      { bg: '#121A14', fg: '#E1EADB', accent: '#5FAE5B' }, { bg: '#F4F7EF', fg: '#1F2B1C', accent: '#3C7A35' }],
    ['cafe', 'Café', 'Marrom torrado com creme', [25, 85, 40, 190, 12], 45,
      { bg: '#1E1714', fg: '#EADFD5', accent: '#C98B5E' }, { bg: '#F8F1EA', fg: '#2E2219', accent: '#8A5530' }],
    ['grafite', 'Grafite', 'Cinza neutro e discreto', [215, 120, 35, 190, 260], 30,
      { bg: '#1C1D1F', fg: '#E3E4E6', accent: '#8FA3BF' }, { bg: '#F4F5F6', fg: '#222326', accent: '#4F6684' }],
    ['artico', 'Ártico', 'Gelo azulado e luz fria', [200, 170, 30, 230, 190], 55,
      { bg: '#0F1A22', fg: '#E6F2F7', accent: '#7FD3F0' }, { bg: '#F5FAFC', fg: '#16303D', accent: '#1D7EA6' }],
    ['por-do-sol', 'Pôr do Sol', 'Laranja e púrpura do fim de tarde', [15, 45, 340, 280, 30], 75,
      { bg: '#1F1420', fg: '#FBE6D9', accent: '#FF8A4C' }, { bg: '#FFF4EC', fg: '#3A1F1A', accent: '#D2541D' }],
    ['aurora', 'Aurora', 'Verde e violeta do céu polar', [150, 280, 40, 190, 260], 65,
      { bg: '#0D1420', fg: '#E3F1EC', accent: '#4ADE9B' }, { bg: '#F2F8F6', fg: '#13261F', accent: '#148055' }],
    ['cereja', 'Cereja', 'Vermelho-cereja maduro', [350, 130, 30, 200, 330], 70,
      { bg: '#1E0F12', fg: '#F7E3E6', accent: '#E8364F' }, { bg: '#FFF4F5', fg: '#3A1219', accent: '#C21F38' }],
    ['lavanda', 'Lavanda', 'Lilás calmo e floral', [265, 150, 25, 200, 290], 45,
      { bg: '#1D1A26', fg: '#ECE8F5', accent: '#B9A3F0' }, { bg: '#F8F6FC', fg: '#2B2640', accent: '#6B4FC0' }],
    ['menta', 'Menta', 'Verde-água refrescante', [160, 95, 30, 200, 175], 55,
      { bg: '#10201C', fg: '#DEF5EE', accent: '#4FE3B5' }, { bg: '#F1FBF7', fg: '#123229', accent: '#0F8C68' }],
    ['areia', 'Areia', 'Bege de praia e sol baixo', [40, 90, 20, 190, 30], 40,
      { bg: '#23201A', fg: '#EDE6D6', accent: '#D9B77E' }, { bg: '#FAF6EC', fg: '#34301F', accent: '#8C6A26' }],
    ['vinho', 'Vinho', 'Bordô encorpado', [340, 80, 30, 200, 320], 55,
      { bg: '#1C0E14', fg: '#F2E1E7', accent: '#C24468' }, { bg: '#FBF3F5', fg: '#3A1522', accent: '#962649' }],
    ['cobalto', 'Cobalto', 'Azul-cobalto vibrante', [220, 130, 45, 190, 250], 75,
      { bg: '#0C1530', fg: '#E1E9FF', accent: '#4D8EF7' }, { bg: '#F3F6FF', fg: '#0F1E47', accent: '#1D4ED8' }],
    ['ouro', 'Ouro', 'Dourado sobre preto ou marfim', [45, 100, 25, 200, 35], 70,
      { bg: '#1A160C', fg: '#F3EBD3', accent: '#E5B93A' }, { bg: '#FCF8EC', fg: '#33280C', accent: '#8C6A00' }],
    ['carvao', 'Carvão', 'Preto fosco com brasa', [18, 95, 40, 200, 220], 50,
      { bg: '#121212', fg: '#DADADA', accent: '#FF7849' }, { bg: '#F2F2F2', fg: '#1E1E1E', accent: '#C2461C' }],
    ['pessego', 'Pêssego', 'Laranja-pêssego delicado', [20, 120, 345, 195, 30], 60,
      { bg: '#241B18', fg: '#FCE9DE', accent: '#FFAA80' }, { bg: '#FFF6F0', fg: '#3D2A20', accent: '#C25E2E' }],
    ['sakura', 'Sakura', 'Flor de cerejeira e tinta', [335, 110, 25, 200, 280], 50,
      { bg: '#201A1F', fg: '#F8EEF2', accent: '#F29CB8' }, { bg: '#FFF7FA', fg: '#3A2A31', accent: '#B8497A' }],
    ['cyberpunk', 'Cyberpunk', 'Amarelo, ciano e magenta de neon urbano', [320, 55, 185, 180, 290], 95,
      { bg: '#0E0A1A', fg: '#F2F2FF', accent: '#F7E600' }, { bg: '#FFFDE8', fg: '#1A1430', accent: '#B3007A' }],
    ['matrix', 'Matrix', 'Verde de terminal antigo', [125, 95, 150, 160, 110], 85,
      { bg: '#050A05', fg: '#C8F7C5', accent: '#00E05A' }, { bg: '#F2FBF2', fg: '#0B2A0E', accent: '#0A7A2A' }],
    ['nordico', 'Nórdico', 'Cinza-azulado e pinheiro', [205, 140, 30, 180, 220], 35,
      { bg: '#202631', fg: '#DDE3EA', accent: '#A3C9B8' }, { bg: '#F4F6F8', fg: '#262D38', accent: '#3E7A63' }],
    ['deserto', 'Deserto', 'Duna, ferrugem e céu seco', [25, 55, 10, 180, 35], 60,
      { bg: '#241C14', fg: '#F0E2CF', accent: '#E07A3F' }, { bg: '#FBF3E6', fg: '#3B2A18', accent: '#A8501B' }],
    ['tropical', 'Tropical', 'Turquesa com manga madura', [170, 85, 35, 195, 330], 75,
      { bg: '#0E1F1C', fg: '#E6FAF3', accent: '#FFB13B' }, { bg: '#F4FFFB', fg: '#10332B', accent: '#0F8C7A' }],
    ['coral', 'Coral', 'Coral vivo de recife', [8, 160, 35, 195, 345], 70,
      { bg: '#1F1615', fg: '#FCE8E4', accent: '#FF7F6B' }, { bg: '#FFF5F3', fg: '#3B1F1A', accent: '#C9452F' }],
    ['ameixa', 'Ameixa', 'Roxo-ameixa aveludado', [295, 100, 25, 190, 320], 50,
      { bg: '#1E1220', fg: '#F0E3F2', accent: '#C266C9' }, { bg: '#FBF4FB', fg: '#36193A', accent: '#8E3394' }],
    ['jade', 'Jade', 'Verde-jade polido', [155, 90, 30, 185, 135], 55,
      { bg: '#0F1E19', fg: '#E0F2EA', accent: '#3FBF8F' }, { bg: '#F2F9F6', fg: '#133026', accent: '#0E7A55' }],
    ['ambar', 'Âmbar', 'Laranja-mel translúcido', [35, 90, 15, 195, 45], 85,
      { bg: '#1E1508', fg: '#F7E7CB', accent: '#FFA726' }, { bg: '#FFF8EB', fg: '#3A2708', accent: '#A35A00' }],
    ['gelo', 'Gelo', 'Branco-gelo e azul pálido', [195, 160, 230, 210, 185], 40,
      { bg: '#121A20', fg: '#EEF6FA', accent: '#B5E3F5' }, { bg: '#F8FCFE', fg: '#1B2C36', accent: '#2F7DA3' }],
    ['vulcao', 'Vulcão', 'Lava e rocha basáltica', [10, 40, 25, 190, 0], 85,
      { bg: '#1A0C08', fg: '#FBE3D6', accent: '#FF4A1C' }, { bg: '#FFF4EF', fg: '#3A130A', accent: '#C2300B' }],
    ['noite-estrelada', 'Noite Estrelada', 'Azul-noite salpicado de dourado', [235, 50, 45, 200, 265], 65,
      { bg: '#0B1026', fg: '#E8ECFF', accent: '#FFD166' }, { bg: '#F5F6FF', fg: '#1A1F45', accent: '#3842B0' }],
    ['pastel', 'Pastel', 'Tons pastel suaves', [260, 140, 25, 190, 330], 45,
      { bg: '#22222C', fg: '#EDEDF7', accent: '#A8C8FF' }, { bg: '#FBFAFF', fg: '#33334A', accent: '#5B6FC7' }],
    ['oliva', 'Oliva', 'Verde-oliva e azeite', [70, 35, 20, 180, 95], 45,
      { bg: '#1A1C12', fg: '#ECEBD9', accent: '#B5B84A' }, { bg: '#F8F8EE', fg: '#2C2D1A', accent: '#6B6E12' }],
  ];

  const MODE_LABEL = { dark: 'Escuro', light: 'Claro' };

  function buildVariant(family, mode, seed) {
    const [fid, flabel, desc, hues, sat] = family;
    const colors = deriveColors(seed, mode);
    const syntax = deriveSyntax({ hues, sat, syntax: seed.syntax }, mode, colors);
    const terminal = deriveTerminal(seed, mode, colors);
    const id = fid === 'monokai' ? 'monokai-light' : `${fid}-${mode}`;
    return {
      id,
      label: `${flabel} ${MODE_LABEL[mode]}`,
      family: fid,
      familyLabel: flabel,
      mode,
      description: desc,
      colors,
      syntax,
      terminal,
      status: deriveStatus(terminal, colors),
    };
  }

  const THEMES = [...LEGACY];
  for (const fam of FAMILIES) {
    const [, , , , , dark, light] = fam;
    if (dark) THEMES.push(buildVariant(fam, 'dark', dark));
    if (light) THEMES.push(buildVariant(fam, 'light', light));
  }
  for (const t of THEMES) {
    if (!t.agent) {
      const dark = t.mode === 'dark';
      t.agent = { add: t.status.add, del: t.status.del, addBg: rgba(t.status.add, dark ? 0.13 : 0.1), delBg: rgba(t.status.del, dark ? 0.13 : 0.09) };
    }
  }

  const BY_ID = new Map(THEMES.map((t) => [t.id, t]));
  const DEFAULT_THEME = 'agzos-dark';

  /* ------------------------------------------------------------ consultas */
  function getTheme(id) {
    return BY_ID.get(id) || null;
  }

  function isThemeId(id) {
    return typeof id === 'string' && BY_ID.has(id);
  }

  function families() {
    const out = [];
    const seen = new Map();
    for (const t of THEMES) {
      let f = seen.get(t.family);
      if (!f) {
        f = { id: t.family, label: t.familyLabel, dark: null, light: null };
        seen.set(t.family, f);
        out.push(f);
      }
      f[t.mode] = t.id;
    }
    return out;
  }

  function familyOf(id) {
    return families().find((f) => f.dark === id || f.light === id) || null;
  }

  /** Variante da mesma família no outro modo (ou no modo pedido). */
  function variantFor(familyId, mode) {
    const f = families().find((x) => x.id === familyId);
    if (!f) return mode === 'light' ? 'agzos-light' : 'agzos-dark';
    return f[mode] || f.dark || f.light;
  }

  function toggleMode(id) {
    const t = getTheme(id) || getTheme(DEFAULT_THEME);
    return variantFor(t.family, t.mode === 'dark' ? 'light' : 'dark');
  }

  /* ------------------------------------------------------------ destaque personalizado */
  function normalizeAccent(value) {
    if (typeof value !== 'string') return '';
    const v = value.trim();
    const rgb = parseHex(v);
    if (!rgb || !/^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)) return '';
    return toHex(rgb);
  }

  /** Tema com o destaque trocado (mantendo contraste ≥ 3:1 contra o fundo). */
  function withAccent(theme, accentColor) {
    const raw = normalizeAccent(accentColor);
    if (!raw) return theme;
    const dark = theme.mode === 'dark';
    const bg = theme.colors.bg;
    const accent = fitAccent(raw, bg);
    const colors = {
      ...theme.colors,
      accent,
      accent2: ensureContrast(dark ? mix(accent, '#FFFFFF', 0.22) : mix(accent, '#000000', 0.18), bg, 3),
      accentBg: rgba(accent, dark ? 0.14 : 0.09),
      onAccent: onColor(accent),
    };
    const terminal = { ...theme.terminal, cursor: accent, selectionBackground: alphaHex(accent, dark ? 0.27 : 0.16) };
    const out = { ...theme, colors, terminal, customAccent: accent };
    delete out.monaco; // o Monaco passa a ser derivado (cursor/seleção com o destaque novo)
    return out;
  }

  /* ------------------------------------------------------------ saídas */
  /** Variáveis CSS (nomes usados pelo app.css e módulos). */
  function cssVars(theme) {
    const c = theme.colors;
    const s = theme.status;
    const a = theme.agent;
    return {
      '--bg': c.bg,
      '--bg-soft': c.bgSoft,
      '--bg-soft2': c.bgSoft2,
      '--bg-soft3': c.bgSoft3,
      '--bg-panel': c.panel,
      '--line': c.line,
      '--line-2': c.line2,
      '--fg': c.fg,
      '--fg-dim': c.fgDim,
      '--fg-mute': c.fgMute,
      '--text-primary': c.fg,
      '--accent': c.accent,
      '--accent-2': c.accent2,
      '--accent-bg': c.accentBg,
      '--on-accent': c.onAccent,
      '--hover': c.hover,
      '--selected': c.selection,
      '--shadow': c.shadow,
      '--shadow-lg': c.shadowLg,
      '--git-mod': s.mod,
      '--git-new': s.add,
      '--git-del': s.del,
      '--git-ren': s.ren,
      '--git-conf': s.conf,
      '--git-rail': s.rail,
      '--ev-danger': s.del,
      '--ev-warn': s.mod,
      '--ev-info': s.info,
      '--ag-add': a.add,
      '--ag-del': a.del,
      '--ag-add-bg': a.addBg,
      '--ag-del-bg': a.delBg,
      '--syn-keyword': theme.syntax.keyword,
      '--syn-string': theme.syntax.string,
      '--syn-number': theme.syntax.number,
      '--syn-type': theme.syntax.type,
      '--syn-function': theme.syntax.function,
      '--syn-comment': theme.syntax.comment,
    };
  }

  function cssText(theme, selector = 'body') {
    const lines = Object.entries(cssVars(theme)).map(([k, v]) => `  ${k}: ${v};`);
    return `${selector} {\n${lines.join('\n')}\n}`;
  }

  const strip = (hex) => String(hex).replace(/^#/, '').slice(0, 6);

  /** Definição para monaco.editor.defineTheme. */
  function monacoTheme(theme) {
    if (theme.monaco) {
      return { base: theme.mode === 'dark' ? 'vs-dark' : 'vs', inherit: true, rules: theme.monaco.rules.map((r) => ({ ...r })), colors: { ...theme.monaco.colors } };
    }
    const c = theme.colors;
    const s = theme.syntax;
    const dark = theme.mode === 'dark';
    const rules = [
      { token: '', foreground: strip(c.fg) },
      { token: 'comment', foreground: strip(s.comment), fontStyle: 'italic' },
      { token: 'keyword', foreground: strip(s.keyword) },
      { token: 'storage', foreground: strip(s.keyword) },
      { token: 'string', foreground: strip(s.string) },
      { token: 'attribute.value', foreground: strip(s.string) },
      { token: 'number', foreground: strip(s.number) },
      { token: 'constant', foreground: strip(s.number) },
      { token: 'regexp', foreground: strip(s.number) },
      { token: 'type', foreground: strip(s.type) },
      { token: 'tag', foreground: strip(s.type) },
      { token: 'function', foreground: strip(s.function) },
      { token: 'predefined', foreground: strip(s.function) },
      { token: 'attribute.name', foreground: strip(s.function) },
      { token: 'variable', foreground: strip(s.variable) },
      { token: 'identifier', foreground: strip(s.variable) },
      { token: 'delimiter', foreground: strip(s.operator) },
      { token: 'operator', foreground: strip(s.operator) },
    ];
    return {
      base: dark ? 'vs-dark' : 'vs',
      inherit: true,
      rules,
      colors: {
        'editor.background': c.bg,
        'editor.foreground': c.fg,
        'editorLineNumber.foreground': ensureContrast(mix(c.fg, c.bg, 0.6), c.bg, 2.2),
        'editorLineNumber.activeForeground': c.accent,
        'editor.selectionBackground': alphaHex(c.accent, dark ? 0.26 : 0.18),
        'editor.inactiveSelectionBackground': alphaHex(c.accent, dark ? 0.14 : 0.1),
        'editor.lineHighlightBackground': c.bgSoft,
        'editorCursor.foreground': c.accent,
        'editorIndentGuide.background1': mix(c.bg, c.fg, 0.08),
        'editorIndentGuide.activeBackground1': mix(c.bg, c.fg, 0.22),
        'editorBracketMatch.background': c.bgSoft3,
        'editorBracketMatch.border': c.line2,
        'editorWidget.background': c.bgSoft,
        'editorWidget.border': c.line,
        'editorSuggestWidget.background': c.bgSoft,
        'editorSuggestWidget.border': c.line,
        'editorSuggestWidget.selectedBackground': c.selection,
        'editorSuggestWidget.highlightForeground': c.accent,
        'editorHoverWidget.background': c.bgSoft,
        'editorHoverWidget.border': c.line,
        'editorGutter.background': c.bg,
        'minimap.background': c.bg,
        'scrollbarSlider.background': alphaHex(c.line2, 0.5),
        'scrollbarSlider.hoverBackground': c.line2,
        'scrollbarSlider.activeBackground': c.accent,
        'focusBorder': c.accent,
      },
    };
  }

  /** Tema do xterm (cópia, para o terminal não mexer no registro). */
  function xtermTheme(theme) {
    return { ...theme.terminal };
  }

  return {
    THEMES,
    DEFAULT_THEME,
    getTheme,
    isThemeId,
    families,
    familyOf,
    variantFor,
    toggleMode,
    normalizeAccent,
    withAccent,
    cssVars,
    cssText,
    monacoTheme,
    xtermTheme,
    color: { parseHex, toHex, mix, hsl, luminance, contrast, ensureContrast, onColor, isHex: (v) => HEX.test(String(v)) },
  };
}));

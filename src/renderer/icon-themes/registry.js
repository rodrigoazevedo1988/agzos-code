/**
 * Registro de temas de ícones do Agzos Code (1.2.1).
 *
 * Cada tema é só dados: { id, label, description, style, palette, folders, … }.
 * O renderizador (render.js) combina:
 *   - style:   forma do glifo (contorno, sólido, duotom, siglas, hexágono…)
 *   - palette: como a cor base de cada linguagem é transformada
 *   - folders: como as pastas são desenhadas (única, por tipo, com mini-ícone, arco-íris)
 *
 * Tudo original: glifos do Lucide (ISC) e formas geradas em SVG inline.
 * Sem DOM: importável no Node (testes unitários).
 */

/* --------------------------------------------------------------------------
   Estilos de glifo
   -------------------------------------------------------------------------- */
export const ICON_STYLES = [
  { id: 'outline', label: 'Contorno' },
  { id: 'thin', label: 'Contorno fino' },
  { id: 'solid', label: 'Sólido' },
  { id: 'duotone', label: 'Duotom' },
  { id: 'badge-square', label: 'Sigla quadrada' },
  { id: 'badge-round', label: 'Sigla redonda' },
  { id: 'hexagon', label: 'Hexágono' },
  { id: 'pill', label: 'Etiqueta' },
  { id: 'dot', label: 'Ponto' },
  { id: 'emoji', label: 'Emoji' },
  { id: 'mono', label: 'Monocromático' },
  { id: 'pixel', label: 'Pixel' },
  { id: 'glass', label: 'Vitral' },
  { id: 'metal', label: 'Metálico' },
];

export const FOLDER_MODES = ['single', 'typed', 'overlay', 'rainbow'];

/* --------------------------------------------------------------------------
   Cor: hex ↔ HSL
   -------------------------------------------------------------------------- */
export function hexToHsl(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  const n = m ? parseInt(m[1], 16) : 0x94a3b8;
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h, s: s * 100, l: l * 100 };
}

export function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(100, s)) / 100;
  l = Math.max(0, Math.min(100, l)) / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

/** Leva o matiz (0–360) para dentro da faixa [from, to], preservando a ordem. */
const remapHue = (h, from, to) => from + (h / 360) * (to - from);
/** Base acinzentada (pouca saturação): usada para não colorir demais o "genérico". */
const isGray = (hsl) => hsl.s < 18;

/* --------------------------------------------------------------------------
   Paletas: (hexBase) → cor CSS (hex ou expressão com variáveis do tema)
   -------------------------------------------------------------------------- */
const HC_COLORS = ['#e0261c', '#ee7d00', '#f2c200', '#12a150', '#00a0c0', '#2563eb', '#8a3fd9', '#d6247e'];
const RETRO_COLORS = ['#d84a3c', '#e89a2c', '#e8d23c', '#4fb648', '#3cb8b0', '#3c6ed8', '#9a4fd0', '#d84f9a'];

function quantize(hsl, list) {
  if (isGray(hsl)) return '#8b93a1';
  const i = Math.round((hsl.h / 360) * list.length) % list.length;
  return list[i];
}

function bucket(hsl, n) {
  return Math.floor(((hsl.h + 15) % 360) / (360 / n));
}

export const PALETTES = {
  vivid: { label: 'Vívida (por linguagem)', color: (hex) => hex },
  pastel: { label: 'Pastel', color: (hex) => `color-mix(in oklab, ${hex} 58%, var(--fg))` },
  neon: {
    label: 'Neon',
    color: (hex) => {
      const c = hexToHsl(hex);
      return isGray(c) ? '#9fb3c8' : hslToHex(c.h, 100, 58);
    },
  },
  earthy: {
    label: 'Terrosa',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(remapHue(c.h, 14, 96), isGray(c) ? 14 : 44, 46);
    },
  },
  'mono-light': { label: 'Monocromática clara', color: () => 'var(--fg)' },
  'mono-dark': { label: 'Monocromática escura', color: () => 'var(--fg-mute)' },
  mono: { label: 'Monocromática', color: () => 'var(--fg-dim)' },
  accent: {
    label: 'Acento do tema',
    color: (hex) => {
      const pct = [100, 78, 58][bucket(hexToHsl(hex), 3)];
      return pct === 100 ? 'var(--accent)' : `color-mix(in oklab, var(--accent) ${pct}%, var(--fg))`;
    },
  },
  grayscale: {
    label: 'Escala de cinza',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(0, 0, 38 + (bucket(c, 5) * 7));
    },
  },
  'high-contrast': { label: 'Alto contraste', color: (hex) => quantize(hexToHsl(hex), HC_COLORS) },
  sepia: {
    label: 'Sépia',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(26 + bucket(c, 4) * 4, 42, 36 + bucket(c, 4) * 6);
    },
  },
  ocean: {
    label: 'Oceano',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(remapHue(c.h, 168, 238), isGray(c) ? 18 : 72, 48);
    },
  },
  forest: {
    label: 'Floresta',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(remapHue(c.h, 70, 165), isGray(c) ? 16 : 52, 40);
    },
  },
  sunset: {
    label: 'Pôr do sol',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(remapHue(c.h, 318, 410), isGray(c) ? 20 : 84, 56);
    },
  },
  cyber: {
    label: 'Cyber',
    color: (hex) => {
      const c = hexToHsl(hex);
      if (isGray(c)) return '#8fa3bf';
      return c.h < 150 || c.h > 300 ? hslToHex(312 + (c.h % 30), 100, 62) : hslToHex(178 + (c.h % 20), 100, 50);
    },
  },
  candy: {
    label: 'Doce',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(c.h, isGray(c) ? 30 : 88, 76);
    },
  },
  chalk: { label: 'Giz', color: (hex) => `color-mix(in oklab, ${hex} 32%, var(--fg))` },
  blueprint: {
    label: 'Blueprint',
    color: (hex) => hslToHex(210 + bucket(hexToHsl(hex), 4) * 5, 82, 52 + bucket(hexToHsl(hex), 4) * 3),
  },
  paper: { label: 'Papel', color: (hex) => `color-mix(in oklab, ${hex} 30%, var(--fg-dim))` },
  metallic: {
    label: 'Metálica',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(c.h, isGray(c) ? 6 : 18, 50);
    },
  },
  night: {
    label: 'Noturna',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(remapHue(c.h, 205, 295), isGray(c) ? 16 : 58, 62);
    },
  },
  aurora: {
    label: 'Aurora',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(remapHue(c.h, 130, 300), isGray(c) ? 20 : 76, 56);
    },
  },
  stained: {
    label: 'Vitral',
    color: (hex) => {
      const c = hexToHsl(hex);
      return hslToHex(c.h, isGray(c) ? 12 : 72, 44);
    },
  },
  retro: { label: 'Retrô', color: (hex) => quantize(hexToHsl(hex), RETRO_COLORS) },
};

/** Matiz estável por nome (pastas "arco-íris"). */
export function rainbowHex(name = '') {
  let h = 0;
  for (const ch of String(name).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return hslToHex((h % 12) * 30, 72, 52);
}

export function rainbowBucket(name = '') {
  let h = 0;
  for (const ch of String(name).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 12;
}

/* --------------------------------------------------------------------------
   Temas
   -------------------------------------------------------------------------- */
// Campos:
//   id, label, description, style, palette, folders, legacy?
//   strokeWidth? (glifos de contorno), glow? (brilho neon), border? (contorno da forma),
//   folderColor? (cor base das pastas no modo 'single'), tags[]
const T = (id, label, description, style, palette, folders, extra = {}) => ({
  id, label, description, style, palette, folders, tags: [], ...extra,
});

export const ICON_THEME_REGISTRY = [
  // Os 4 temas originais (mesmos ids e aparência; renderizados pelo caminho legado)
  T('lucide-color', 'Lucide Moderno (Colorido)', 'Glifos Lucide com a cor de cada linguagem. O padrão.', 'outline', 'vivid', 'typed', { legacy: true, tags: ['padrão'] }),
  T('lucide-minimal', 'Lucide Minimalista', 'Glifos Lucide sem cor, discretos.', 'mono', 'mono', 'single', { legacy: true }),
  T('badges', 'Badges Técnicos', 'Chips com a sigla da extensão.', 'pill', 'vivid', 'single', { legacy: true }),
  T('emoji', 'Emoji Clássico', 'Emojis expressivos, um por tipo.', 'emoji', 'vivid', 'single', { legacy: true }),

  // Temas novos (1.2.1)
  T('agzos-duotone', 'Agzos Duotom', 'Glifo colorido sobre um fundo translúcido da mesma cor; pastas com mini-ícone.', 'duotone', 'vivid', 'overlay'),
  T('agzos-solid', 'Agzos Sólido', 'Folhas preenchidas na cor da linguagem com o glifo vazado.', 'solid', 'vivid', 'overlay'),
  T('neon', 'Neon', 'Contornos saturados com brilho, para temas escuros.', 'outline', 'neon', 'typed', { glow: true, strokeWidth: 1.9 }),
  T('pastel', 'Pastel', 'Siglas em círculos de tons suaves.', 'badge-round', 'pastel', 'single', { folderColor: '#e3b55a' }),
  T('terroso', 'Terroso', 'Folhas sólidas em ocre, argila e musgo.', 'solid', 'earthy', 'single', { folderColor: '#b07a3a' }),
  T('monocromatico', 'Monocromático', 'Contornos na cor do texto secundário, sem distração.', 'mono', 'mono', 'typed'),
  T('mono-claro', 'Monocromático Claro', 'Folhas sólidas na cor do texto, glifo vazado no fundo.', 'solid', 'mono-light', 'overlay'),
  T('mono-escuro', 'Monocromático Escuro', 'Duotom esmaecido, para quem quer ícones quase invisíveis.', 'duotone', 'mono-dark', 'single'),
  T('acento', 'Acento do Tema', 'Tudo na cor de acento do tema de cores atual, em três intensidades.', 'duotone', 'accent', 'overlay'),
  T('alto-contraste', 'Alto Contraste', 'Siglas grandes em cores fortes com borda na cor do texto. Acessível.', 'badge-square', 'high-contrast', 'typed', { border: true }),
  T('siglas-quadradas', 'Siglas Quadradas', 'Quadradinhos arredondados com a sigla da linguagem.', 'badge-square', 'vivid', 'overlay'),
  T('siglas-redondas', 'Siglas Redondas', 'Círculos coloridos com a sigla da linguagem.', 'badge-round', 'vivid', 'typed'),
  T('hexagonos', 'Hexágonos', 'Siglas dentro de hexágonos, como peças de colmeia.', 'hexagon', 'vivid', 'overlay'),
  T('etiquetas', 'Etiquetas', 'Etiquetas contornadas com a sigla, leves e legíveis.', 'pill', 'vivid', 'single', { folderColor: '#d9a23a' }),
  T('etiquetas-acento', 'Etiquetas no Acento', 'Etiquetas contornadas na cor de acento do tema.', 'pill', 'accent', 'single'),
  T('pontos', 'Pontos', 'Só um ponto colorido antes do nome. Minimalismo máximo.', 'dot', 'vivid', 'typed'),
  T('minimal-fino', 'Minimal Fino', 'Contornos finos e coloridos, traço de caneta técnica.', 'thin', 'vivid', 'single'),
  T('negrito', 'Contorno Negrito', 'Contornos grossos e coloridos, fáceis de ver de longe.', 'outline', 'vivid', 'overlay', { strokeWidth: 2.5 }),
  T('sepia', 'Sépia', 'Tons de fotografia antiga em contorno.', 'outline', 'sepia', 'typed'),
  T('grafite', 'Grafite', 'Folhas sólidas em cinzas, do claro ao chumbo.', 'solid', 'grayscale', 'overlay'),
  T('escala-cinza', 'Escala de Cinza', 'Contornos em cinzas distintos por tipo.', 'outline', 'grayscale', 'typed'),
  T('oceano', 'Oceano', 'Duotom em azuis e verdes-água.', 'duotone', 'ocean', 'overlay'),
  T('floresta', 'Floresta', 'Contornos em verdes de mata e musgo.', 'outline', 'forest', 'typed', { strokeWidth: 2 }),
  T('por-do-sol', 'Pôr do Sol', 'Folhas sólidas em rosa, coral e laranja.', 'solid', 'sunset', 'single', { folderColor: '#f08a3c' }),
  T('cyber', 'Cyber', 'Hexágonos magenta e ciano com brilho.', 'hexagon', 'cyber', 'typed', { glow: true }),
  T('retro-8bit', 'Retrô 8-bit', 'Siglas em blocos de pixel com cantos em degrau.', 'pixel', 'retro', 'overlay'),
  T('papel', 'Papel', 'Traço fino de tinta sobre papel, cor quase neutra.', 'thin', 'paper', 'single'),
  T('giz', 'Giz', 'Traço fino e claro, como giz no quadro.', 'thin', 'chalk', 'typed', { strokeWidth: 1.4 }),
  T('blueprint', 'Blueprint', 'Duotom em azul de planta técnica.', 'duotone', 'blueprint', 'overlay'),
  T('vitral', 'Vitral', 'Peças de vidro colorido com o glifo em destaque.', 'glass', 'stained', 'overlay'),
  T('doce', 'Doce', 'Siglas redondas em tons de bala; pastas com cor própria.', 'badge-round', 'candy', 'rainbow'),
  T('metalico', 'Metálico', 'Placas de metal escovado com a sigla gravada.', 'metal', 'metallic', 'overlay'),
  T('aurora', 'Aurora', 'Duotom em verdes, azuis e violetas; pastas multicor.', 'duotone', 'aurora', 'rainbow'),
  T('noturno', 'Noturno', 'Contornos lilás e azul-noite, suaves no escuro.', 'outline', 'night', 'typed'),
  T('arco-iris', 'Arco-íris por Pasta', 'Cada pasta ganha uma cor estável pelo nome; arquivos coloridos.', 'outline', 'vivid', 'rainbow'),
  T('emoji-tipos', 'Emoji por Tipo', 'Emojis também nas pastas: testes, docs, imagens, config…', 'emoji', 'vivid', 'typed'),
];

export const DEFAULT_ICON_THEME = 'lucide-color';

const BY_ID = new Map(ICON_THEME_REGISTRY.map((t) => [t.id, t]));

/** Tema pelo id; id desconhecido → tema padrão. */
export function getIconThemeDef(id) {
  return BY_ID.get(id) || BY_ID.get(DEFAULT_ICON_THEME);
}

export function isIconThemeId(id) {
  return BY_ID.has(id);
}

export function normalizeIconThemeId(id) {
  return BY_ID.has(id) ? id : DEFAULT_ICON_THEME;
}

export function styleLabel(styleId) {
  return ICON_STYLES.find((s) => s.id === styleId)?.label || styleId;
}

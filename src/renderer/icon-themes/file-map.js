/**
 * Mapeamento de arquivos e pastas para os temas de ícones do Agzos Code.
 *
 * - FILE_MAP / SPECIAL_FILES / SPECIAL_FOLDERS: dados históricos dos 4 temas
 *   originais (lucide-color, lucide-minimal, badges, emoji). As entradas antigas
 *   não mudam; só ganham extensões que antes caíam no ícone genérico.
 * - EXTRA_SPECIAL_FILES / CONFIG_PREFIXES / padrões de teste: cobertura extra,
 *   usada pelos temas novos (resolveFileKind).
 * - FOLDER_KINDS: tipos de pasta conhecidos (src, tests, docs…), usados pelos
 *   temas novos (resolveFolderKind).
 *
 * Sem DOM: importável no Node (testes unitários).
 */

export const SPECIAL_FOLDERS = {
  '.git': { icon: 'folder-git', color: '#f05032' },
  '.github': { icon: 'folder-git', color: '#f05032' },
  'node_modules': { icon: 'folder-code', color: '#64748b' },
  'src': { icon: 'folder-code', color: '#38bdf8' },
  'lib': { icon: 'folder-code', color: '#38bdf8' },
  'app': { icon: 'folder-code', color: '#38bdf8' },
  'test': { icon: 'folder-check', color: '#10b981' },
  'tests': { icon: 'folder-check', color: '#10b981' },
  '__tests__': { icon: 'folder-check', color: '#10b981' },
  'dist': { icon: 'folder-archive', color: '#a855f7' },
  'build': { icon: 'folder-archive', color: '#a855f7' },
  'out': { icon: 'folder-archive', color: '#a855f7' },
  'docs': { icon: 'folder-bookmark', color: '#3b82f6' },
  'doc': { icon: 'folder-bookmark', color: '#3b82f6' },
  '.vscode': { icon: 'folder-cog', color: '#0284c7' },
  'tools': { icon: 'folder-cog', color: '#f59e0b' },
};

export const FILE_MAP = {
  // JavaScript / TypeScript
  js: { icon: 'file-code', color: '#f7df1e', badge: 'JS', badgeBg: '#f7df1e', badgeFg: '#18181b', emoji: '🟨' },
  mjs: { icon: 'file-code', color: '#f7df1e', badge: 'MJS', badgeBg: '#f7df1e', badgeFg: '#18181b', emoji: '🟨' },
  cjs: { icon: 'file-code', color: '#f7df1e', badge: 'CJS', badgeBg: '#f7df1e', badgeFg: '#18181b', emoji: '🟨' },
  ts: { icon: 'file-code', color: '#3178c6', badge: 'TS', badgeBg: '#3178c6', badgeFg: '#ffffff', emoji: '🟦' },
  mts: { icon: 'file-code', color: '#3178c6', badge: 'MTS', badgeBg: '#3178c6', badgeFg: '#ffffff', emoji: '🟦' },
  cts: { icon: 'file-code', color: '#3178c6', badge: 'CTS', badgeBg: '#3178c6', badgeFg: '#ffffff', emoji: '🟦' },
  jsx: { icon: 'file-code', color: '#00bcd4', badge: 'JSX', badgeBg: '#00bcd4', badgeFg: '#18181b', emoji: '⚛️' },
  tsx: { icon: 'file-code', color: '#00bcd4', badge: 'TSX', badgeBg: '#00bcd4', badgeFg: '#18181b', emoji: '⚛️' },

  // Web
  html: { icon: 'globe', color: '#e44d26', badge: 'HTML', badgeBg: '#e44d26', badgeFg: '#ffffff', emoji: '🌐' },
  htm: { icon: 'globe', color: '#e44d26', badge: 'HTM', badgeBg: '#e44d26', badgeFg: '#ffffff', emoji: '🌐' },
  css: { icon: 'palette', color: '#264de4', badge: 'CSS', badgeBg: '#264de4', badgeFg: '#ffffff', emoji: '🎨' },
  scss: { icon: 'palette', color: '#ec4899', badge: 'SCSS', badgeBg: '#ec4899', badgeFg: '#ffffff', emoji: '🎨' },
  sass: { icon: 'palette', color: '#ec4899', badge: 'SASS', badgeBg: '#ec4899', badgeFg: '#ffffff', emoji: '🎨' },
  less: { icon: 'palette', color: '#1d365d', badge: 'LESS', badgeBg: '#1d365d', badgeFg: '#ffffff', emoji: '🎨' },

  // Data / Config
  json: { icon: 'braces', color: '#22c55e', badge: 'JSON', badgeBg: '#16a34a', badgeFg: '#ffffff', emoji: '🟩' },
  jsonc: { icon: 'braces', color: '#22c55e', badge: 'JSON', badgeBg: '#16a34a', badgeFg: '#ffffff', emoji: '🟩' },
  json5: { icon: 'braces', color: '#22c55e', badge: 'JSON5', badgeBg: '#16a34a', badgeFg: '#ffffff', emoji: '🟩' },
  yml: { icon: 'file-cog', color: '#ef4444', badge: 'YML', badgeBg: '#ef4444', badgeFg: '#ffffff', emoji: '⚙️' },
  yaml: { icon: 'file-cog', color: '#ef4444', badge: 'YAML', badgeBg: '#ef4444', badgeFg: '#ffffff', emoji: '⚙️' },
  toml: { icon: 'file-cog', color: '#94a3b8', badge: 'TOML', badgeBg: '#64748b', badgeFg: '#ffffff', emoji: '⚙️' },
  ini: { icon: 'file-cog', color: '#94a3b8', badge: 'INI', badgeBg: '#64748b', badgeFg: '#ffffff', emoji: '⚙️' },
  conf: { icon: 'file-cog', color: '#94a3b8', badge: 'CONF', badgeBg: '#64748b', badgeFg: '#ffffff', emoji: '⚙️' },
  cfg: { icon: 'file-cog', color: '#94a3b8', badge: 'CFG', badgeBg: '#64748b', badgeFg: '#ffffff', emoji: '⚙️' },
  xml: { icon: 'file-code', color: '#f59e0b', badge: 'XML', badgeBg: '#d97706', badgeFg: '#ffffff', emoji: '📰' },

  // Docs
  md: { icon: 'file-text', color: '#06b6d4', badge: 'MD', badgeBg: '#0891b2', badgeFg: '#ffffff', emoji: '📝' },
  markdown: { icon: 'file-text', color: '#06b6d4', badge: 'MD', badgeBg: '#0891b2', badgeFg: '#ffffff', emoji: '📝' },
  mdx: { icon: 'file-text', color: '#06b6d4', badge: 'MDX', badgeBg: '#0891b2', badgeFg: '#ffffff', emoji: '📝' },
  txt: { icon: 'file-text', color: '#94a3b8', badge: 'TXT', badgeBg: '#64748b', badgeFg: '#ffffff', emoji: '📄' },
  pdf: { icon: 'file-text', color: '#ef4444', badge: 'PDF', badgeBg: '#dc2626', badgeFg: '#ffffff', emoji: '📕' },
  doc: { icon: 'file-text', color: '#3b82f6', badge: 'DOC', badgeBg: '#2563eb', badgeFg: '#ffffff', emoji: '📘' },
  docx: { icon: 'file-text', color: '#3b82f6', badge: 'DOCX', badgeBg: '#2563eb', badgeFg: '#ffffff', emoji: '📘' },
  odt: { icon: 'file-text', color: '#3b82f6', badge: 'ODT', badgeBg: '#2563eb', badgeFg: '#ffffff', emoji: '📘' },
  rtf: { icon: 'file-text', color: '#3b82f6', badge: 'RTF', badgeBg: '#2563eb', badgeFg: '#ffffff', emoji: '📘' },

  // Programming languages
  py: { icon: 'file-code', color: '#38bdf8', badge: 'PY', badgeBg: '#2563eb', badgeFg: '#ffffff', emoji: '🐍' },
  ipynb: { icon: 'file-code', color: '#f97316', badge: 'NB', badgeBg: '#ea580c', badgeFg: '#ffffff', emoji: '📓' },
  rs: { icon: 'file-code', color: '#ea580c', badge: 'RS', badgeBg: '#ea580c', badgeFg: '#ffffff', emoji: '🦀' },
  go: { icon: 'file-code', color: '#00add8', badge: 'GO', badgeBg: '#0284c7', badgeFg: '#ffffff', emoji: '🐹' },
  java: { icon: 'file-code', color: '#f59e0b', badge: 'JAVA', badgeBg: '#d97706', badgeFg: '#ffffff', emoji: '☕' },
  jar: { icon: 'file-archive', color: '#f59e0b', badge: 'JAR', badgeBg: '#d97706', badgeFg: '#ffffff', emoji: '☕' },
  c: { icon: 'file-code', color: '#5555ff', badge: 'C', badgeBg: '#4f46e5', badgeFg: '#ffffff', emoji: '⚙️' },
  cpp: { icon: 'file-code', color: '#5555ff', badge: 'C++', badgeBg: '#4f46e5', badgeFg: '#ffffff', emoji: '⚙️' },
  cc: { icon: 'file-code', color: '#5555ff', badge: 'C++', badgeBg: '#4f46e5', badgeFg: '#ffffff', emoji: '⚙️' },
  h: { icon: 'file-code', color: '#a855f7', badge: 'H', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '⚙️' },
  hpp: { icon: 'file-code', color: '#a855f7', badge: 'HPP', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '⚙️' },
  cs: { icon: 'file-code', color: '#178600', badge: 'C#', badgeBg: '#15803d', badgeFg: '#ffffff', emoji: '🔷' },
  php: { icon: 'file-code', color: '#818cf8', badge: 'PHP', badgeBg: '#6366f1', badgeFg: '#ffffff', emoji: '🐘' },
  rb: { icon: 'file-code', color: '#ef4444', badge: 'RB', badgeBg: '#dc2626', badgeFg: '#ffffff', emoji: '💎' },
  swift: { icon: 'file-code', color: '#f05138', badge: 'SW', badgeBg: '#ea580c', badgeFg: '#ffffff', emoji: '🍎' },
  kt: { icon: 'file-code', color: '#a855f7', badge: 'KT', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🟣' },

  // Shell scripts
  sh: { icon: 'file-terminal', color: '#10b981', badge: 'SH', badgeBg: '#059669', badgeFg: '#ffffff', emoji: '🐚' },
  bash: { icon: 'file-terminal', color: '#10b981', badge: 'BASH', badgeBg: '#059669', badgeFg: '#ffffff', emoji: '🐚' },
  zsh: { icon: 'file-terminal', color: '#10b981', badge: 'ZSH', badgeBg: '#059669', badgeFg: '#ffffff', emoji: '🐚' },
  fish: { icon: 'file-terminal', color: '#10b981', badge: 'FISH', badgeBg: '#059669', badgeFg: '#ffffff', emoji: '🐚' },
  bat: { icon: 'file-terminal', color: '#38bdf8', badge: 'BAT', badgeBg: '#0284c7', badgeFg: '#ffffff', emoji: '🔵' },
  cmd: { icon: 'file-terminal', color: '#38bdf8', badge: 'CMD', badgeBg: '#0284c7', badgeFg: '#ffffff', emoji: '🔵' },
  ps1: { icon: 'file-terminal', color: '#38bdf8', badge: 'PS1', badgeBg: '#0284c7', badgeFg: '#ffffff', emoji: '🔵' },

  // Images
  png: { icon: 'file-image', color: '#a855f7', badge: 'PNG', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  jpg: { icon: 'file-image', color: '#a855f7', badge: 'JPG', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  jpeg: { icon: 'file-image', color: '#a855f7', badge: 'JPEG', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  gif: { icon: 'file-image', color: '#a855f7', badge: 'GIF', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  svg: { icon: 'file-image', color: '#f59e0b', badge: 'SVG', badgeBg: '#d97706', badgeFg: '#ffffff', emoji: '🖼️' },
  ico: { icon: 'file-image', color: '#a855f7', badge: 'ICO', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  webp: { icon: 'file-image', color: '#a855f7', badge: 'WEBP', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  avif: { icon: 'file-image', color: '#a855f7', badge: 'AVIF', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  bmp: { icon: 'file-image', color: '#a855f7', badge: 'BMP', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  apng: { icon: 'file-image', color: '#a855f7', badge: 'APNG', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  heic: { icon: 'file-image', color: '#a855f7', badge: 'HEIC', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  heif: { icon: 'file-image', color: '#a855f7', badge: 'HEIF', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  tiff: { icon: 'file-image', color: '#a855f7', badge: 'TIFF', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  tif: { icon: 'file-image', color: '#a855f7', badge: 'TIF', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },
  psd: { icon: 'file-image', color: '#a855f7', badge: 'PSD', badgeBg: '#9333ea', badgeFg: '#ffffff', emoji: '🖼️' },

  // Media
  mp4: { icon: 'file-video-camera', color: '#ec4899', badge: 'MP4', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎬' },
  webm: { icon: 'file-video-camera', color: '#ec4899', badge: 'WEBM', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎬' },
  mov: { icon: 'file-video-camera', color: '#ec4899', badge: 'MOV', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎬' },
  m4v: { icon: 'file-video-camera', color: '#ec4899', badge: 'M4V', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎬' },
  mkv: { icon: 'file-video-camera', color: '#ec4899', badge: 'MKV', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎬' },
  avi: { icon: 'file-video-camera', color: '#ec4899', badge: 'AVI', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎬' },
  ogv: { icon: 'file-video-camera', color: '#ec4899', badge: 'OGV', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎬' },
  mp3: { icon: 'file-music', color: '#ec4899', badge: 'MP3', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎵' },
  wav: { icon: 'file-music', color: '#ec4899', badge: 'WAV', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎵' },
  ogg: { icon: 'file-music', color: '#ec4899', badge: 'OGG', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎵' },
  oga: { icon: 'file-music', color: '#ec4899', badge: 'OGA', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎵' },
  flac: { icon: 'file-music', color: '#ec4899', badge: 'FLAC', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎵' },
  m4a: { icon: 'file-music', color: '#ec4899', badge: 'M4A', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎵' },
  aac: { icon: 'file-music', color: '#ec4899', badge: 'AAC', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎵' },
  opus: { icon: 'file-music', color: '#ec4899', badge: 'OPUS', badgeBg: '#db2777', badgeFg: '#ffffff', emoji: '🎵' },

  // Spreadsheets
  xls: { icon: 'file-spreadsheet', color: '#10b981', badge: 'XLS', badgeBg: '#059669', badgeFg: '#ffffff', emoji: '📗' },
  xlsx: { icon: 'file-spreadsheet', color: '#10b981', badge: 'XLSX', badgeBg: '#059669', badgeFg: '#ffffff', emoji: '📗' },
  csv: { icon: 'file-spreadsheet', color: '#10b981', badge: 'CSV', badgeBg: '#059669', badgeFg: '#ffffff', emoji: '📗' },
  tsv: { icon: 'file-spreadsheet', color: '#10b981', badge: 'TSV', badgeBg: '#059669', badgeFg: '#ffffff', emoji: '📗' },
  ods: { icon: 'file-spreadsheet', color: '#10b981', badge: 'ODS', badgeBg: '#059669', badgeFg: '#ffffff', emoji: '📗' },
  ppt: { icon: 'presentation', color: '#f97316', badge: 'PPT', badgeBg: '#ea580c', badgeFg: '#ffffff', emoji: '📙' },
  pptx: { icon: 'presentation', color: '#f97316', badge: 'PPTX', badgeBg: '#ea580c', badgeFg: '#ffffff', emoji: '📙' },
  odp: { icon: 'presentation', color: '#f97316', badge: 'ODP', badgeBg: '#ea580c', badgeFg: '#ffffff', emoji: '📙' },

  // Archives
  zip: { icon: 'file-archive', color: '#f59e0b', badge: 'ZIP', badgeBg: '#d97706', badgeFg: '#ffffff', emoji: '🗜️' },
  tar: { icon: 'file-archive', color: '#f59e0b', badge: 'TAR', badgeBg: '#d97706', badgeFg: '#ffffff', emoji: '🗜️' },
  gz: { icon: 'file-archive', color: '#f59e0b', badge: 'GZ', badgeBg: '#d97706', badgeFg: '#ffffff', emoji: '🗜️' },
  rar: { icon: 'file-archive', color: '#f59e0b', badge: 'RAR', badgeBg: '#d97706', badgeFg: '#ffffff', emoji: '🗜️' },
  '7z': { icon: 'file-archive', color: '#f59e0b', badge: '7Z', badgeBg: '#d97706', badgeFg: '#ffffff', emoji: '🗜️' },

  // Database
  sql: { icon: 'database', color: '#eab308', badge: 'SQL', badgeBg: '#ca8a04', badgeFg: '#ffffff', emoji: '🗄️' },
  sqlite: { icon: 'database', color: '#eab308', badge: 'DB', badgeBg: '#ca8a04', badgeFg: '#ffffff', emoji: '🗄️' },
  db: { icon: 'database', color: '#eab308', badge: 'DB', badgeBg: '#ca8a04', badgeFg: '#ffffff', emoji: '🗄️' },
};

export const SPECIAL_FILES = {
  '.gitignore': { icon: 'git-branch', color: '#f05032', badge: 'GIT', badgeBg: '#f05032', badgeFg: '#ffffff', emoji: '⚪' },
  '.gitattributes': { icon: 'git-branch', color: '#f05032', badge: 'GIT', badgeBg: '#f05032', badgeFg: '#ffffff', emoji: '⚪' },
  '.gitmodules': { icon: 'git-branch', color: '#f05032', badge: 'GIT', badgeBg: '#f05032', badgeFg: '#ffffff', emoji: '⚪' },
  'package.json': { icon: 'package', color: '#e11d48', badge: 'PKG', badgeBg: '#e11d48', badgeFg: '#ffffff', emoji: '📦' },
  'package-lock.json': { icon: 'lock', color: '#94a3b8', badge: 'LOCK', badgeBg: '#64748b', badgeFg: '#ffffff', emoji: '🔒' },
  'cargo.toml': { icon: 'package', color: '#ea580c', badge: 'PKG', badgeBg: '#ea580c', badgeFg: '#ffffff', emoji: '📦' },
  'composer.json': { icon: 'package', color: '#818cf8', badge: 'PKG', badgeBg: '#6366f1', badgeFg: '#ffffff', emoji: '📦' },
  'dockerfile': { icon: 'layers', color: '#38bdf8', badge: 'DOCK', badgeBg: '#0284c7', badgeFg: '#ffffff', emoji: '🐳' },
  'license': { icon: 'shield', color: '#eab308', badge: 'LIC', badgeBg: '#ca8a04', badgeFg: '#ffffff', emoji: '📜' },
};


/* --------------------------------------------------------------------------
   Utilitários de cor (sem DOM)
   -------------------------------------------------------------------------- */

/** '#rrggbb' → luminância relativa (WCAG). */
export function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Cor do texto sobre um fundo hex: escuro em fundos claros, branco nos demais. */
export function inkFor(hex) {
  return luminance(hex) > 0.42 ? '#141414' : '#ffffff';
}

const spec = (icon, color, badge, emoji, extra = {}) => ({
  icon, color, badge, badgeBg: color, badgeFg: inkFor(color), emoji, ...extra,
});

/* --------------------------------------------------------------------------
   Extensões novas (antes caíam no ícone genérico)
   -------------------------------------------------------------------------- */
const code = (color, badge, emoji, extra) => spec('file-code', color, badge, emoji, extra);

const EXTRA_EXTENSIONS = {
  // Frameworks web
  vue: code('#3fae78', 'VUE', '💚'),
  svelte: code('#f0582f', 'SVLT', '🧡', { short: 'SV' }),
  astro: code('#f2722e', 'ASTR', '🚀', { short: 'AS' }),
  xhtml: spec('globe', '#e44d26', 'HTML', '🌐', { short: '<>' }),
  // Linguagens
  kts: code('#a855f7', 'KTS', '🟣'),
  scala: code('#d8413f', 'SCLA', '🔴', { short: 'SC' }),
  sc: code('#d8413f', 'SC', '🔴'),
  dart: code('#14a9b8', 'DART', '🎯', { short: 'DT' }),
  lua: code('#4a5fd6', 'LUA', '🌙'),
  r: code('#2f73c0', 'R', '📊'),
  jl: code('#9a5bc0', 'JL', '🟣'),
  pl: code('#4682b4', 'PL', '🐪'),
  pm: code('#4682b4', 'PM', '🐪'),
  ex: code('#7d52a8', 'EX', '💧'),
  exs: code('#7d52a8', 'EXS', '💧'),
  erl: code('#b8336a', 'ERL', '📡'),
  hs: code('#6a5a9e', 'HS', '🟪'),
  clj: code('#5f8fdc', 'CLJ', '🔵'),
  cljs: code('#5f8fdc', 'CLJS', '🔵', { short: 'CLJ' }),
  zig: code('#f2a33a', 'ZIG', '⚡'),
  nim: code('#e8c547', 'NIM', '👑'),
  elm: code('#5c87b0', 'ELM', '🌳'),
  fs: code('#3f8fc0', 'F#', '🔷'),
  fsx: code('#3f8fc0', 'F#', '🔷'),
  vb: code('#7a5fc4', 'VB', '🔷'),
  m: code('#4f8ef0', 'OBJC', '🍏', { short: 'OC' }),
  mm: code('#4f8ef0', 'OBJC', '🍏', { short: 'OC' }),
  sol: code('#8b94a3', 'SOL', '💠'),
  groovy: code('#4c9db0', 'GRVY', '⭐', { short: 'GR' }),
  gradle: spec('file-cog', '#4c9db0', 'GRDL', '🐘', { short: 'GR' }),
  hh: code('#a855f7', 'HH', '⚙️'),
  hxx: code('#a855f7', 'HXX', '⚙️'),
  cxx: code('#5555ff', 'C++', '⚙️'),
  // Templates
  hbs: code('#e0883a', 'HBS', '🧩'),
  handlebars: code('#e0883a', 'HBS', '🧩'),
  ejs: code('#b4ca65', 'EJS', '🧩'),
  pug: code('#b08a6a', 'PUG', '🐶'),
  njk: code('#4fa06b', 'NJK', '🧩'),
  twig: code('#9cb33a', 'TWIG', '🌿', { short: 'TW' }),
  liquid: code('#3fa0d6', 'LIQ', '💧'),
  // Estilos
  styl: spec('palette', '#ad5c32', 'STYL', '🎨', { short: 'ST' }),
  pcss: spec('palette', '#dd3a0a', 'PCSS', '🎨', { short: 'PC' }),
  postcss: spec('palette', '#dd3a0a', 'PCSS', '🎨', { short: 'PC' }),
  // APIs e esquemas
  prisma: spec('database', '#5a6ad6', 'PRSM', '🔺', { short: 'PR' }),
  graphql: spec('waypoints', '#e0479e', 'GQL', '🕸️'),
  gql: spec('waypoints', '#e0479e', 'GQL', '🕸️'),
  proto: spec('braces', '#8b94a3', 'PROT', '📡', { short: 'PB' }),
  http: spec('send', '#16a34a', 'HTTP', '📨', { short: 'API' }),
  rest: spec('send', '#16a34a', 'REST', '📨', { short: 'API' }),
  // Infra
  tf: spec('file-cog', '#7f4fc7', 'TF', '🏗️'),
  tfvars: spec('file-cog', '#7f4fc7', 'TF', '🏗️'),
  hcl: spec('file-cog', '#7f4fc7', 'HCL', '🏗️'),
  nix: spec('file-cog', '#7088e8', 'NIX', '❄️'),
  cmake: spec('hammer', '#3f9a4d', 'CMK', '🔨'),
  mk: spec('hammer', '#a16207', 'MK', '🔨'),
  dockerfile: spec('container', '#2f9fd8', 'DOCK', '🐳', { short: 'DK' }),
  psm1: spec('file-terminal', '#38bdf8', 'PSM', '🔵'),
  psd1: spec('file-terminal', '#38bdf8', 'PSD', '🔵'),
  // Dados
  jsonl: spec('braces', '#22c55e', 'JSNL', '🟩', { short: '{}' }),
  ndjson: spec('braces', '#22c55e', 'JSNL', '🟩', { short: '{}' }),
  geojson: spec('map', '#22c55e', 'GEO', '🗺️'),
  webmanifest: spec('braces', '#22c55e', 'JSON', '🟩', { short: '{}' }),
  parquet: spec('database', '#4b8bbe', 'PARQ', '🗄️', { short: 'PQ' }),
  avro: spec('database', '#4b8bbe', 'AVRO', '🗄️', { short: 'AV' }),
  sqlite3: spec('database', '#eab308', 'DB', '🗄️'),
  db3: spec('database', '#eab308', 'DB', '🗄️'),
  plist: spec('file-cog', '#f59e0b', 'PLST', '📰', { short: 'PL' }),
  reg: spec('file-cog', '#64748b', 'REG', '⚙️'),
  desktop: spec('file-cog', '#64748b', 'DSK', '⚙️'),
  env: spec('file-key', '#eab308', 'ENV', '🔐'),
  lock: spec('lock', '#94a3b8', 'LOCK', '🔒', { short: 'LCK' }),
  log: spec('scroll-text', '#9ca3af', 'LOG', '🧾'),
  // Documentos
  tex: spec('file-text', '#4a7a2a', 'TEX', '📐'),
  bib: spec('file-text', '#4a7a2a', 'BIB', '📚'),
  rst: spec('file-text', '#06b6d4', 'RST', '📝'),
  adoc: spec('file-text', '#06b6d4', 'ADOC', '📝', { short: 'AD' }),
  org: spec('file-text', '#7aa33a', 'ORG', '📝'),
  epub: spec('book-open', '#8b5cf6', 'EPUB', '📖', { short: 'EP' }),
  vtt: spec('captions', '#ec4899', 'VTT', '💬'),
  srt: spec('captions', '#ec4899', 'SRT', '💬'),
  ics: spec('calendar', '#3b82f6', 'ICS', '📅'),
  // Fontes
  woff: spec('type', '#e2455f', 'WOFF', '🔤', { short: 'FNT' }),
  woff2: spec('type', '#e2455f', 'WOF2', '🔤', { short: 'FNT' }),
  ttf: spec('type', '#e2455f', 'TTF', '🔤'),
  otf: spec('type', '#e2455f', 'OTF', '🔤'),
  eot: spec('type', '#e2455f', 'EOT', '🔤'),
  // Áudio extra
  mid: spec('file-music', '#ec4899', 'MIDI', '🎹', { short: 'MID' }),
  midi: spec('file-music', '#ec4899', 'MIDI', '🎹', { short: 'MID' }),
  // Compactados extra
  tgz: spec('file-archive', '#f59e0b', 'TGZ', '🗜️'),
  bz2: spec('file-archive', '#f59e0b', 'BZ2', '🗜️'),
  xz: spec('file-archive', '#f59e0b', 'XZ', '🗜️'),
  zst: spec('file-archive', '#f59e0b', 'ZST', '🗜️'),
  // Binários e executáveis
  wasm: spec('binary', '#6a55e8', 'WASM', '🧱', { short: 'WA' }),
  exe: spec('app-window', '#64748b', 'EXE', '💿'),
  msi: spec('app-window', '#64748b', 'MSI', '💿'),
  dmg: spec('app-window', '#64748b', 'DMG', '💿'),
  deb: spec('package', '#c2410c', 'DEB', '📦'),
  rpm: spec('package', '#c2410c', 'RPM', '📦'),
  apk: spec('package', '#3ddc84', 'APK', '🤖'),
  appimage: spec('app-window', '#64748b', 'APPI', '💿', { short: 'APP' }),
  iso: spec('app-window', '#64748b', 'ISO', '💿'),
  dll: spec('binary', '#64748b', 'DLL', '⚙️'),
  so: spec('binary', '#64748b', 'SO', '⚙️'),
  dylib: spec('binary', '#64748b', 'DYLB', '⚙️', { short: 'DYL' }),
  bin: spec('binary', '#64748b', 'BIN', '⚙️'),
  o: spec('binary', '#64748b', 'O', '⚙️'),
  // Certificados e chaves
  pem: spec('key-round', '#d4a017', 'PEM', '🔑'),
  crt: spec('key-round', '#d4a017', 'CRT', '🔑'),
  cer: spec('key-round', '#d4a017', 'CER', '🔑'),
  key: spec('key-round', '#d4a017', 'KEY', '🔑'),
  pub: spec('key-round', '#d4a017', 'PUB', '🔑'),
  // Diferenças
  diff: spec('git-compare', '#22a35a', 'DIFF', '➕', { short: 'DIF' }),
  patch: spec('git-compare', '#22a35a', 'PTCH', '➕', { short: 'PAT' }),
  // 3D e design
  gltf: spec('box', '#f97316', '3D', '🧊'),
  glb: spec('box', '#f97316', '3D', '🧊'),
  obj: spec('box', '#f97316', '3D', '🧊'),
  fbx: spec('box', '#f97316', '3D', '🧊'),
  stl: spec('box', '#f97316', '3D', '🧊'),
  blend: spec('box', '#f97316', 'BLND', '🧊', { short: '3D' }),
  ai: spec('pen-tool', '#f59e0b', 'AI', '✒️'),
  eps: spec('pen-tool', '#f59e0b', 'EPS', '✒️'),
  sketch: spec('pen-tool', '#f59e0b', 'SKCH', '✒️', { short: 'SK' }),
  fig: spec('pen-tool', '#a855f7', 'FIG', '✒️'),
  xd: spec('pen-tool', '#d946ef', 'XD', '✒️'),
  // .NET
  csproj: spec('file-cog', '#7c3aed', 'PROJ', '🔷', { short: 'PRJ' }),
  sln: spec('file-cog', '#7c3aed', 'SLN', '🔷'),
};

for (const [ext, entry] of Object.entries(EXTRA_EXTENSIONS)) {
  if (!FILE_MAP[ext]) FILE_MAP[ext] = entry;
}

/* --------------------------------------------------------------------------
   Arquivos com nome especial (temas novos)
   -------------------------------------------------------------------------- */
const LOCK = spec('lock', '#94a3b8', 'LOCK', '🔒', { short: 'LCK' });
const README = spec('book-open', '#38a3d1', 'READ', '📘', { short: 'i', glyph: 'info' });
const DOCKER = spec('container', '#2f9fd8', 'DOCK', '🐳', { short: 'DK' });
const COMPOSE = spec('container', '#2f9fd8', 'COMP', '🐳', { short: 'DC' });
const MAKE = spec('hammer', '#a16207', 'MAKE', '🔨', { short: 'MK' });
const PRETTIER = spec('sparkles', '#d67fb0', 'PRTR', '✨', { short: 'PR' });
const ESLINT = spec('shield-check', '#6b5fd6', 'LINT', '🧹', { short: 'ES' });
const EDITOR = spec('file-cog', '#94a3b8', 'CONF', '⚙️', { short: 'CFG' });
const PY_PKG = spec('package', '#3f7cc0', 'PKG', '📦', { short: 'PY' });
const GO_MOD = spec('package', '#00a8d0', 'MOD', '📦', { short: 'GO' });
const CHANGELOG = spec('scroll-text', '#7aa33a', 'CHG', '📜', { short: 'CL' });

export const EXTRA_SPECIAL_FILES = {
  'tsconfig.json': spec('file-cog', '#3178c6', 'TSC', '🟦', { short: 'TS', glyph: 'settings' }),
  'jsconfig.json': spec('file-cog', '#d6b40f', 'JSC', '🟨', { short: 'JS', glyph: 'settings' }),
  'dockerfile': DOCKER,
  'containerfile': DOCKER,
  '.dockerignore': spec('container', '#64748b', 'DOCK', '🐳', { short: 'DK' }),
  'docker-compose.yml': COMPOSE,
  'docker-compose.yaml': COMPOSE,
  'compose.yml': COMPOSE,
  'compose.yaml': COMPOSE,
  'readme': README,
  'readme.md': README,
  'readme.txt': README,
  'changelog': CHANGELOG,
  'changelog.md': CHANGELOG,
  'contributing.md': spec('users', '#38a3d1', 'CONT', '🤝', { short: 'CT' }),
  'code_of_conduct.md': spec('users', '#38a3d1', 'COC', '🤝'),
  'security.md': spec('shield', '#d14b4b', 'SEC', '🛡️'),
  'makefile': MAKE,
  'gnumakefile': MAKE,
  'cmakelists.txt': spec('hammer', '#3f9a4d', 'CMK', '🔨'),
  'justfile': MAKE,
  'package.json': spec('package', '#e11d48', 'PKG', '📦', { short: 'NPM' }),
  'package-lock.json': LOCK,
  'yarn.lock': LOCK,
  'pnpm-lock.yaml': LOCK,
  'bun.lockb': LOCK,
  'bun.lock': LOCK,
  'cargo.lock': LOCK,
  'composer.lock': LOCK,
  'gemfile.lock': LOCK,
  'poetry.lock': LOCK,
  'pipfile.lock': LOCK,
  'go.sum': LOCK,
  'flake.lock': LOCK,
  'gemfile': spec('gem', '#cc342d', 'GEM', '💎', { short: 'RB' }),
  'rakefile': spec('gem', '#cc342d', 'RAKE', '💎', { short: 'RB' }),
  'requirements.txt': PY_PKG,
  'pyproject.toml': PY_PKG,
  'pipfile': PY_PKG,
  'setup.py': PY_PKG,
  'go.mod': GO_MOD,
  'go.work': GO_MOD,
  '.prettierrc': PRETTIER,
  '.prettierignore': PRETTIER,
  '.eslintrc': ESLINT,
  '.eslintignore': ESLINT,
  '.stylelintrc': spec('shield-check', '#4b5563', 'LINT', '🧹', { short: 'SL' }),
  '.editorconfig': EDITOR,
  '.npmrc': spec('file-cog', '#e11d48', 'NPM', '⚙️'),
  '.nvmrc': spec('file-cog', '#5fa04e', 'NODE', '⚙️', { short: 'ND' }),
  '.node-version': spec('file-cog', '#5fa04e', 'NODE', '⚙️', { short: 'ND' }),
  '.babelrc': spec('file-cog', '#e8c547', 'BABL', '⚙️', { short: 'BB' }),
  '.browserslistrc': EDITOR,
  '.gitignore': spec('git-branch', '#f05032', 'GIT', '⚪'),
  '.gitattributes': spec('git-branch', '#f05032', 'GIT', '⚪'),
  '.gitmodules': spec('git-branch', '#f05032', 'GIT', '⚪'),
  '.gitkeep': spec('git-branch', '#94a3b8', 'GIT', '⚪'),
  '.gitlab-ci.yml': spec('workflow', '#e2662f', 'CI', '🦊'),
  '.travis.yml': spec('workflow', '#c43b51', 'CI', '🔁'),
  'jenkinsfile': spec('workflow', '#d24939', 'CI', '🔁'),
  'procfile': spec('server', '#7c5fc4', 'PROC', '🖥️', { short: 'PF' }),
  'vagrantfile': spec('server', '#1563ff', 'VAGR', '🖥️', { short: 'VG' }),
  '.htaccess': spec('file-cog', '#c2410c', 'HTAC', '⚙️', { short: 'HT' }),
  'robots.txt': spec('bot', '#64748b', 'BOT', '🤖'),
  'favicon.ico': spec('star', '#f59e0b', 'ICO', '⭐'),
  'netlify.toml': spec('cloud', '#21a6a6', 'NTLF', '☁️', { short: 'NF' }),
  'vercel.json': spec('triangle', '#9ca3af', 'VRCL', '▲', { short: 'VC' }),
  'angular.json': spec('file-cog', '#d32f45', 'NG', '🅰️'),
  'deno.json': spec('file-cog', '#5c6670', 'DENO', '🦕', { short: 'DN' }),
  'turbo.json': spec('zap', '#e5484d', 'TRBO', '⚡', { short: 'TB' }),
  'nx.json': spec('file-cog', '#5c7cfa', 'NX', '⚙️'),
  'renovate.json': spec('refresh-cw', '#2a8fbd', 'RNV', '🔄'),
  'license': spec('shield', '#eab308', 'LIC', '📜', { short: 'LIC', glyph: 'scale' }),
  'copying': spec('shield', '#eab308', 'LIC', '📜', { short: 'LIC', glyph: 'scale' }),
  'notice': spec('shield', '#eab308', 'LIC', '📜', { short: 'LIC', glyph: 'scale' }),
  'cargo.toml': spec('package', '#ea580c', 'PKG', '📦', { short: 'RS' }),
  'composer.json': spec('package', '#818cf8', 'PKG', '📦', { short: 'PHP' }),
};

/**
 * Configs de ferramentas: casa pelo prefixo "<nome>.config." ou "<nome>rc".
 * Ex.: vite.config.ts, tailwind.config.js, .eslintrc.json.
 */
export const CONFIG_PREFIXES = {
  vite: spec('zap', '#8a63f0', 'VITE', '⚡', { short: 'VI' }),
  vitest: spec('flask-conical', '#6fa83a', 'VTST', '🧪', { short: 'VT' }),
  next: spec('triangle', '#9ca3af', 'NEXT', '▲', { short: 'NX' }),
  nuxt: spec('triangle', '#2fbf84', 'NUXT', '⛰️', { short: 'NU' }),
  tailwind: spec('wind', '#21b5d6', 'TW', '🌬️'),
  postcss: spec('palette', '#dd3a0a', 'PCSS', '🎨', { short: 'PC' }),
  webpack: spec('box', '#5aa9e6', 'WPCK', '📦', { short: 'WP' }),
  rollup: spec('box', '#e8473b', 'RLUP', '📦', { short: 'RL' }),
  babel: spec('file-cog', '#e8c547', 'BABL', '⚙️', { short: 'BB' }),
  jest: spec('flask-conical', '#b8455a', 'JEST', '🧪', { short: 'JT' }),
  playwright: spec('flask-conical', '#2ea44f', 'PW', '🎭'),
  cypress: spec('flask-conical', '#6b7280', 'CY', '🧪'),
  svelte: spec('file-cog', '#f0582f', 'SVLT', '⚙️', { short: 'SV' }),
  astro: spec('rocket', '#f2722e', 'ASTR', '🚀', { short: 'AS' }),
  eslint: ESLINT,
  prettier: PRETTIER,
  stylelint: spec('shield-check', '#4b5563', 'LINT', '🧹', { short: 'SL' }),
  remix: spec('file-cog', '#6b7280', 'RMX', '💿'),
  drizzle: spec('database', '#b9d44a', 'DRZ', '💧'),
  electron: spec('atom', '#5fb6d2', 'ELEC', '⚛️', { short: 'EL' }),
  'electron-builder': spec('atom', '#5fb6d2', 'ELEC', '⚛️', { short: 'EL' }),
  karma: spec('flask-conical', '#3fb5a5', 'KRM', '🧪'),
};

const TEST_SPEC = spec('flask-conical', '#2fa86b', 'TEST', '🧪', { short: 'TST' });
const DTS_SPEC = spec('file-type', '#3178c6', 'D.TS', '🟦', { short: 'DTS' });
const STORY_SPEC = spec('book-open', '#e8508a', 'STRY', '📕', { short: 'SB' });

/* --------------------------------------------------------------------------
   Siglas curtas e glifos internos (temas novos)
   -------------------------------------------------------------------------- */
const SHORT_OVERRIDES = {
  JSON: '{}', JSON5: '{}', HTML: '<>', HTM: '<>', YAML: 'YML', TOML: 'TML', SCSS: 'SC', SASS: 'SA', LESS: 'LS',
  JAVA: 'JV', BASH: 'SH', FISH: 'SH', ZSH: 'SH', DOCX: 'DOC', XLSX: 'XLS', PPTX: 'PPT', JPEG: 'JPG', WEBP: 'IMG',
  AVIF: 'IMG', APNG: 'PNG', HEIC: 'IMG', HEIF: 'IMG', TIFF: 'TIF', WEBM: 'VID', FLAC: 'AUD', OPUS: 'AUD',
  CONF: 'CFG', LOCK: 'LCK', DOCK: 'DK', FILE: '', MJS: 'JS', CJS: 'JS', MTS: 'TS', CTS: 'TS',
};

const GLYPH_BY_ICON = {
  'file-code': 'code', globe: 'globe', palette: 'palette', braces: 'braces', 'file-cog': 'settings',
  'file-text': 'file-text', 'file-terminal': 'terminal', 'file-image': 'image', 'file-video-camera': 'film',
  'file-music': 'music', 'file-spreadsheet': 'table', presentation: 'presentation', 'file-archive': 'archive',
  database: 'database', 'git-branch': 'git-branch', package: 'package', lock: 'lock', layers: 'layers',
  shield: 'shield', 'file-key': 'key-round', container: 'container', 'scroll-text': 'scroll-text',
  'flask-conical': 'flask-conical', 'book-open': 'book-open', hammer: 'hammer', sparkles: 'sparkles',
  'shield-check': 'shield-check', zap: 'zap', wind: 'wind', triangle: 'triangle', box: 'box', type: 'type',
  binary: 'binary', 'app-window': 'app-window', 'key-round': 'key-round', 'git-compare': 'git-compare',
  'pen-tool': 'pen-tool', waypoints: 'waypoints', send: 'send', map: 'map', captions: 'captions',
  calendar: 'calendar', 'file-type': 'type', workflow: 'workflow', server: 'server', bot: 'bot', star: 'star',
  cloud: 'cloud', 'refresh-cw': 'refresh-cw', gem: 'gem', users: 'users', rocket: 'rocket', atom: 'atom',
};

/** Sigla de até 3 caracteres para selos pequenos. */
export function shortBadge(meta, ext = '') {
  if (meta.short !== undefined) return meta.short;
  const b = String(meta.badge || ext || '').toUpperCase();
  if (SHORT_OVERRIDES[b] !== undefined) return SHORT_OVERRIDES[b];
  return b.slice(0, 3);
}

/** Glifo Lucide pequeno usado dentro de formas preenchidas. */
export function innerGlyph(meta) {
  return meta.glyph || GLYPH_BY_ICON[meta.icon] || null;
}

/* --------------------------------------------------------------------------
   Resolução para os temas novos
   -------------------------------------------------------------------------- */
const TEST_RE = /\.(test|spec|e2e|cy)\.[a-z0-9]+$/;
const FALLBACK_COLOR = '#94a3b8';

/**
 * Resolve um nome de arquivo para { key, meta, ext }. `key` identifica a
 * aparência (cache de ícones por tema+key); `meta` traz icon, color, badge,
 * emoji, short e glyph.
 */
export function resolveFileKind(fileName = '') {
  const lower = String(fileName).toLowerCase();
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot + 1) : '';
  const done = (key, meta) => ({ key, ext, meta: { ...meta, short: shortBadge(meta, ext), glyph: innerGlyph(meta) } });

  if (EXTRA_SPECIAL_FILES[lower]) return done(`n:${lower}`, EXTRA_SPECIAL_FILES[lower]);
  if (SPECIAL_FILES[lower]) return done(`n:${lower}`, SPECIAL_FILES[lower]);
  if (lower.startsWith('.env') || lower.endsWith('.env')) return done('p:env', spec('file-key', '#d4a017', 'ENV', '🔐', { glyph: 'key-round' }));
  if (/^(license|licence|copying)([.-]|$)/.test(lower)) return done('n:license', EXTRA_SPECIAL_FILES.license);
  if (/^readme([.-]|$)/.test(lower)) return done('n:readme', README);
  if (/^changelog([.-]|$)/.test(lower)) return done('n:changelog', CHANGELOG);
  if (/^(docker|container)file([.-]|$)/.test(lower) || lower.endsWith('.dockerfile')) return done('n:dockerfile', DOCKER);
  if (/^(docker-)?compose\.[a-z0-9.-]*ya?ml$/.test(lower)) return done('n:compose', COMPOSE);
  if (/^\.(eslintrc|prettierrc|stylelintrc|babelrc)/.test(lower)) {
    const tool = lower.slice(1).replace(/rc.*$/, '');
    const s = CONFIG_PREFIXES[tool];
    if (s) return done(`c:${tool}`, s);
  }
  const cfg = /^([a-z0-9-]+)\.config\./.exec(lower);
  if (cfg && CONFIG_PREFIXES[cfg[1]]) return done(`c:${cfg[1]}`, CONFIG_PREFIXES[cfg[1]]);
  if (TEST_RE.test(lower)) return done('p:test', TEST_SPEC);
  if (lower.endsWith('.d.ts') || lower.endsWith('.d.mts') || lower.endsWith('.d.cts')) return done('p:dts', DTS_SPEC);
  if (/\.stories\.[a-z0-9]+$/.test(lower)) return done('p:story', STORY_SPEC);
  if (ext && FILE_MAP[ext]) return done(`e:${ext}`, FILE_MAP[ext]);
  return done(`x:${ext.slice(0, 4)}`, {
    icon: 'file', color: FALLBACK_COLOR, badge: ext ? ext.slice(0, 4).toUpperCase() : 'FILE',
    badgeBg: '#475569', badgeFg: '#e2e8f0', emoji: '📄', short: ext ? ext.slice(0, 3).toUpperCase() : '',
  });
}

/* --------------------------------------------------------------------------
   Tipos de pasta conhecidos (temas novos)
   -------------------------------------------------------------------------- */
// kind: { names, color (base vívida), glyph (mini ícone Lucide), folderIcon (variante Lucide), emoji }
export const FOLDER_KINDS = {
  src: { names: ['src', 'source', 'sources'], color: '#3aa0e8', glyph: 'code', folderIcon: 'folder-code', emoji: '💻' },
  lib: { names: ['lib', 'libs', 'library', 'packages', 'pkg'], color: '#4f86e8', glyph: 'library', folderIcon: 'folder-code', emoji: '📚' },
  test: { names: ['test', 'tests', '__tests__', 'spec', 'specs', 'e2e', '__mocks__', 'fixtures', 'cypress'], color: '#25a56b', glyph: 'flask-conical', folderIcon: 'folder-check', emoji: '🧪' },
  docs: { names: ['docs', 'doc', 'documentation', 'wiki', 'guides'], color: '#3d7ff0', glyph: 'book-open', folderIcon: 'folder-bookmark', emoji: '📖' },
  assets: { names: ['assets', 'images', 'img', 'imgs', 'public', 'static', 'media', 'icons', 'resources', 'res'], color: '#b05fe0', glyph: 'image', folderIcon: 'folder-heart', emoji: '🖼️' },
  components: { names: ['components', 'component', 'widgets', 'ui'], color: '#e8913a', glyph: 'component', folderIcon: 'folder-kanban', emoji: '🧩' },
  config: { names: ['config', 'configs', 'configuration', '.config', 'settings', 'env'], color: '#7c8aa0', glyph: 'settings', folderIcon: 'folder-cog', emoji: '⚙️' },
  scripts: { names: ['scripts', 'script', 'bin', 'tools', 'tooling', 'cli'], color: '#2fae9b', glyph: 'terminal', folderIcon: 'folder-code', emoji: '📜' },
  github: { names: ['.github', '.gitlab', '.circleci', '.husky', 'ci', '.ci', 'workflows'], color: '#e0553a', glyph: 'workflow', folderIcon: 'folder-git', emoji: '🐙' },
  git: { names: ['.git'], color: '#e0553a', glyph: 'git-branch', folderIcon: 'folder-git', emoji: '🌿' },
  vscode: { names: ['.vscode', '.idea', '.vs', '.devcontainer', '.claude', '.cursor'], color: '#2f8fd0', glyph: 'app-window', folderIcon: 'folder-cog', emoji: '🛠️' },
  node_modules: { names: ['node_modules', 'vendor', 'bower_components', 'jspm_packages', '.venv', 'venv', 'site-packages'], color: '#6b7c93', glyph: 'package', folderIcon: 'folder-archive', emoji: '📦' },
  dist: { names: ['dist', 'build', 'out', 'output', 'release', 'releases', 'target', '.next', '.nuxt', '.output'], color: '#9a5fd6', glyph: 'box', folderIcon: 'folder-output', emoji: '🏗️' },
  api: { names: ['api', 'apis', 'server', 'backend', 'routes', 'controllers', 'endpoints', 'services', 'ipc'], color: '#d64f8a', glyph: 'plug', folderIcon: 'folder-input', emoji: '🔌' },
  styles: { names: ['styles', 'style', 'css', 'scss', 'sass', 'less', 'theme', 'themes'], color: '#e24f9c', glyph: 'palette', folderIcon: 'folder-heart', emoji: '🎨' },
  utils: { names: ['utils', 'util', 'helpers', 'helper', 'shared', 'common', 'core'], color: '#c9a227', glyph: 'wrench', folderIcon: 'folder-cog', emoji: '🔧' },
  hooks: { names: ['hooks', 'composables', 'mixins'], color: '#18a0b0', glyph: 'anchor', folderIcon: 'folder-symlink', emoji: '🪝' },
  pages: { names: ['pages', 'app', 'views', 'screens', 'layouts', 'templates', 'routes-ui'], color: '#4a8fe0', glyph: 'panels-top-left', folderIcon: 'folder-tree', emoji: '📄' },
  migrations: { names: ['migrations', 'migration', 'seeds', 'seeders'], color: '#c97a2f', glyph: 'arrow-up-down', folderIcon: 'folder-sync', emoji: '🔀' },
  db: { names: ['db', 'database', 'databases', 'prisma', 'sql', 'models', 'schema', 'schemas', 'entities'], color: '#d0a21c', glyph: 'database', folderIcon: 'folder-key', emoji: '🗃️' },
  i18n: { names: ['i18n', 'locales', 'locale', 'lang', 'langs', 'translations'], color: '#3faa9a', glyph: 'languages', folderIcon: 'folder', emoji: '🌍' },
  fonts: { names: ['fonts', 'font'], color: '#e2455f', glyph: 'type', folderIcon: 'folder', emoji: '🔤' },
  store: { names: ['store', 'stores', 'state', 'redux', 'context', 'contexts'], color: '#8b6cf0', glyph: 'boxes', folderIcon: 'folder-kanban', emoji: '🗂️' },
  docker: { names: ['docker', '.docker', 'k8s', 'kubernetes', 'helm', 'infra', 'deploy', 'terraform'], color: '#2f9fd8', glyph: 'container', folderIcon: 'folder-cog', emoji: '🐳' },
  logs: { names: ['logs', 'log', 'tmp', 'temp', '.cache', 'cache', 'coverage'], color: '#8a94a6', glyph: 'scroll-text', folderIcon: 'folder-clock', emoji: '🧾' },
  types: { names: ['types', 'typings', '@types', 'interfaces'], color: '#3178c6', glyph: 'braces', folderIcon: 'folder-code', emoji: '🔷' },
};

const FOLDER_NAME_INDEX = new Map();
for (const [id, kind] of Object.entries(FOLDER_KINDS)) {
  for (const n of kind.names) FOLDER_NAME_INDEX.set(n, id);
}

/** Nome de pasta → { id, ...kind } ou null. */
export function resolveFolderKind(folderName = '') {
  const id = FOLDER_NAME_INDEX.get(String(folderName).toLowerCase());
  return id ? { id, ...FOLDER_KINDS[id] } : null;
}

/**
 * Ids válidos de tema de ícones (setting `iconTheme`).
 *
 * Espelho de src/renderer/icon-themes/registry.js (ESM, renderer); o teste
 * unitário icon-themes.test.js garante que as duas listas batem.
 */

const DEFAULT_ICON_THEME = 'lucide-color';

const ICON_THEME_IDS = Object.freeze([
  'lucide-color', 'lucide-minimal', 'badges', 'emoji',
  'agzos-duotone', 'agzos-solid', 'neon', 'pastel', 'terroso', 'monocromatico', 'mono-claro', 'mono-escuro',
  'acento', 'alto-contraste', 'siglas-quadradas', 'siglas-redondas', 'hexagonos', 'etiquetas', 'etiquetas-acento',
  'pontos', 'minimal-fino', 'negrito', 'sepia', 'grafite', 'escala-cinza', 'oceano', 'floresta', 'por-do-sol',
  'cyber', 'retro-8bit', 'papel', 'giz', 'blueprint', 'vitral', 'doce', 'metalico', 'aurora', 'noturno',
  'arco-iris', 'emoji-tipos',
]);

const VALID = new Set(ICON_THEME_IDS);

/** Id inexistente, vazio ou de outro tipo → tema padrão. */
function normalizeIconTheme(value) {
  return typeof value === 'string' && VALID.has(value) ? value : DEFAULT_ICON_THEME;
}

module.exports = { DEFAULT_ICON_THEME, ICON_THEME_IDS, normalizeIconTheme };

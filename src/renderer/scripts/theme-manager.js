/**
 * Tema e aparência do app (1.2.1).
 *
 * Fonte única: window.AgzosThemes (src/renderer/themes/registry.js). Daqui saem
 *  - as variáveis CSS, gravadas direto no <body> (style), e as classes
 *    `theme-<id>` / `theme-mode-<dark|light>`;
 *  - o tema do Monaco (defineTheme + setTheme), ligado por attachMonaco();
 *  - o tema do xterm (getXtermTheme), repintado no evento `agzos:theme-changed`;
 *  - fonte, densidade e raio dos cantos da interface.
 *
 * settings.theme é o id escolhido; settings.appearance guarda followSystem,
 * family, accentColor, uiFontSize, density e radius (normalizados no main).
 */

const Themes = window.AgzosThemes;
const State = window.AgzosState;

export const APPEARANCE_DEFAULTS = Object.freeze({
  followSystem: false, family: 'agzos', accentColor: '', uiFontSize: 13, density: 'comfortable', radius: 'soft',
});

let monaco = null;
let current = null; // tema resolvido em uso (com destaque personalizado)
let previewing = false;
let mql = null;

export function getAppearance() {
  return { ...APPEARANCE_DEFAULTS, ...(State.settings?.appearance || {}) };
}

export function systemPrefersDark() {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { return true; }
}

/** Id do tema que deve estar na tela agora (considera "Seguir o sistema"). */
export function effectiveThemeId() {
  const a = getAppearance();
  if (a.followSystem) return Themes.variantFor(a.family, systemPrefersDark() ? 'dark' : 'light');
  const id = State.settings?.theme;
  return Themes.isThemeId(id) ? id : Themes.DEFAULT_THEME;
}

function resolve(id) {
  const base = Themes.getTheme(id) || Themes.getTheme(Themes.DEFAULT_THEME);
  return Themes.withAccent(base, getAppearance().accentColor);
}

export function monacoThemeName(theme = current) {
  if (!theme) return Themes.DEFAULT_THEME;
  return theme.customAccent ? `${theme.id}--${theme.customAccent.slice(1).toLowerCase()}` : theme.id;
}

/** Define no Monaco o tema `id` (para quem precisa trocar por um instante, ex.: Snap). */
export function ensureMonacoTheme(id) {
  if (!monaco) return null;
  const theme = id === current?.id ? current : resolve(id);
  const name = monacoThemeName(theme);
  monaco.editor.defineTheme(name, Themes.monacoTheme(theme));
  return name;
}

function applyMonaco() {
  if (!monaco || !current) return;
  const name = monacoThemeName(current);
  monaco.editor.defineTheme(name, Themes.monacoTheme(current));
  monaco.editor.setTheme(name);
}

/** editor.js chama ao carregar o Monaco. */
export function attachMonaco(m) {
  monaco = m;
  if (!current) current = resolve(effectiveThemeId());
  applyMonaco();
}

function applyUiPrefs(a) {
  const body = document.body;
  body.style.setProperty('--ui-font-size', `${a.uiFontSize}px`);
  body.classList.remove('density-compact', 'density-comfortable', 'radius-square', 'radius-soft', 'radius-round');
  body.classList.add(`density-${a.density}`, `radius-${a.radius}`);
}

function paint(id) {
  current = resolve(id);
  const body = document.body;
  for (const [k, v] of Object.entries(Themes.cssVars(current))) body.style.setProperty(k, v);
  body.className = `${body.className.replace(/\btheme-[\w-]+/g, '').replace(/\s+/g, ' ').trim()} theme-${current.id} theme-mode-${current.mode}`.trim();
  body.dataset.theme = current.id;
  applyMonaco();
  window.dispatchEvent(new CustomEvent('agzos:theme-changed', { detail: { id: current.id, mode: current.mode } }));
}

/** Aplica o tema efetivo e as preferências de interface de State.settings. */
export function applyAppearance() {
  previewing = false;
  applyUiPrefs(getAppearance());
  paint(effectiveThemeId());
}

function save() {
  return window.agzos?.settings?.save?.(State.settings);
}

/** Prévia ao vivo (não grava). restorePreview() volta ao tema salvo. */
export function previewTheme(id) {
  if (!Themes.isThemeId(id)) return;
  previewing = true;
  paint(id);
}

export function restorePreview() {
  if (previewing) applyAppearance();
}

/**
 * Escolhe o tema `id` e grava. A família passa a ser a dele; com "Seguir o
 * sistema" ligado e o tema no modo oposto ao do SO, "Seguir o sistema" é desligado.
 */
export async function setTheme(id, { persist = true } = {}) {
  if (!Themes.isThemeId(id)) id = Themes.DEFAULT_THEME;
  const theme = Themes.getTheme(id);
  const a = getAppearance();
  const systemMode = systemPrefersDark() ? 'dark' : 'light';
  State.settings.theme = id;
  State.settings.appearance = {
    ...a,
    family: theme.family,
    followSystem: a.followSystem && theme.mode === systemMode,
  };
  applyAppearance();
  if (persist) await save();
  return id;
}

/** Troca para a variante clara/escura da mesma família. */
export function toggleMode() {
  const next = Themes.toggleMode(effectiveThemeId());
  const a = getAppearance();
  if (a.followSystem) State.settings.appearance = { ...a, followSystem: false };
  return setTheme(next);
}

/** Atualiza campos de settings.appearance, aplica e grava. */
export async function setAppearance(patch) {
  const prev = getAppearance();
  const next = { ...prev, ...patch };
  if (patch && 'accentColor' in patch) next.accentColor = Themes.normalizeAccent(patch.accentColor);
  State.settings.appearance = next;
  if (prev.followSystem && patch?.followSystem === false) {
    // Desligou "Seguir o sistema": fica no tema que estava na tela.
    State.settings.theme = effectiveThemeIdFor({ ...next, followSystem: true });
  } else if (patch && 'family' in patch && !next.followSystem) {
    // Trocou a família sem "Seguir o sistema": mesma família, no modo que está na tela.
    State.settings.theme = Themes.variantFor(next.family, currentTheme().mode);
  }
  applyAppearance();
  await save();
}

function effectiveThemeIdFor(a) {
  return Themes.variantFor(a.family, systemPrefersDark() ? 'dark' : 'light');
}

export function currentTheme() {
  return current || resolve(effectiveThemeId());
}

export function getXtermTheme() {
  return Themes.xtermTheme(currentTheme());
}

/** Liga o "Seguir o sistema" à mudança de tema do SO. Chamar uma vez no boot. */
export function setupThemeManager() {
  if (!mql) {
    try {
      mql = window.matchMedia('(prefers-color-scheme: dark)');
      mql.addEventListener('change', () => {
        if (getAppearance().followSystem && !previewing) applyAppearance();
      });
    } catch { /* sem matchMedia */ }
  }
  applyAppearance();
  window.AgzosTheme = {
    list: () => Themes.THEMES.map((t) => ({ id: t.id, label: t.label, mode: t.mode, family: t.family })),
    current: () => ({ id: currentTheme().id, mode: currentTheme().mode, monaco: monacoThemeName() }),
    setTheme, toggleMode, previewTheme, restorePreview, setAppearance, applyAppearance,
  };
}

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const load = async () => ({
  registry: await import('../../src/renderer/icon-themes/registry.js'),
  render: await import('../../src/renderer/icon-themes/render.js'),
  files: await import('../../src/renderer/icon-themes/file-map.js'),
});

const FILE_NAMES = [
  'index.js', 'App.tsx', 'main.ts', 'App.vue', 'Card.svelte', 'page.astro', 'main.go', 'lib.rs', 'Main.java', 'App.kt',
  'View.swift', 'index.php', 'app.rb', 'Program.cs', 'main.cpp', 'util.c', 'util.h', 'build.sh', 'setup.ps1', 'run.bat',
  'config.yml', 'Cargo.toml', 'php.ini', 'pom.xml', 'data.csv', 'notes.ipynb', 'schema.prisma', 'query.graphql', 'seed.sql', 'package.json',
  'tsconfig.json', 'Dockerfile', 'docker-compose.yml', '.env.local', '.gitignore', 'README.md', 'LICENSE', 'vite.config.ts', 'Makefile', 'yarn.lock',
];
const FOLDER_NAMES = [
  'src', 'lib', 'tests', 'docs', 'assets', 'components', 'config', 'scripts', '.github', '.vscode',
  'node_modules', 'dist', 'api', 'styles', 'utils', 'hooks', 'pages', 'migrations', 'db', 'qualquer-coisa',
];

test('registro: ≥ 34 temas, ids únicos e todos os campos', async () => {
  const { registry } = await load();
  const list = registry.ICON_THEME_REGISTRY;
  assert.ok(list.length >= 34, `só ${list.length} temas`);
  assert.equal(new Set(list.map((t) => t.id)).size, list.length, 'ids repetidos');
  assert.equal(new Set(list.map((t) => t.label)).size, list.length, 'nomes repetidos');
  const styles = new Set(registry.ICON_STYLES.map((s) => s.id));
  for (const t of list) {
    for (const k of ['id', 'label', 'description', 'style', 'palette', 'folders']) {
      assert.ok(typeof t[k] === 'string' && t[k].length > 0, `${t.id}.${k}`);
    }
    assert.ok(/^[a-z0-9-]+$/.test(t.id), t.id);
    assert.ok(styles.has(t.style), `${t.id}: estilo ${t.style}`);
    assert.ok(registry.PALETTES[t.palette], `${t.id}: paleta ${t.palette}`);
    assert.ok(registry.FOLDER_MODES.includes(t.folders), `${t.id}: pastas ${t.folders}`);
  }
  assert.ok(list.filter((t) => !t.legacy).length >= 30, 'pelo menos 30 temas novos');
});

test('registro: os 4 temas originais continuam com os mesmos ids', async () => {
  const { registry } = await load();
  for (const id of ['lucide-color', 'lucide-minimal', 'badges', 'emoji']) {
    assert.equal(registry.getIconThemeDef(id).id, id);
    assert.equal(registry.getIconThemeDef(id).legacy, true);
  }
  assert.equal(registry.getIconThemeDef('nao-existe').id, 'lucide-color');
  assert.equal(registry.normalizeIconThemeId('nao-existe'), 'lucide-color');
});

test('registro: estilos, paletas e modos de pasta variados', async () => {
  const { registry } = await load();
  const list = registry.ICON_THEME_REGISTRY;
  assert.ok(new Set(list.map((t) => t.style)).size >= 12);
  assert.ok(new Set(list.map((t) => t.palette)).size >= 18);
  assert.deepEqual(new Set(list.map((t) => t.folders)), new Set(registry.FOLDER_MODES));
});

test('todo tema renderiza 40 arquivos e 20 pastas (abertas e fechadas) sem lançar', async () => {
  const { registry, render } = await load();
  for (const t of registry.ICON_THEME_REGISTRY) {
    for (const name of FILE_NAMES) {
      const d = render.describeFileIcon(t.id, name);
      assert.ok(d.key && d.className.includes('tree-icon'), `${t.id} ${name}`);
      assert.ok(d.html || d.text, `${t.id} ${name}: sem conteúdo`);
      if (d.html) assert.ok(!d.html.includes('undefined') && !d.html.includes('NaN'), `${t.id} ${name}: ${d.html}`);
    }
    for (const name of FOLDER_NAMES) {
      for (const open of [false, true]) {
        const d = render.describeFolderIcon(t.id, name, open);
        assert.ok(d.html || d.text, `${t.id} ${name}`);
        if (d.html) assert.ok(!d.html.includes('undefined') && !d.html.includes('NaN'), `${t.id} ${name}: ${d.html}`);
      }
    }
  }
});

test('glifos usados pelos temas existem no sprite do Lucide', async () => {
  const { registry, render } = await load();
  const sprite = fs.readFileSync(path.join(__dirname, '../../node_modules/lucide-static/sprite.svg'), 'utf-8');
  const ids = new Set([...sprite.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]));
  const used = new Set();
  for (const t of registry.ICON_THEME_REGISTRY) {
    for (const n of FILE_NAMES) for (const m of (render.describeFileIcon(t.id, n).html || '').matchAll(/href="#([^"]+)"/g)) used.add(m[1]);
    for (const n of FOLDER_NAMES) {
      for (const open of [false, true]) {
        for (const m of (render.describeFolderIcon(t.id, n, open).html || '').matchAll(/href="#([^"]+)"/g)) used.add(m[1]);
      }
    }
  }
  const { FOLDER_KINDS, FILE_MAP, EXTRA_SPECIAL_FILES } = (await load()).files;
  for (const k of Object.values(FOLDER_KINDS)) { used.add(k.glyph); used.add(k.folderIcon); }
  for (const m of [...Object.values(FILE_MAP), ...Object.values(EXTRA_SPECIAL_FILES)]) used.add(m.icon);
  const missing = [...used].filter((n) => !ids.has(n));
  assert.deepEqual(missing, []);
});

test('temas legados mantêm a marcação anterior', async () => {
  const { render } = await load();
  const c = render.describeFileIcon('lucide-color', 'app.js');
  assert.equal(c.className, 'tree-icon svg-icon');
  assert.equal(c.color, '#f7df1e');
  assert.ok(c.html.includes('href="#file-code"') && c.html.includes('width="15"'));
  assert.equal(render.describeFileIcon('lucide-minimal', 'app.js').color, undefined);
  const b = render.describeFileIcon('badges', 'app.ts');
  assert.deepEqual([b.className, b.text, b.bg, b.color], ['tree-icon tree-badge', 'TS', '#3178c6', '#ffffff']);
  assert.equal(render.describeFileIcon('emoji', 'a.py').text, '🐍');
  assert.equal(render.describeFolderIcon('emoji', 'src', true).text, '📂');
  assert.equal(render.describeFolderIcon('badges', 'src', false).color, '#f59e0b');
});

test('cache: mesma aparência → mesma chave; tipos diferentes → chaves diferentes', async () => {
  const { render } = await load();
  assert.equal(render.describeFileIcon('agzos-solid', 'a.js').key, render.describeFileIcon('agzos-solid', 'outro.js').key);
  assert.notEqual(render.describeFileIcon('agzos-solid', 'a.js').key, render.describeFileIcon('agzos-solid', 'a.ts').key);
  assert.notEqual(render.describeFolderIcon('hexagonos', 'src', false).key, render.describeFolderIcon('hexagonos', 'src', true).key);
});

test('cobertura: extensões e nomes especiais pedidos', async () => {
  const { files } = await load();
  const known = (name) => files.resolveFileKind(name).meta.icon !== 'file';
  const exts = ['vue', 'svelte', 'astro', 'go', 'rs', 'java', 'kt', 'swift', 'php', 'rb', 'cs', 'cpp', 'c', 'h', 'sh', 'ps1', 'bat',
    'yml', 'yaml', 'toml', 'ini', 'xml', 'csv', 'ipynb', 'sql', 'prisma', 'graphql', 'png', 'jpg', 'svg', 'mp4', 'mp3', 'wav', 'pdf',
    'docx', 'xlsx', 'pptx', 'woff2', 'ttf', 'otf', 'lock', 'log', 'wasm', 'pem', 'diff', 'tf', 'lua', 'dart', 'scala'];
  for (const e of exts) assert.ok(known(`arquivo.${e}`), e);
  const specials = {
    'package.json': 'package', 'tsconfig.json': 'file-cog', Dockerfile: 'container', 'docker-compose.yml': 'container',
    '.env': 'file-key', '.env.production': 'file-key', '.gitignore': 'git-branch', 'README.md': 'book-open', LICENSE: 'shield',
    'vite.config.ts': 'zap', 'next.config.mjs': 'triangle', 'tailwind.config.js': 'wind', '.prettierrc': 'sparkles',
    '.eslintrc.json': 'shield-check', 'eslint.config.js': 'shield-check', Makefile: 'hammer', 'pnpm-lock.yaml': 'lock',
    'Cargo.lock': 'lock', 'app.test.ts': 'flask-conical', 'types.d.ts': 'file-type',
  };
  for (const [name, icon] of Object.entries(specials)) assert.equal(files.resolveFileKind(name).meta.icon, icon, name);
  assert.equal(files.resolveFolderKind('Tests').id, 'test');
  assert.equal(files.resolveFolderKind('.github').id, 'github');
  assert.equal(files.resolveFolderKind('zzz'), null);
  for (const n of FOLDER_NAMES.slice(0, -1)) assert.ok(files.resolveFolderKind(n), n);
});

test('siglas curtas cabem no selo (≤ 3 caracteres)', async () => {
  const { files } = await load();
  for (const n of FILE_NAMES) assert.ok([...files.resolveFileKind(n).meta.short].length <= 3, n);
  for (const ext of Object.keys(files.FILE_MAP)) assert.ok([...files.resolveFileKind(`a.${ext}`).meta.short].length <= 3, ext);
});

test('setting iconTheme: lista do main bate com o registro e normaliza', async () => {
  const { registry } = await load();
  const { ICON_THEME_IDS, normalizeIconTheme } = require('../../src/main/lib/icon-theme-ids');
  assert.deepEqual([...ICON_THEME_IDS], registry.ICON_THEME_REGISTRY.map((t) => t.id));
  assert.equal(normalizeIconTheme('aurora'), 'aurora');
  assert.equal(normalizeIconTheme('inexistente'), 'lucide-color');
  assert.equal(normalizeIconTheme(42), 'lucide-color');
  assert.equal(normalizeIconTheme(undefined), 'lucide-color');

  const { loadSettings } = require('../../src/main/lib/settings');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-icons-'));
  const p = path.join(dir, 'settings.json');
  try {
    fs.writeFileSync(p, JSON.stringify({ iconTheme: 'tema-que-nao-existe' }));
    assert.equal(loadSettings(p).iconTheme, 'lucide-color');
    fs.writeFileSync(p, JSON.stringify({ iconTheme: 'hexagonos' }));
    assert.equal(loadSettings(p).iconTheme, 'hexagonos');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

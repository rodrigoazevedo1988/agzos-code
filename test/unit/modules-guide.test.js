// Guia dos Módulos Agzos (modal expandido): filtro, estado, âncoras da ajuda e capturas.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..', '..');
const load = () => import(pathToFileURL(path.join(ROOT, 'src/renderer/scripts/modules-guide.js')).href);
const loadUtils = () => import(pathToFileURL(path.join(ROOT, 'src/renderer/scripts/help-center-utils.js')).href);

const ITEMS = [
  { def: { id: 'broom', label: 'Vassoura de Produção', description: 'Remove console.*' }, state: 'on' },
  { def: { id: 'envVault', label: 'Cofre .env', description: 'Valores mascarados' }, state: 'off' },
  { def: { id: 'sandbox', label: 'Sandbox de Componentes', description: 'React', comingSoon: true }, state: 'soon' },
];

test('moduleState: Em breve > habilitado/desabilitado', async () => {
  const { moduleState, STATE_LABELS } = await load();
  assert.equal(moduleState({ comingSoon: true }, true), 'soon');
  assert.equal(moduleState({}, true), 'on');
  assert.equal(moduleState({}, false), 'off');
  assert.deepEqual(STATE_LABELS, { on: 'Habilitado', off: 'Desabilitado', soon: 'Em breve' });
});

test('filterModules: filtro por estado e busca sem acento em nome, resumo e comandos', async () => {
  const { filterModules } = await load();
  const ids = (r) => r.map((x) => x.def.id);
  assert.deepEqual(ids(filterModules(ITEMS)), ['broom', 'envVault', 'sandbox']);
  assert.deepEqual(ids(filterModules(ITEMS, { filter: 'on' })), ['broom']);
  assert.deepEqual(ids(filterModules(ITEMS, { filter: 'off' })), ['envVault']);
  assert.deepEqual(ids(filterModules(ITEMS, { filter: 'soon' })), ['sandbox']);
  assert.deepEqual(ids(filterModules(ITEMS, { query: 'PRODUCAO' })), ['broom']);
  assert.deepEqual(ids(filterModules(ITEMS, { query: 'stage' })), ['envVault'], 'comando "Verificar segredos no stage"');
  assert.deepEqual(ids(filterModules(ITEMS, { query: 'cofre', filter: 'on' })), []);
});

test('todo guia aponta para uma seção que existe em modulos.md', async () => {
  const { MODULE_GUIDE } = await load();
  const { slugifyHeading } = await loadUtils();
  const md = fs.readFileSync(path.join(ROOT, 'src/renderer/help/modulos.md'), 'utf-8');
  const anchors = new Set([...md.matchAll(/^#{1,4}\s+(.+)$/gm)].map((m) => slugifyHeading(m[1])));
  for (const [id, g] of Object.entries(MODULE_GUIDE)) {
    const [slug, anchor] = g.help.split('#');
    assert.equal(slug, 'modulos', id);
    assert.ok(anchors.has(anchor), `${id}: âncora #${anchor} em modulos.md`);
  }
});

test('todo módulo disponível tem captura PNG < 200 KB; Em breve não tem', async () => {
  const { MODULE_GUIDE } = await load();
  for (const [id, g] of Object.entries(MODULE_GUIDE)) {
    if (id === 'sandbox') { assert.equal(g.shot, null); continue; }
    assert.equal(g.shot, `img/modulos/${id}.png`);
    const file = path.join(ROOT, 'src/renderer/help', g.shot);
    assert.ok(fs.existsSync(file), `${id}: ${g.shot} existe`);
    const buf = fs.readFileSync(file);
    assert.equal(buf.subarray(1, 4).toString(), 'PNG', `${id}: é PNG`);
    assert.ok(buf.length < 200 * 1024, `${id}: ${buf.length} bytes < 200 KB`);
  }
});

test('cada módulo registrado no renderer tem guia', async () => {
  const { MODULE_GUIDE } = await load();
  const dir = path.join(ROOT, 'src/renderer/scripts');
  const files = [...fs.readdirSync(dir).map((f) => path.join(dir, f)), ...fs.readdirSync(path.join(dir, 'mods')).map((f) => path.join(dir, 'mods', f))]
    .filter((f) => f.endsWith('.js'));
  const ids = new Set();
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf-8');
    const consts = Object.fromEntries([...src.matchAll(/const (KEY|ID) = '([^']+)'/g)].map((m) => [m[1], m[2]]));
    for (const m of src.matchAll(/registerModule\(\{\s*id:\s*('([^']+)'|(KEY|ID))/g)) ids.add(m[2] || consts[m[3]]);
  }
  assert.ok(ids.size >= 12, `achou ${ids.size} módulos`);
  for (const id of ids) assert.ok(MODULE_GUIDE[id], `guia para ${id}`);
});

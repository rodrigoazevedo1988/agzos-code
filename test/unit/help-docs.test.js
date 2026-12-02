// Central de Ajuda: leitura dos .md de src/renderer/help (frontmatter, lista, slug seguro) e IPC help:*.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseFrontmatter, listDocs, readDoc, isValidSlug, HELP_DIR } = require('../../src/main/lib/help-docs');
const { register } = require('../../src/main/ipc/help');

function tmpHelp(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-help-'));
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  return dir;
}

test('parseFrontmatter: lê title/category/order e devolve o corpo', () => {
  const { meta, body } = parseFrontmatter('---\ntitle: "Módulos: visão geral"\ncategory: Módulos\norder: 3\n---\n\n# Oi\ntexto');
  assert.deepEqual(meta, { title: 'Módulos: visão geral', category: 'Módulos', order: 3 });
  assert.equal(body, '# Oi\ntexto');
});

test('parseFrontmatter: sem frontmatter, CRLF e aspas simples', () => {
  assert.deepEqual(parseFrontmatter('# Só texto'), { meta: {}, body: '# Só texto' });
  const r = parseFrontmatter("---\r\ntitle: 'A'\r\norder: x\r\n---\r\ncorpo");
  assert.equal(r.meta.title, 'A');
  assert.equal(r.meta.order, undefined, 'order não numérico é ignorado');
  assert.equal(r.body, 'corpo');
});

test('isValidSlug: só minúsculas, dígitos e hífen', () => {
  assert.ok(isValidSlug('central-de-ajuda'));
  assert.ok(isValidSlug('modulos2'));
  for (const bad of ['', '../x', 'a/b', 'A', 'a.md', '-a', 'a b', null, 12]) assert.equal(isValidSlug(bad), false, String(bad));
});

test('listDocs: descobre os .md, usa o 1º título como fallback e ordena por categoria/ordem', () => {
  const dir = tmpHelp({
    'b.md': '---\ntitle: B\ncategory: Editor\norder: 2\n---\nconteúdo B',
    'a.md': '---\ntitle: A\ncategory: Editor\norder: 1\n---\nconteúdo A',
    'sem-meta.md': '# Título do H1\n\nTexto',
    'Invalido.md': '# ignorado (slug inválido)',
    'nota.txt': 'não é markdown',
  });
  fs.mkdirSync(path.join(dir, 'img'));
  const docs = listDocs(dir);
  assert.deepEqual(docs.map((d) => d.slug), ['a', 'b', 'sem-meta']);
  assert.equal(docs[0].text, 'conteúdo A');
  const semMeta = docs.find((d) => d.slug === 'sem-meta');
  assert.equal(semMeta.title, 'Título do H1');
  assert.equal(semMeta.category, 'Geral');
  assert.equal(semMeta.order, 999);
});

test('listDocs: pasta inexistente → []', () => {
  assert.deepEqual(listDocs(path.join(os.tmpdir(), 'nao-existe-agzos-help')), []);
});

test('readDoc: devolve o doc; slug inválido ou ausente → null', () => {
  const dir = tmpHelp({ 'x.md': '---\ntitle: X\n---\ncorpo' });
  assert.equal(readDoc(dir, 'x').title, 'X');
  assert.equal(readDoc(dir, 'x').text, 'corpo');
  assert.equal(readDoc(dir, '../x'), null);
  assert.equal(readDoc(dir, 'y'), null);
});

test('HELP_DIR aponta para src/renderer/help e os docs do app têm frontmatter', () => {
  assert.equal(HELP_DIR, path.join(__dirname, '..', '..', 'src', 'renderer', 'help'));
  const docs = listDocs();
  for (const slug of ['central-de-ajuda', 'modulos']) {
    const d = docs.find((x) => x.slug === slug);
    assert.ok(d, `${slug}.md existe`);
    assert.ok(d.title && d.category && Number.isFinite(d.order), `${slug} tem title/category/order`);
  }
});

test('IPC help:list e help:read', async () => {
  const dir = tmpHelp({ 'x.md': '---\ntitle: X\ncategory: C\norder: 1\n---\ncorpo' });
  const handlers = {};
  register({ handle: (ch, fn) => { handlers[ch] = fn; } }, { dir });
  assert.deepEqual(Object.keys(handlers).sort(), ['help:list', 'help:read']);
  const list = await handlers['help:list']({});
  assert.equal(list.length, 1);
  assert.equal(list[0].slug, 'x');
  assert.equal((await handlers['help:read']({}, 'x')).text, 'corpo');
  assert.equal(await handlers['help:read']({}, '../../etc/passwd'), null);
});

const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launchApp } = require('./helpers');
const { createSshServer, generateKey } = require('../fixtures/ssh-server');
const kh = require('../../src/main/remote/known-hosts');

// 1.2.6: abrir arquivo em pasta remota (SSH) — idas ao host por abertura, com latência
// simulada de 80 ms por requisição SFTP (e por exec). Antes (1.2.5): app.js 641 ms /
// 4 idas + releitura completa pela Vassoura; arquivo de 1,2 MB 4,1 s / ~40 idas; poll
// de mudanças externas um stat por vez.

const userKey = generateKey();
const LATENCY = 80;
const BIG_LINE = '// linha de um arquivo grande do projeto remoto\n';

function makeRemoteRoot() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-e2e-ropen-')));
  const proj = path.join(root, 'proj');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  for (let i = 0; i < 6; i++) fs.writeFileSync(path.join(proj, 'src', `m${i}.js`), `const m${i} = ${i};\n`.repeat(200));
  fs.writeFileSync(path.join(proj, 'app.js'), 'const remoto = 1;\n'.repeat(400));
  fs.writeFileSync(path.join(proj, 'grande.js'), BIG_LINE.repeat(24000)); // ~1,2 MB
  return { root, proj };
}

function makeHome(server) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agzos-e2e-ropen-home-'));
  const ssh = path.join(home, '.ssh');
  fs.mkdirSync(ssh, { mode: 0o700 });
  fs.writeFileSync(path.join(ssh, 'config'), ['Host fixture', '  HostName 127.0.0.1', '  User deploy', `  Port ${server.port}`, ''].join('\n'), { mode: 0o600 });
  fs.writeFileSync(path.join(ssh, 'id_ed25519'), userKey.private, { mode: 0o600 });
  fs.writeFileSync(path.join(ssh, 'known_hosts'), kh.formatEntry('127.0.0.1', server.port, server.hostPublic));
  return home;
}

/** Idas ao host: pedidos com menos de latência/2 entre si saem juntos (CLOSE não é esperado). */
function roundTrips(log) {
  let trips = 0;
  let last = -Infinity;
  for (const e of log) {
    if (e.op === 'CLOSE') continue;
    if (e.t - last > LATENCY / 2) trips++;
    last = e.t;
  }
  return trips;
}

test('pasta remota: abrir arquivo em poucas idas ao host, leitura grande em paralelo, poll em lote', async () => {
  test.setTimeout(150000);
  const { root, proj } = makeRemoteRoot();
  const server = createSshServer({ root, users: { deploy: { publicKeys: [userKey.public] } } });
  await server.listen();
  const home = makeHome(server);
  const { app, page, errors } = await launchApp({
    settings: { welcomeSeen: true, onboardingCompleted: true },
    env: { HOME: home, SSH_AUTH_SOCK: '', AGZOS_REMOTE_RETRY_MS: '150' },
  });
  const rootUri = `ssh://fixture${proj}`;
  try {
    await page.click('#status-remote-host');
    await page.locator('li[data-pick-id="host:fixture"]').click();
    await page.locator('#remote-browser-list li[data-name="proj"]').click({ timeout: 15000 });
    await page.locator('#remote-browser-open').click();
    await expect.poll(() => page.evaluate(() => window.AgzosState.workspaceRoot)).toBe(rootUri);
    await expect(page.locator('.tree-node[data-path$="/proj/app.js"]')).toBeVisible();
    await page.locator('.tree-node[data-path$="/proj/src"]').click();
    await expect(page.locator('.tree-node[data-path$="/src/m0.js"]')).toBeVisible();
    server.setLatency(LATENCY);

    const shown = (needle) => page.evaluate((n) => window.monaco.editor.getModels().some((m) => m.getValue().startsWith(n)), needle);
    const open = async (rel, needle) => {
      const mark = server.sftpLog.length;
      // Tempo medido na página: do clique (captura) até o texto estar no modelo do Monaco.
      const inPage = page.evaluate((n) => new Promise((resolve) => {
        document.addEventListener('click', () => {
          const t0 = performance.now();
          const tick = () => {
            if (window.monaco.editor.getModels().some((m) => m.getValue().startsWith(n))) resolve(Math.round(performance.now() - t0));
            else setTimeout(tick, 5);
          };
          tick();
        }, { once: true, capture: true });
      }), needle);
      await page.locator(`.tree-node[data-path="${rootUri}/${rel}"]`).click();
      const ms = await inPage;
      expect(await shown(needle)).toBe(true);
      const log = server.sftpLog.slice(mark);
      return { ms, log, ops: log.map((e) => e.op), mark };
    };

    // Arquivo listado no Explorer: OPEN; depois FSTAT + READ juntos. Sem REALPATH/STAT.
    const a = await open('app.js', 'const remoto');
    const aOpen = a.ops.slice(0, a.ops.indexOf('READ') + 1);
    expect([...aOpen].sort()).toEqual(['FSTAT', 'OPEN', 'READ']);
    expect(roundTrips(a.log.slice(0, aOpen.length))).toBe(2);
    // A Vassoura relê o arquivo ao abrir: vem do cache curto (nenhum OPEN a mais).
    await page.waitForTimeout(1500);
    expect(server.sftpLog.slice(a.mark).filter((e) => e.op === 'OPEN')).toHaveLength(1);

    // 1,2 MB: os READ saem todos juntos (antes: ~37 idas em série, ~4 s).
    const g = await open('grande.js', BIG_LINE);
    const gReads = g.log.filter((e) => e.op === 'READ');
    expect(gReads.length).toBeGreaterThan(10);
    expect(gReads[gReads.length - 1].t - gReads[0].t).toBeLessThan(LATENCY);
    expect(roundTrips(g.log.slice(0, g.ops.lastIndexOf('READ') + 1))).toBeLessThanOrEqual(3);
    expect(g.ms).toBeLessThan(2500);

    // Mouse parado no arquivo: pré-leitura; o clique abre sem ir ao host.
    await page.locator(`.tree-node[data-path="${rootUri}/src/m5.js"]`).hover();
    await expect.poll(() => server.sftpLog.filter((e) => e.op === 'READ').length > gReads.length + a.ops.filter((o) => o === 'READ').length).toBe(true);
    await page.waitForTimeout(LATENCY * 2 + 50);
    const h = await open('src/m5.js', 'const m5');
    expect(h.ops.filter((o) => o === 'OPEN' || o === 'READ')).toEqual([]);

    // Poll de mudança externa: um stat por arquivo aberto, todos juntos (não em fila).
    for (let i = 0; i < 4; i++) await page.locator(`.tree-node[data-path="${rootUri}/src/m${i}.js"]`).click();
    await expect.poll(() => page.evaluate(() => [...window.AgzosState.files.keys()].length)).toBeGreaterThanOrEqual(6);
    await page.waitForTimeout(1500);
    const mark = server.sftpLog.length;
    const tp = Date.now();
    await page.evaluate(() => window.AgzosRemote.pollNow());
    const pollMs = Date.now() - tp;
    const stats = server.sftpLog.slice(mark).filter((e) => e.op === 'STAT');
    expect(stats.length).toBeGreaterThanOrEqual(6);
    expect(stats[stats.length - 1].t - stats[0].t).toBeLessThan(LATENCY);

    // Mudança externa no primeiro arquivo ainda recarrega.
    fs.writeFileSync(path.join(proj, 'app.js'), 'const remoto = 2; // mudou no host\n');
    const future = new Date(Date.now() + 60_000);
    fs.utimesSync(path.join(proj, 'app.js'), future, future);
    await page.evaluate(() => window.AgzosRemote.pollNow());
    await expect.poll(() => page.evaluate((u) => window.AgzosState.files.get(u)?.content, `${rootUri}/app.js`)).toBe('const remoto = 2; // mudou no host\n');

    console.log(`[medição] latência ${LATENCY} ms/req: abrir app.js ${a.ms} ms (${roundTrips(a.log.slice(0, aOpen.length))} idas); `
      + `abrir grande.js (1,2 MB) ${g.ms} ms (${gReads.length} READs, ${roundTrips(g.log.slice(0, g.ops.lastIndexOf('READ') + 1))} idas); `
      + `abrir depois de parar o mouse ${h.ms} ms; poll de ${stats.length} arquivos ${pollMs} ms`);
    expect(errors).toEqual([]);
  } finally {
    server.setLatency(0);
    await app.close();
    await server.close();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

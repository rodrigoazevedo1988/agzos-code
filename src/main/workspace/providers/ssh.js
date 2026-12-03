/**
 * Provider de workspace SSH: mesma interface do local (providers/local.js),
 * sobre a conexão da janela (remote/manager.js). Caminhos de entrada e saída
 * são URIs `ssh://<authority>/<caminho>`; a authority tem de ser a deste provider.
 *
 * Arquivos via SFTP (sem shell). exec/spawnShell montam a linha de comando só
 * com remote/sh.js (aspas POSIX em tudo).
 *
 * Contenção de symlinks (ponto único para fs IPC, agente, histórico, Árvore, Ao
 * Vivo, visualizadores): com `getRoots` (raízes liberadas na janela), toda
 * operação de arquivo resolve o alvo com `sftp.realpath` (arquivo novo ou link
 * quebrado: o pai / o alvo do link) e exige que ele fique dentro do realpath de
 * uma raiz deste host (cacheado por conexão SFTP). Fora → EACCES "Acesso negado".
 * Na escrita/remoção/rename o alvo é o caminho com os links seguidos, então um
 * link que aponta para fora é recusado. Sem raiz deste host na janela, não há
 * contenção (o guard da janela já nega tudo; workspace:open usa statRaw).
 *
 * Desempenho (1.2.5): em consultas sem efeito colateral (readDir, stat) a checagem
 * de contenção (realpath) vai em paralelo com a operação; o resultado só sai se a
 * contenção passar. readDir usa os attrs que o READDIR já traz (sem stat por entrada); só
 * links são resolvidos, em paralelo limitado. readFileInfo abre o arquivo uma vez
 * (open + fstat + read) em vez de stat + sniff + readFile.
 *
 * Desempenho (1.2.6) — abrir arquivo:
 *  - O READ do ssh2 divide pedidos grandes em pedaços (32 KB fora do OpenSSH; até
 *    ~254 KB com limits@openssh.com) e pede um depois do outro: 1,2 MB eram ~37 idas
 *    em série. Agora todos os pedaços saem juntos (até READ_PARALLEL em voo), com um
 *    byte a mais pedido para saber, na mesma ida, se o arquivo acabou ou cresceu.
 *  - Arquivo comum que acabou de aparecer numa listagem (readDir, já contida) dispensa
 *    o REALPATH: o caminho real é o da pasta (contida) + o nome, e não é link nem FIFO.
 *    Vale por KNOWN_TTL_MS e só com as mesmas raízes. Abre direto e manda FSTAT junto
 *    com os READs: 2 idas (OPEN; FSTAT + READs). Sem listagem: REALPATH + STAT juntos,
 *    depois OPEN e READs (3 idas).
 *  - Conteúdo lido fica CONTENT_TTL_MS em cache (a Vassoura, o histórico e outros
 *    módulos releem o arquivo logo depois de abrir). Gravar, renomear, apagar ou um
 *    stat com mtime/tamanho diferente descartam a entrada.
 *  - Salvar: os WRITE também saem em paralelo (writeAllParallel); mesma semântica do
 *    sftp.writeFile (open 'w', sem arquivo temporário, close esperado).
 *  - prefetch(uri): o Explorer pede ao parar o mouse num arquivo; se o clique vem logo,
 *    a leitura já está em cache (ou em andamento: o readFileInfo espera a mesma).
 */

const path = require('path');
const { parseRemoteUri, toRemoteUri } = require('../remote-uri');
const { buildCommand, shQuote } = require('../../remote/sh');

const MAX_EXEC_BUFFER = 64 * 1024 * 1024;

function sftpError(err, p) {
  if (!err) return err;
  const e = new Error(err.message || String(err));
  if (err.code === 2) e.code = 'ENOENT';
  else if (err.code === 3) e.code = 'EACCES';
  else e.code = err.code;
  e.path = p;
  return e;
}

function accessDenied(uri) {
  return Object.assign(new Error(`Acesso negado: ${uri} aponta para fora da pasta remota aberta`), {
    code: 'EACCES', outsideRoot: true, path: uri,
  });
}

const withinPosix = (root, p) => root === '/' || p === root || p.startsWith(`${root}/`);

/** Requisições SFTP simultâneas por operação (mesma sessão; o host processa em fila). */
const SFTP_PARALLEL = 8;
const SNIFF_BYTES = 8192;
/** Pedaços de READ em voo ao mesmo tempo num arquivo (como o fastGet do ssh2). */
const READ_PARALLEL = 64;
/** Pedaços de WRITE em voo ao mesmo tempo ao salvar. */
const WRITE_PARALLEL = 64;
/** Validade da "lista de arquivos comuns já contidos" vinda do readDir. */
const KNOWN_TTL_MS = 30_000;
const KNOWN_MAX = 50_000;
/** Validade do conteúdo lido (releituras logo depois de abrir). */
const CONTENT_TTL_MS = 3_000;
const CONTENT_MAX_BYTES = 32 * 1024 * 1024;
/** Pré-leitura ao passar o mouse no Explorer: só arquivos listados até este tamanho. */
const PREFETCH_MAX_BYTES = 512 * 1024;

/** map com no máximo `limit` promessas ao mesmo tempo (ordem preservada). */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function createSshProvider({ manager, ownerId, authority, getRoots = null }) {
  const toPath = (uri) => {
    const r = parseRemoteUri(uri);
    if (!r || r.authority !== authority) throw new Error(`Caminho remoto inválido: ${uri}`);
    return r.path;
  };
  const toUri = (p) => toRemoteUri(authority, p);
  const sftp = () => manager.sftp(ownerId, authority);
  const raw = (s, method, p, ...args) => new Promise((resolve, reject) => {
    s[method](p, ...args, (err, res) => (err ? reject(sftpError(err, toUri(p))) : resolve(res)));
  });

  // ---- contenção (ver o cabeçalho)
  const rootReal = new WeakMap(); // sftp → Map(caminho da raiz → Promise<realpath>)
  function rootPaths() {
    if (typeof getRoots !== 'function') return null;
    const out = [];
    for (const u of getRoots() || []) {
      const r = parseRemoteUri(u);
      if (r && r.authority === authority) out.push(r.path);
    }
    return out.length ? out : null;
  }
  /** Caminho real no host: segue links; inexistente → pai real + nome; link quebrado → alvo. */
  async function realOf(s, p, depth = 0) {
    if (depth > 40) throw Object.assign(new Error(`Links demais: ${p}`), { code: 'ELOOP' });
    try { return await raw(s, 'realpath', p); } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    let lst = null;
    try { lst = await raw(s, 'lstat', p); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    if (lst && typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) {
      const target = await raw(s, 'readlink', p);
      const abs = String(target).startsWith('/') ? String(target) : path.posix.join(path.posix.dirname(p), String(target));
      return realOf(s, path.posix.normalize(abs), depth + 1);
    }
    const parent = path.posix.dirname(p);
    if (parent === p) return p;
    return path.posix.join(await realOf(s, parent, depth + 1), path.posix.basename(p));
  }
  function realRootOf(s, rootPath) {
    let m = rootReal.get(s);
    if (!m) { m = new Map(); rootReal.set(s, m); }
    if (!m.has(rootPath)) {
      const pr = realOf(s, rootPath);
      pr.catch(() => m.delete(rootPath));
      m.set(rootPath, pr);
    }
    return m.get(rootPath);
  }
  async function confine(s, p) {
    const roots = rootPaths();
    if (!roots) return;
    let real;
    try { real = await realOf(s, p); } catch (err) {
      if (err.code === 'EACCES' || err.code === 'ELOOP') throw accessDenied(toUri(p));
      throw err;
    }
    for (const r of roots) {
      const rr = await realRootOf(s, r).catch(() => null);
      if (rr && withinPosix(rr, real)) return;
    }
    throw accessDenied(toUri(p));
  }

  const call = async (method, uri, ...args) => {
    const s = await sftp();
    const p = toPath(uri);
    await confine(s, p);
    return raw(s, method, p, ...args);
  };
  /**
   * Consulta sem efeito colateral (stat, readdir) com a contenção em paralelo: uma
   * ida a menos. O resultado só é devolvido se a contenção passar; erro de
   * contenção tem prioridade.
   */
  const readCall = async (s, p, op) => {
    const [c, r] = await Promise.allSettled([confine(s, p), op()]);
    if (c.status === 'rejected') throw c.reason;
    if (r.status === 'rejected') throw r.reason;
    return r.value;
  };
  const closeQuietly = (s, handle) => { try { s.close(handle, () => {}); } catch { /* sessão caiu */ } };
  const readAt = (s, handle, buf, off, len, pos) => new Promise((resolve, reject) => {
    s.read(handle, buf, off, len, pos, (err, n) => {
      if (err) return err.code === 1 ? resolve(0) : reject(err); // 1 = EOF
      resolve(n);
    });
  });
  /** Tamanho do pedaço de READ que o ssh2 manda sem dividir (campo interno, com padrão). */
  const chunkLen = (s) => {
    const n = Number(s && s._maxReadLen);
    return n >= 4096 ? n : 32 * 1024 - 2 * 1024;
  };
  /**
   * Lê [start, end) com os pedaços em paralelo (até READ_PARALLEL em voo) e para no
   * EOF. → { buf, eof } (eof: o arquivo acabou antes de `end`).
   * sizeHint: tamanho esperado; leitura curta que chega até ele é o fim do arquivo
   * (não pede de novo só para receber o EOF).
   */
  async function readSpan(s, handle, start, end, p, sizeHint = Infinity) {
    const chunk = chunkLen(s);
    const offs = [];
    for (let off = start; off < end; off += chunk) offs.push(off);
    const got = await mapLimit(offs, READ_PARALLEL, async (off) => {
      const len = Math.min(chunk, end - off);
      const buf = Buffer.allocUnsafe(len);
      let n = 0;
      while (n < len) {
        let r;
        try { r = await readAt(s, handle, buf, n, len - n, off + n); } catch (err) { throw sftpError(err, toUri(p)); }
        if (!r) break;
        n += r;
        if (n < len && off + n >= sizeHint) break;
      }
      return n === len ? buf : buf.subarray(0, n);
    });
    const parts = [];
    let total = 0;
    let eof = false;
    for (let i = 0; i < got.length; i++) {
      const want = Math.min(chunk, end - offs[i]);
      if (got[i].length) parts.push(got[i]);
      total += got[i].length;
      if (got[i].length < want) { eof = true; break; }
    }
    return { buf: parts.length === 1 ? parts[0] : Buffer.concat(parts, total), eof };
  }

  /**
   * Grava como o sftp.writeFile do ssh2 (open 'w' = cria/trunca, modo 0666, close
   * esperado), mas com os WRITE em paralelo (até WRITE_PARALLEL em voo): o ssh2 manda
   * um pedaço (~30 KB fora do OpenSSH) por ida. Erro num WRITE: fecha e lança.
   */
  async function writeAllParallel(s, p, buf) {
    const handle = await new Promise((resolve, reject) => s.open(p, 'w', 0o666, (err, h) => (err ? reject(sftpError(err, toUri(p))) : resolve(h))));
    const n = Number(s && s._maxWriteLen);
    const chunk = n >= 4096 ? n : 32 * 1024 - 2 * 1024;
    const offs = [];
    for (let off = 0; off < buf.length; off += chunk) offs.push(off);
    try {
      await mapLimit(offs, WRITE_PARALLEL, (off) => new Promise((resolve, reject) => {
        const len = Math.min(chunk, buf.length - off);
        s.write(handle, buf, off, len, off, (err) => (err ? reject(sftpError(err, toUri(p))) : resolve()));
      }));
    } catch (err) {
      await new Promise((resolve) => { try { s.close(handle, () => resolve()); } catch { resolve(); } });
      throw err;
    }
    await new Promise((resolve, reject) => s.close(handle, (err) => (err ? reject(sftpError(err, toUri(p))) : resolve())));
  }

  // ---- caches (por sessão SFTP: reconectar começa do zero)
  const knownFiles = new WeakMap(); // sftp → Map(caminho → { at, roots, size })
  const contents = new WeakMap(); // sftp → Map(caminho → { at, size, mtime, buffer })
  const inflight = new WeakMap(); // sftp → Map(caminho → Promise) — pré-leituras em andamento
  const reading = new WeakMap(); // sftp → Map(caminho → nº de leituras em andamento)
  const rootsKey = () => (rootPaths() || []).join('\n');
  const mapOf = (wm, s) => {
    let m = wm.get(s);
    if (!m) { m = new Map(); wm.set(s, m); }
    return m;
  };
  function rememberListed(s, entries) {
    const m = mapOf(knownFiles, s);
    if (m.size > KNOWN_MAX) m.clear();
    const at = Date.now();
    const roots = rootsKey();
    for (const { full, size } of entries) m.set(full, { at, roots, size });
  }
  /** Arquivo comum listado há pouco (com as mesmas raízes) → { size } ou null. */
  function knownFile(s, p) {
    const e = knownFiles.get(s)?.get(p);
    if (!e) return null;
    if (Date.now() - e.at > KNOWN_TTL_MS || e.roots !== rootsKey()) { knownFiles.get(s).delete(p); return null; }
    return e;
  }
  function cachedContent(s, p) {
    const m = contents.get(s);
    const e = m?.get(p);
    if (!e) return null;
    if (Date.now() - e.at > CONTENT_TTL_MS) { m.delete(p); return null; }
    return e;
  }
  function rememberContent(s, p, info) {
    const m = mapOf(contents, s);
    const now = Date.now();
    let total = info.buffer.length;
    for (const [k, e] of m) {
      if (now - e.at > CONTENT_TTL_MS) m.delete(k);
      else total += e.buffer.length;
    }
    if (total > CONTENT_MAX_BYTES) m.clear();
    if (info.buffer.length <= CONTENT_MAX_BYTES) m.set(p, { at: now, size: info.size, mtime: info.mtime, buffer: info.buffer });
  }
  // Sobe a cada forget: leitura que começou antes de uma gravação não entra no cache.
  let epoch = 0;
  /** Algo mudou no host por este provider: esquece o que foi lido/listado. */
  function forget(s, p, { tree = false } = {}) {
    epoch++;
    for (const wm of [contents, knownFiles]) {
      const m = wm.get(s);
      if (!m) continue;
      if (!tree) { m.delete(p); continue; }
      for (const k of [...m.keys()]) if (k === p || k.startsWith(`${p}/`)) m.delete(k);
    }
  }
  /** Resposta no formato de readFileInfo a partir do conteúdo completo. */
  function infoFrom(full, { maxBytes, sniff }) {
    const info = { size: full.size, mtime: full.mtime };
    if (full.size > maxBytes) {
      info.tooLarge = true;
      if (sniff) info.binary = full.buffer.subarray(0, SNIFF_BYTES).includes(0);
      return info;
    }
    info.buffer = full.buffer;
    if (sniff) info.binary = full.buffer.subarray(0, SNIFF_BYTES).includes(0);
    return info;
  }

  const statOf = (attrs) => ({
    isDirectory: attrs.isDirectory(),
    isFile: attrs.isFile(),
    isSymbolicLink: typeof attrs.isSymbolicLink === 'function' ? attrs.isSymbolicLink() : false,
    size: Number(attrs.size) || 0,
    mtime: (Number(attrs.mtime) || 0) * 1000,
  });

  const provider = {
    kind: 'ssh',
    remote: true,
    authority,
    ownerId,

    async readDir(uri) {
      const s = await sftp();
      const base = toPath(uri);
      const list = await readCall(s, base, () => raw(s, 'readdir', base));
      // Arquivos comuns (não link) desta pasta contida: abrir dispensa o REALPATH.
      rememberListed(s, list.filter((e) => e.attrs && e.attrs.isFile() && !(e.attrs.isSymbolicLink?.()))
        .map((e) => ({ full: path.posix.join(base, e.filename), size: Number(e.attrs.size) || 0 })));
      // Tipo vem nos attrs do READDIR; só links pedem um STAT (tipo do alvo), em paralelo.
      // Sem contenção aqui: é só o tipo para desenhar; abrir/ler o link passa pela contenção.
      return mapLimit(list, SFTP_PARALLEL, async (e) => {
        const full = path.posix.join(base, e.filename);
        let st = statOf(e.attrs);
        const isLink = st.isSymbolicLink;
        if (isLink) {
          try { st = statOf(await raw(s, 'stat', full)); } catch { /* link quebrado: fica como arquivo */ }
        }
        return {
          name: e.filename, path: toUri(full), isDirectory: st.isDirectory, isFile: st.isFile || (!st.isDirectory),
          ...(isLink ? { isLink: true } : {}),
        };
      });
    },

    /**
     * Lê o arquivo: contenção → open → read (close sem esperar). Ver "Desempenho (1.2.6)".
     * O open espera a contenção: abrir um FIFO/dispositivo fora da raiz travaria a sessão.
     * maxBytes: acima disso não devolve o conteúdo ({ tooLarge: true }); com sniff, diz
     * só se é binário pelos primeiros 8 KB. sniff: { binary } pelo byte NUL.
     * → { size, mtime, buffer?, binary?, tooLarge? }
     */
    async readFileInfo(uri, opts = {}) {
      const s = await sftp();
      const p = toPath(uri);
      // Leitura em andamento: a pré-leitura do mesmo arquivo não dispara outra.
      const r = mapOf(reading, s);
      r.set(p, (r.get(p) || 0) + 1);
      try {
        return await provider.readFileInfoAt(s, p, uri, opts);
      } finally {
        if (r.get(p) > 1) r.set(p, r.get(p) - 1);
        else r.delete(p);
      }
    },

    /** Corpo do readFileInfo (sessão e caminho já resolvidos). */
    async readFileInfoAt(s, p, uri, { maxBytes = Infinity, sniff = false, viaPrefetch = false } = {}) {
      let hit = cachedContent(s, p);
      if (!hit && !viaPrefetch && inflight.get(s)?.has(p)) {
        await inflight.get(s).get(p).catch(() => {}); // pré-leitura do mesmo arquivo: espera ela
        hit = cachedContent(s, p);
      }
      if (hit) return infoFrom(hit, { maxBytes, sniff });
      const startEpoch = epoch;
      // Tamanho esperado: da listagem recente (dispensa o REALPATH) ou de um STAT que
      // vai junto com a contenção.
      let expect = knownFile(s, p)?.size;
      let pre = null;
      if (expect == null) {
        pre = statOf(await readCall(s, p, () => raw(s, 'stat', p)));
        if (pre.isDirectory) throw Object.assign(new Error(`É uma pasta: ${uri}`), { code: 'EISDIR', path: uri });
        expect = pre.size;
      }
      const handle = await raw(s, 'open', p, 'r');
      try {
        // FSTAT e os READs na mesma ida. Pede um byte além do esperado: se o arquivo
        // cresceu, aparece aqui; se encolheu, o EOF chega antes.
        const fstat = new Promise((resolve, reject) => s.fstat(handle, (err, a) => (err ? reject(err) : resolve(a))))
          .then(statOf, () => pre || raw(s, 'stat', p).then(statOf)); // servidores sem FSTAT
        const headEnd = expect > maxBytes ? (sniff ? SNIFF_BYTES : 0) : expect + 1;
        const [st, head] = await Promise.all([fstat, readSpan(s, handle, 0, headEnd, p, expect)]);
        if (st.isDirectory) throw Object.assign(new Error(`É uma pasta: ${uri}`), { code: 'EISDIR', path: uri });
        const info = { size: st.size, mtime: st.mtime };
        if (st.size > maxBytes) {
          info.tooLarge = true;
          if (sniff) {
            const sn = head.buf.length >= Math.min(SNIFF_BYTES, st.size) ? head.buf : (await readSpan(s, handle, 0, SNIFF_BYTES, p)).buf;
            info.binary = sn.subarray(0, SNIFF_BYTES).includes(0);
          }
          return info;
        }
        let buffer = head.buf;
        let eof = head.eof;
        if (expect > maxBytes) { buffer = Buffer.alloc(0); eof = false; } // encolheu: lê de novo abaixo
        if (st.size > 0) {
          // Faltou (o arquivo cresceu ou a listagem estava velha): lê o resto até st.size.
          if (buffer.length < st.size) {
            const more = await readSpan(s, handle, buffer.length, st.size, p);
            buffer = Buffer.concat([buffer, more.buf]);
          }
          if (buffer.length > st.size) buffer = buffer.subarray(0, st.size);
        } else {
          // size 0 pode ser arquivo especial (/proc…): lê até o EOF, com teto de maxBytes/5 MB.
          const cap = Math.min(maxBytes, 5 * 1024 * 1024);
          while (!eof && buffer.length < cap) {
            const more = await readSpan(s, handle, buffer.length, Math.min(cap, buffer.length + 1024 * 1024), p);
            buffer = Buffer.concat([buffer, more.buf]);
            eof = more.eof;
          }
          if (buffer.length > cap) buffer = buffer.subarray(0, cap);
        }
        info.buffer = buffer;
        if (sniff) info.binary = buffer.subarray(0, SNIFF_BYTES).includes(0);
        if (epoch === startEpoch) rememberContent(s, p, { size: info.size, mtime: info.mtime, buffer });
        return info;
      } finally {
        closeQuietly(s, handle); // sem esperar a resposta: uma ida a menos
      }
    },

    /**
     * Pré-leitura (Explorer, mouse parado no arquivo): só arquivo comum listado há pouco
     * e com até PREFETCH_MAX_BYTES. Nunca lança. → true se leu (ou já tinha).
     */
    async prefetch(uri) {
      try {
        const s = await sftp();
        const p = toPath(uri);
        if (cachedContent(s, p)) return true;
        const known = knownFile(s, p);
        if (!known || known.size > PREFETCH_MAX_BYTES) return false;
        const m = mapOf(inflight, s);
        if (m.has(p) || reading.get(s)?.has(p)) return true; // já está sendo lido
        const pr = provider.readFileInfo(uri, { maxBytes: PREFETCH_MAX_BYTES * 2, viaPrefetch: true });
        m.set(p, pr);
        try { await pr; } finally { m.delete(p); }
        return true;
      } catch {
        return false;
      }
    },

    async readFile(uri, enc) {
      const { buffer } = await provider.readFileInfo(uri);
      return enc ? buffer.toString(enc) : buffer;
    },

    readBinary(uri) {
      return provider.readFile(uri);
    },

    async createReadStream(uri, { start, end } = {}) {
      const s = await sftp();
      await confine(s, toPath(uri));
      return s.createReadStream(toPath(uri), { start, end });
    },

    async writeFile(uri, data) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf-8');
      const s = await sftp();
      forget(s, toPath(uri));
      try {
        const p = toPath(uri);
        await confine(s, p);
        await writeAllParallel(s, p, buf);
      } finally {
        forget(s, toPath(uri));
      }
    },

    async stat(uri) {
      const s = await sftp();
      const p = toPath(uri);
      const st = statOf(await readCall(s, p, () => raw(s, 'stat', p)));
      // Mudou no host desde a leitura: o conteúdo em cache não vale mais.
      const c = contents.get(s)?.get(p);
      if (c && (c.mtime !== st.mtime || c.size !== st.size)) forget(s, p);
      return st;
    },

    /** stat sem contenção: só para workspace:open (a pasta nova ainda não é raiz). */
    async statRaw(uri) {
      const s = await sftp();
      return statOf(await raw(s, 'stat', toPath(uri)));
    },

    /** Caminho real (links seguidos) como URI. Sem contenção: quem chama confere. */
    async realpath(uri) {
      const s = await sftp();
      return toUri(await realOf(s, toPath(uri)));
    },

    async exists(uri) {
      try { await provider.stat(uri); return true; } catch { return false; }
    },

    async mkdir(uri) {
      // mkdir -p de dentro para fora: só sobe enquanto o pai não existe (não depende
      // de poder ler as pastas acima do workspace).
      let st = null;
      try { st = await provider.stat(uri); } catch (err) { if (err.code !== 'ENOENT') throw err; }
      if (st) {
        if (st.isDirectory) return;
        throw Object.assign(new Error(`Já existe um arquivo em ${toPath(uri)}`), { code: 'EEXIST' });
      }
      const parent = path.posix.dirname(toPath(uri));
      if (parent !== toPath(uri)) await provider.mkdir(toUri(parent));
      try {
        await call('mkdir', uri);
      } catch (err) {
        const again = await provider.stat(uri).catch(() => null);
        if (!again || !again.isDirectory) throw err;
      }
    },

    async remove(uri) {
      const p = toPath(uri);
      if (p === '/') throw new Error('Não é permitido apagar a raiz do host.');
      const s = await sftp();
      let st;
      try { st = statOf(await raw(s, 'lstat', p)); } catch (err) {
        if (err.code === 'ENOENT') return;
        throw err;
      }
      // Alvo (com links seguidos) tem de estar dentro da raiz; link para fora é recusado.
      await confine(s, p);
      // Dentro da pasta: links são apagados sem seguir (unlink), pastas reais recursivas.
      const removeInner = async (q, isDir) => {
        if (isDir) {
          for (const e of await raw(s, 'readdir', q)) {
            const child = path.posix.join(q, e.filename);
            const cst = statOf(e.attrs);
            await removeInner(child, cst.isDirectory && !cst.isSymbolicLink);
          }
          await raw(s, 'rmdir', q);
        } else {
          await raw(s, 'unlink', q);
        }
      };
      forget(s, p, { tree: true });
      await removeInner(p, st.isDirectory && !st.isSymbolicLink);
    },

    async rename(a, b) {
      const s = await sftp();
      const pa = toPath(a);
      const pb = toPath(b);
      await confine(s, pa);
      await confine(s, pb);
      forget(s, pa, { tree: true });
      forget(s, pb, { tree: true });
      await new Promise((resolve, reject) => s.rename(pa, pb, (err) => (err ? reject(sftpError(err, a)) : resolve())));
    },

    join(base, ...parts) {
      return toUri(path.posix.join(toPath(base), ...parts));
    },

    /** Caminho POSIX do host (para comandos). */
    pathOf: toPath,
    uriOf: toUri,

    /**
     * Roda um comando no host (cmd e args entre aspas POSIX). cwd é URI ou caminho POSIX.
     * → { code, stdout, stderr, timedOut? }
     */
    async exec(cmd, args = [], { cwd, env, signal, onData, timeoutMs = 60_000, input } = {}) {
      const entry = await manager.ensure(ownerId, authority);
      const remoteCwd = cwd ? (String(cwd).startsWith('ssh://') ? toPath(cwd) : String(cwd)) : undefined;
      const command = buildCommand(cmd, args, { cwd: remoteCwd, env });
      return runCommand(entry.client, command, { signal, onData, timeoutMs, input });
    },

    /** Linha de comando já montada (só para scripts internos com shQuote em tudo). */
    async execRaw(command, opts = {}) {
      const entry = await manager.ensure(ownerId, authority);
      return runCommand(entry.client, command, opts);
    },

    /**
     * Shell interativo no host já na pasta (pty xterm-256color).
     * → { write(data), resize(cols, rows), kill(), onData(cb), onExit(cb) }
     */
    async spawnShell({ cols = 80, rows = 24, cwd } = {}) {
      const entry = await manager.ensure(ownerId, authority);
      const dir = cwd ? toPath(cwd) : null;
      const command = `${dir ? `cd ${shQuote(dir)} && ` : ''}exec "\${SHELL:-/bin/sh}" -l`;
      const channel = await new Promise((resolve, reject) => {
        entry.client.exec(command, { pty: { term: 'xterm-256color', cols, rows } }, (err, ch) => (err ? reject(err) : resolve(ch)));
      });
      const dataCbs = [];
      const exitCbs = [];
      let exited = false;
      const emitExit = (code) => {
        if (exited) return;
        exited = true;
        for (const cb of exitCbs) { try { cb(code); } catch { /* ignora */ } }
      };
      let exitCode = 0;
      channel.on('data', (d) => { for (const cb of dataCbs) cb(d.toString('utf8')); });
      channel.stderr.on('data', (d) => { for (const cb of dataCbs) cb(d.toString('utf8')); });
      channel.on('exit', (code) => { if (typeof code === 'number') exitCode = code; });
      channel.on('close', () => emitExit(exitCode));
      return {
        write: (data) => { try { channel.write(data); } catch { /* fechado */ } },
        resize: (c, r) => { try { channel.setWindow(r, c, 0, 0); } catch { /* fechado */ } },
        kill: () => { try { channel.close(); } catch { /* fechado */ } },
        onData: (cb) => dataCbs.push(cb),
        onExit: (cb) => exitCbs.push(cb),
      };
    },
  };
  return provider;
}

function runCommand(client, command, { signal, onData, timeoutMs = 60_000, input } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('Cancelado'), { name: 'AbortError', code: 'ABORT_ERR' }));
    client.exec(command, (err, channel) => {
      if (err) return reject(err);
      const out = [];
      const errOut = [];
      let size = 0;
      let code = null;
      let done = false;
      let timedOut = false;
      const finish = (fn) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); fn(); };
      const timer = timeoutMs ? setTimeout(() => { timedOut = true; try { channel.close(); } catch { /* fechado */ } }, timeoutMs) : null;
      const onAbort = () => {
        try { channel.close(); } catch { /* fechado */ }
        finish(() => reject(Object.assign(new Error('Cancelado'), { name: 'AbortError', code: 'ABORT_ERR' })));
      };
      signal?.addEventListener?.('abort', onAbort, { once: true });
      channel.on('data', (d) => {
        size += d.length;
        if (size <= MAX_EXEC_BUFFER) out.push(d);
        onData?.(d.toString('utf8'), 'stdout');
      });
      channel.stderr.on('data', (d) => {
        if (size <= MAX_EXEC_BUFFER) errOut.push(d);
        onData?.(d.toString('utf8'), 'stderr');
      });
      channel.on('exit', (c) => { if (typeof c === 'number') code = c; });
      channel.on('close', () => finish(() => resolve({
        code: timedOut ? null : code,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(errOut).toString('utf8'),
        ...(timedOut ? { timedOut: true } : {}),
      })));
      if (input != null) channel.end(input);
      else channel.end();
    });
  });
}

module.exports = { createSshProvider };

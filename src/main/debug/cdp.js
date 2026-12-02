'use strict';

/**
 * Cliente mínimo do Chrome DevTools Protocol (inspector do Node) sobre WebSocket (ws).
 *
 *   const cdp = await connectCdp('ws://127.0.0.1:9229/uuid');
 *   await cdp.send('Debugger.enable');
 *   cdp.on('Debugger.paused', (params) => …);
 *   cdp.onClose(() => …); cdp.close();
 *
 * Só conecta em 127.0.0.1/localhost/::1 (o inspector nunca deve sair da máquina).
 */

const { EventEmitter } = require('node:events');

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

function assertLocalWs(url) {
  let u;
  try { u = new URL(url); } catch { throw new Error(`URL do inspector inválida: ${url}`); }
  if (u.protocol !== 'ws:') throw new Error('O inspector deve usar ws://');
  if (!LOCAL_HOSTS.has(u.hostname)) throw new Error('Só é permitido depurar processos locais (127.0.0.1).');
  return u;
}

function connectCdp(url, { WebSocket = require('ws'), timeoutMs = 10000 } = {}) {
  assertLocalWs(url);
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
    const timer = setTimeout(() => {
      try { ws.terminate(); } catch { /* já fechou */ }
      reject(new Error('Tempo esgotado ao conectar no inspector do Node.'));
    }, timeoutMs);
    ws.once('error', (err) => { clearTimeout(timer); reject(err); });
    ws.once('open', () => {
      clearTimeout(timer);
      resolve(wrap(ws));
    });
  });
}

function wrap(ws) {
  const events = new EventEmitter();
  events.setMaxListeners(100);
  const pending = new Map();
  let nextId = 0;
  let closed = false;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) {
        const err = new Error(msg.error.message || 'Erro do inspector');
        err.code = msg.error.code;
        p.reject(err);
      } else p.resolve(msg.result || {});
      return;
    }
    if (msg.method) events.emit(msg.method, msg.params || {});
  });
  ws.on('error', () => { /* o 'close' em seguida encerra */ });
  ws.on('close', () => {
    closed = true;
    for (const p of pending.values()) p.reject(new Error('Conexão com o inspector encerrada.'));
    pending.clear();
    events.emit('__close');
  });

  return {
    send(method, params = {}) {
      if (closed) return Promise.reject(new Error('Conexão com o inspector encerrada.'));
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        try {
          ws.send(JSON.stringify({ id, method, params }));
        } catch (e) {
          pending.delete(id);
          reject(e);
        }
      });
    },
    on(method, cb) { events.on(method, cb); return () => events.off(method, cb); },
    onClose(cb) { events.once('__close', cb); },
    get closed() { return closed; },
    close() {
      if (closed) return;
      try { ws.close(); } catch { /* ignora */ }
      setTimeout(() => { if (!closed) { try { ws.terminate(); } catch { /* ignora */ } } }, 500).unref?.();
    },
  };
}

/** Lista os alvos de um inspector em host:port (GET /json/list). */
async function listTargets(host, port, { timeoutMs = 2000, http = require('node:http') } = {}) {
  if (!LOCAL_HOSTS.has(host)) throw new Error('Só é permitido anexar a processos locais (127.0.0.1).');
  return new Promise((resolve, reject) => {
    const req = http.get({ host: host.replace(/^\[|\]$/g, ''), port, path: '/json/list', timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch { reject(new Error('Resposta inválida do inspector.')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Tempo esgotado')));
    req.on('error', reject);
  });
}

module.exports = { connectCdp, listTargets, assertLocalWs };

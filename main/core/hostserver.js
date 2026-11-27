'use strict';
// Встроенный сервер аккаунтов NEXORA, который запускается прямо в лаунчере: регистрация и вход работают без настройки.
const os = require('os');
const path = require('path');
const http = require('http');
const { P } = require('./util');
const store = require('./store');
const social = require('./social');
const tunnel = require('./tunnel');

let srv = null;
let external = false; // порт уже занят другим экземпляром NEXORA — просто используем его
let port = 8787;

const addresses = () => !store.getConfig().social.hostLan ? [] : Object.values(os.networkInterfaces()).flat()
  .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${port}`);
const info = () => ({ running: !!srv || external, external, port, addresses: addresses(), tunnel: tunnel.info() });

function probe(p) {
  return new Promise((resolve) => {
    const r = http.get({ host: '127.0.0.1', port: p, path: '/api/health', timeout: 1500, agent: false }, (m) => {
      let b = ''; m.on('data', (c) => { b += c; });
      m.on('end', () => { try { resolve(JSON.parse(b).name === 'NEXORA Server'); } catch (_) { resolve(false); } });
    });
    r.on('error', () => resolve(false));
    r.on('timeout', () => { r.destroy(); resolve(false); });
  });
}

async function start(opts = {}) {
  if (srv || external) return info();
  port = opts.port === undefined ? 8787 : opts.port;
  const { createServer } = require('../../server/server');
  const s = createServer({ dataFile: opts.dataFile || path.join(P.root(), 'social-server.json'), trustProxy: 'cloudflare' });
  try {
    await new Promise((res, rej) => { s.once('error', rej); s.listen(port, store.getConfig().social.hostLan ? '0.0.0.0' : '127.0.0.1', res); });
    srv = s;
    port = s.address().port;
  } catch (e) {
    if (e.code !== 'EADDRINUSE') throw new Error('Не удалось запустить сервер аккаунтов: ' + e.message);
    if (!(await probe(port))) throw new Error(`Порт ${port} занят другой программой. Закройте её или перезагрузите компьютер.`);
    external = true;
  }
  store.setConfig({ social: { hostEnabled: true } });
  return info();
}

async function stop() {
  tunnel.stop();
  const current = srv;
  if (current) {
    current.flush();
    if (current.closeAllConnections) current.closeAllConnections();
    await new Promise((resolve) => current.close(() => resolve()));
    if (srv === current) srv = null;
  }
  external = false;
  store.setConfig({ social: { hostEnabled: false } });
  return info();
}

// Запускает локальный сервер и подключает к нему лаунчер, если пользователь ещё не выбрал другой сервер.
async function ensureLocal(opts) {
  await start(opts);
  const local = `http://127.0.0.1:${port}`;
  const cur = store.getConfig().social.url;
  if (!cur || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(cur)) { if (cur !== local) await social.setUrl(local); }
  return social.status();
}

// При старте лаунчера поднимаем сервер снова, если он был включён (иначе после перезапуска вход не работал бы).
async function autostart() {
  if (store.getConfig().social.hostEnabled) { try { await start(); } catch (_) { /* покажем ошибку при попытке входа */ } }
}

// Открыть сервер друзьям через интернет (Cloudflare Quick Tunnel). opts передаются в tunnel.start (для тестов).
async function openInternet(opts) {
  await start(opts && opts.serverOpts);
  await tunnel.start(port, opts);
  return info();
}
function closeInternet() { tunnel.stop(); return info(); }

const flush = () => { if (srv) srv.flush(); };
// Разрешить подключения из локальной сети (по умолчанию сервер слушает только этот компьютер).
async function setLan(on) {
  store.setConfig({ social: { hostLan: !!on } });
  if (srv) { await stop(); await start(); }
  return info();
}

module.exports = { setLan, start, stop, ensureLocal, autostart, info, flush, openInternet, closeInternet };

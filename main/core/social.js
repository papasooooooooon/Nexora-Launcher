'use strict';
// Клиент сервера NEXORA: вход, друзья, статус. Токен хранится в config.json (social.token) и в интерфейс не отдаётся.
const http = require('http');
const https = require('https');
const store = require('./store');

function normalizeUrl(raw) {
  let s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !/^https?:\/\//i.test(s)) throw new Error('Адрес должен начинаться с https:// или http://');
  if (!/^https?:\/\//i.test(s)) s = (/^(localhost|127\.|192\.168\.|10\.)/.test(s) ? 'http://' : 'https://') + s;
  let u;
  try { u = new URL(s); } catch (_) { throw new Error('Неверный адрес сервера'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Адрес должен начинаться с https:// или http://');
  return u.origin;
}

function isSecure(url) {
  if (!url) return true;
  const u = new URL(url);
  return u.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

function cfg() { return store.getConfig().social; }

function request(method, p, body, { url, token } = {}) {
  const base = url ?? cfg().url;
  if (!base) return Promise.reject(new Error('Сначала укажите адрес сервера NEXORA'));
  const tk = token ?? cfg().token;
  const u = new URL(p, base + '/');
  const data = body ? JSON.stringify(body) : null;
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request({
      hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method, timeout: 10000,
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'NEXORA-Launcher/1.9.9', ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}), ...(tk ? { Authorization: 'Bearer ' + tk } : {}) },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => { chunks.push(c); if (chunks.length > 512) req.destroy(); });
      res.on('end', () => {
        let j = {};
        try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) { /* не JSON */ }
        if (res.statusCode === 401 && tk && p !== '/api/login') store.setConfig({ social: { token: '', username: '' } }); // токен недействителен
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(j);
        else reject(new Error(j.error || `Сервер ответил ${res.statusCode}`));
      });
    });
    req.on('timeout', () => req.destroy(new Error('Сервер NEXORA не отвечает')));
    req.on('error', (e) => reject(new Error(/Сервер NEXORA/.test(e.message) ? e.message : 'Не удалось подключиться к серверу NEXORA: ' + (e.code || e.message))));
    if (data) req.write(data);
    req.end();
  });
}

// ---- публичные функции ----
function status() {
  const c = cfg();
  return { url: c.url, secure: isSecure(c.url), loggedIn: !!c.token, username: c.username, share: c.share, pendingFriend: c.pendingFriend || '' };
}

async function setUrl(raw) {
  const url = normalizeUrl(raw);
  if (url) { const h = await request('GET', '/api/health', null, { url, token: '' }); if (!h || h.name !== 'NEXORA Server') throw new Error('По этому адресу нет сервера NEXORA'); }
  store.setConfig({ social: { url, token: '', username: '', pendingFriend: '' } });
  return status();
}

async function authenticate(kind, username, password) {
  const r = await request('POST', `/api/${kind}`, { username, password }, { token: '' });
  store.setConfig({ social: { token: r.token, username: r.username }, nickname: r.username });
  // заявка другу, ради которого пользователь перешёл на его сервер по коду приглашения
  const pf = cfg().pendingFriend;
  let requested = '';
  if (pf) {
    store.setConfig({ social: { pendingFriend: '' } });
    if (pf.toLowerCase() !== r.username.toLowerCase()) { try { await friendAction('add', pf); requested = pf; } catch (_) { /* заявку можно отправить вручную */ } }
  }
  return { ...status(), friendRequested: requested };
}
const register = (u, p) => authenticate('register', u, p);
const login = (u, p) => authenticate('login', u, p);

async function logout() {
  try { await request('POST', '/api/logout', {}); } catch (_) { /* токен мог уже истечь */ }
  store.setConfig({ social: { token: '', username: '' } });
  return status();
}

const friends = () => request('GET', '/api/friends');
const getChat = (username) => request('GET', `/api/chat/${encodeURIComponent(username)}`);
const sendChat = (username, message) => request('POST', `/api/chat/${encodeURIComponent(username)}`, { message });
const friendAction = (action, username) => request('POST', `/api/friends/${action}`, { username });

// ---- коды приглашения: NX1-<base64url({u: адрес сервера, n: ник})> ----
const isLoopback = (url) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(url || '');
function encodeInvite(url, username) { return 'NX1-' + Buffer.from(JSON.stringify({ u: url, n: username })).toString('base64url'); }
function decodeInvite(code) {
  const m = /^NX1-([A-Za-z0-9_-]{8,700})$/.exec(String(code || '').trim());
  if (!m) throw new Error('Это не код приглашения NEXORA (он начинается с NX1-)');
  let j;
  try { j = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); } catch (_) { throw new Error('Код приглашения повреждён, скопируйте его целиком'); }
  if (!j || typeof j.u !== 'string' || typeof j.n !== 'string' || !/^\w{3,16}$/.test(j.n)) throw new Error('Код приглашения повреждён, скопируйте его целиком');
  const url = normalizeUrl(j.u);
  if (isLoopback(url)) throw new Error('В этом коде адрес только для компьютера друга. Пусть друг включит «Доступ через интернет» и пришлёт новый код.');
  return { url, username: j.n };
}
// overrideUrl — публичный адрес сервера (туннель или адрес в локальной сети), если лаунчер сам не знает, как до него достучаться
function makeInvite(overrideUrl) {
  const c = cfg();
  if (!c.token) throw new Error('Сначала войдите в аккаунт NEXORA');
  const url = overrideUrl || c.url;
  if (!url || isLoopback(url)) throw new Error('Ваш сервер пока доступен только на этом компьютере. Включите «Доступ через интернет», чтобы друг смог к вам подключиться.');
  return encodeInvite(normalizeUrl(url), c.username);
}
async function acceptInvite(code) {
  const { url, username } = decodeInvite(code);
  const c = cfg();
  if (c.token && c.url === url) {
    if (username.toLowerCase() === c.username.toLowerCase()) throw new Error('Это ваш собственный код приглашения');
    const view = await friendAction('add', username);
    return { status: status(), added: true, pending: false, friend: username, view };
  }
  await setUrl(url); // проверяет, что сервер друга на связи, и выходит из прежнего аккаунта
  store.setConfig({ social: { pendingFriend: username } });
  return { status: status(), added: false, pending: true, friend: username };
}

// Отправка статуса. Если игра запущена и пользователь разрешил — друзья видят адрес его сервера.
async function sendPresence({ gameRunning, mc, loader }) {
  const c = cfg();
  if (!c.token) return;
  const s = c.share || {};
  const playing = gameRunning && s.enabled && s.host;
  await request('POST', '/api/presence', playing
    ? { status: 'playing', server: { host: s.host, port: s.port || 25565, name: s.name || '' }, mc, loader }
    : { status: 'online' });
}
async function goOffline() { try { if (cfg().token) await request('POST', '/api/presence', { status: 'offline' }); } catch (_) {} }

module.exports = { encodeInvite, decodeInvite, makeInvite, acceptInvite, isLoopback, normalizeUrl, isSecure, status, setUrl, register, login, logout, friends, friendAction, getChat, sendChat, sendPresence, goOffline };

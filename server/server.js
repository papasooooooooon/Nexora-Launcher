'use strict';
// NEXORA Server: аккаунты, друзья и статус «играет на сервере». Без внешних зависимостей.
//   node server/server.js            (PORT=8787, DATA_FILE=./data.json)
// ВАЖНО: в интернете запускайте только за HTTPS (nginx/Caddy/Cloudflare/Render/Railway) и с TRUST_PROXY=1.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PRESENCE_TTL = 75 * 1000;
const SESSION_TTL = 90 * 24 * 3600 * 1000;
const MAX_FRIENDS = 200;
const HOST_RE = /^[\w.\-\[\]:]{1,253}$/;

function createServer({ dataFile = path.join(__dirname, 'data.json'), maxUsers = 100000, trustProxy = false } = {}) {
  let db = { users: {}, sessions: {}, messages: {} }; // users, sessions и личные сообщения
  try { db = JSON.parse(fs.readFileSync(dataFile, 'utf8')); } catch (_) { /* новая база */ }
  db.users ||= {}; db.sessions ||= {}; db.messages ||= {};
  const byName = new Map(Object.values(db.users).map((u) => [u.name.toLowerCase(), u.id]));
  const presence = new Map(); // userId -> { status, server, mc, loader, at }
  const hits = new Map();     // rate limit: key -> [timestamps]

  let saveTimer = null;
  const save = () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      const tmp = dataFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db));
      fs.renameSync(tmp, dataFile);
    }, 300);
  };

  const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
  const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
  const newId = () => crypto.randomBytes(8).toString('hex');

  function limited(key, max, windowMs) {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    hits.set(key, arr);
    return arr.length > max;
  }
  setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some((t) => now - t < 120000)) hits.delete(k); }, 60000).unref();

  const send = (res, code, body) => {
    const s = JSON.stringify(body);
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(s);
  };
  class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
  const bad = (msg) => new HttpError(400, msg);

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let n = 0; const chunks = [];
      req.on('data', (c) => { n += c.length; if (n > 4096) { reject(new HttpError(413, 'Слишком большой запрос')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { if (!n) return resolve({}); try { const j = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(j && typeof j === 'object' ? j : {}); } catch (_) { reject(bad('Некорректный JSON')); } });
      req.on('error', reject);
    });
  }

  function auth(req) {
    const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization || '');
    if (!m) throw new HttpError(401, 'Нужно войти');
    const s = db.sessions[sha(m[1])];
    if (!s || Date.now() - s.at > SESSION_TTL || !db.users[s.userId]) throw new HttpError(401, 'Сессия истекла, войдите снова');
    return { user: db.users[s.userId], tokenHash: sha(m[1]) };
  }

  function validName(n) { if (typeof n !== 'string' || !/^\w{3,16}$/.test(n)) throw bad('Ник: 3–16 символов, латиница, цифры и _'); return n; }
  function findUser(name) { const id = byName.get(String(name || '').toLowerCase()); return id ? db.users[id] : null; }
  const pub = (u) => ({ username: u.name });

  function presenceOf(uid) {
    const p = presence.get(uid);
    if (!p || p.status === 'offline' || Date.now() - p.at > PRESENCE_TTL) return { online: false, playing: null };
    return { online: true, playing: p.status === 'playing' && p.server ? { server: p.server, mc: p.mc || '', loader: p.loader || '' } : null };
  }

  function friendsView(u) {
    const name = (id) => db.users[id] && db.users[id].name;
    return {
      friends: u.friends.map((id) => db.users[id]).filter(Boolean).map((f) => ({ ...pub(f), ...presenceOf(f.id) }))
        .sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username)),
      incoming: u.incoming.map(name).filter(Boolean),
      outgoing: u.outgoing.map(name).filter(Boolean),
    };
  }
  const drop = (arr, id) => { const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1); };

  function issueToken(u) {
    const token = crypto.randomBytes(32).toString('hex');
    db.sessions[sha(token)] = { userId: u.id, at: Date.now() };
    return token;
  }

  const routes = {
    'GET /api/health': async () => ({ ok: true, name: 'NEXORA Server', users: Object.keys(db.users).length }),

    'POST /api/register': async (req, body) => {
      const name = validName(body.username);
      const pw = body.password;
      if (typeof pw !== 'string' || pw.length < 8 || pw.length > 128) throw bad('Пароль: от 8 до 128 символов');
      if (byName.has(name.toLowerCase())) throw new HttpError(409, 'Этот ник уже занят');
      if (Object.keys(db.users).length >= maxUsers) throw new HttpError(503, 'Регистрация временно закрыта');
      const salt = crypto.randomBytes(16).toString('hex');
      const u = { id: newId(), name, salt, hash: hashPw(pw, salt), createdAt: Date.now(), friends: [], incoming: [], outgoing: [] };
      db.users[u.id] = u; byName.set(name.toLowerCase(), u.id);
      const token = issueToken(u); save();
      return { token, username: u.name };
    },

    'POST /api/login': async (req, body) => {
      const u = findUser(body.username);
      const pw = typeof body.password === 'string' ? body.password.slice(0, 128) : '';
      // одинаковая работа при несуществующем пользователе — нет утечки по времени
      const salt = u ? u.salt : '00'.repeat(16);
      const h = Buffer.from(hashPw(pw, salt), 'hex');
      const ok = u && crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex'));
      if (!ok) throw new HttpError(401, 'Неверный ник или пароль');
      const token = issueToken(u); save();
      return { token, username: u.name };
    },

    'POST /api/logout': async (req) => { const { user, tokenHash } = auth(req); delete db.sessions[tokenHash]; presence.delete(user.id); save(); return { ok: true }; },
    'GET /api/me': async (req) => ({ username: auth(req).user.name }),
    'GET /api/friends': async (req) => friendsView(auth(req).user),

    'POST /api/friends/add': async (req, body) => {
      const { user } = auth(req);
      const t = findUser(body.username);
      if (!t) throw new HttpError(404, 'Игрок не найден');
      if (t.id === user.id) throw bad('Нельзя добавить самого себя');
      if (user.friends.includes(t.id)) throw bad('Вы уже друзья');
      if (user.outgoing.includes(t.id)) throw bad('Заявка уже отправлена');
      if (user.friends.length >= MAX_FRIENDS) throw bad('Достигнут лимит друзей');
      if (user.incoming.includes(t.id)) { // встречная заявка — сразу дружим
        drop(user.incoming, t.id); drop(t.outgoing, user.id);
        user.friends.push(t.id); t.friends.push(user.id);
      } else if (t.incoming.length >= 50) {
        throw bad('У игрока слишком много заявок');
      } else { user.outgoing.push(t.id); t.incoming.push(user.id); }
      save(); return friendsView(user);
    },
    'POST /api/friends/accept': async (req, body) => {
      const { user } = auth(req);
      const t = findUser(body.username);
      if (!t || !user.incoming.includes(t.id)) throw new HttpError(404, 'Заявка не найдена');
      drop(user.incoming, t.id); drop(t.outgoing, user.id);
      user.friends.push(t.id); t.friends.push(user.id);
      save(); return friendsView(user);
    },
    'POST /api/friends/decline': async (req, body) => { // отклонить входящую или отозвать исходящую
      const { user } = auth(req);
      const t = findUser(body.username);
      if (t) { drop(user.incoming, t.id); drop(t.outgoing, user.id); drop(user.outgoing, t.id); drop(t.incoming, user.id); save(); }
      return friendsView(user);
    },
    'POST /api/friends/remove': async (req, body) => {
      const { user } = auth(req);
      const t = findUser(body.username);
      if (t) { drop(user.friends, t.id); drop(t.friends, user.id); save(); }
      return friendsView(user);
    },

    'GET /api/chat/:username': async (req) => {
      const { user } = auth(req);
      const peerName = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice('/api/chat/'.length));
      const peer = findUser(peerName);
      if (!peer || !user.friends.includes(peer.id)) throw new HttpError(403, 'Переписка доступна только друзьям');
      const key = [user.id, peer.id].sort().join(':');
      return { messages: (db.messages[key] || []).slice(-100) };
    },
    'POST /api/chat/:username': async (req, body) => {
      const { user } = auth(req);
      const peerName = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice('/api/chat/'.length));
      const peer = findUser(peerName);
      if (!peer || !user.friends.includes(peer.id)) throw new HttpError(403, 'Переписка доступна только друзьям');
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message || message.length > 1000) throw bad('Сообщение должно содержать от 1 до 1000 символов');
      const key = [user.id, peer.id].sort().join(':');
      const list = db.messages[key] || (db.messages[key] = []);
      if (list.length && list[list.length - 1].from === user.name && Date.now() - list[list.length - 1].at < 450) throw new HttpError(429, 'Не отправляйте сообщения слишком быстро');
      list.push({ id: crypto.randomBytes(8).toString('hex'), from: user.name, to: peer.name, message, at: Date.now() });
      if (list.length > 200) list.splice(0, list.length - 200);
      save(); return { ok: true };
    },

    'POST /api/presence': async (req, body) => {
      const { user } = auth(req);
      const status = ['online', 'playing', 'offline'].includes(body.status) ? body.status : 'online';
      const p = { status, at: Date.now() };
      if (status === 'playing' && body.server) {
        const host = String(body.server.host || ''); const port = Number(body.server.port) || 25565;
        if (!HOST_RE.test(host) || host.startsWith('-') || port < 1 || port > 65535) throw bad('Некорректный адрес сервера');
        p.server = { host, port, name: String(body.server.name || '').slice(0, 40) };
        p.mc = String(body.mc || '').replace(/[^\w.\-]/g, '').slice(0, 20);
        p.loader = String(body.loader || '').replace(/[^\w]/g, '').slice(0, 12);
      }
      presence.set(user.id, p);
      return { ok: true };
    },
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      // за туннелем Cloudflare настоящий адрес клиента приходит в cf-connecting-ip (его подделать нельзя)
      const fwd = trustProxy === 'cloudflare' ? req.headers['cf-connecting-ip'] : (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0]);
      const ip = (fwd && String(fwd).trim()) || req.socket.remoteAddress || '?';
      if (limited('all:' + ip, 240, 60000)) throw new HttpError(429, 'Слишком много запросов');
      if (req.method === 'POST' && /^\/api\/(login|register)$/.test(url.pathname) && limited('auth:' + ip, 12, 60000)) throw new HttpError(429, 'Слишком много попыток входа, подождите минуту');
      let handler = routes[`${req.method} ${url.pathname}`];
      if (!handler && /^GET \/api\/chat\//.test(`${req.method} ${url.pathname}`)) handler = routes['GET /api/chat/:username'];
      if (!handler && /^POST \/api\/chat\//.test(`${req.method} ${url.pathname}`)) handler = routes['POST /api/chat/:username'];
      if (!handler) throw new HttpError(404, 'Не найдено');
      const body = req.method === 'POST' ? await readBody(req) : {};
      send(res, 200, await handler(req, body));
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.code, { error: e.message });
      console.error(e);
      send(res, 500, { error: 'Внутренняя ошибка сервера' });
    }
  });
  server.flush = () => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; fs.writeFileSync(dataFile, JSON.stringify(db)); } };
  return server;
}

module.exports = { createServer };

if (require.main === module) {
  const port = Number(process.env.PORT) || 8787;
  const s = createServer({ dataFile: process.env.DATA_FILE || path.join(__dirname, 'data.json'), trustProxy: process.env.TRUST_PROXY === 'cloudflare' ? 'cloudflare' : process.env.TRUST_PROXY === '1' });
  s.listen(port, () => console.log(`NEXORA Server слушает порт ${port}`));
  const stop = () => { s.flush(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}

'use strict';
// Коды приглашения, туннель (с поддельным cloudflared) и подборки модов: node test/invite.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
process.env.NEXORA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'nexora-inv-'));
const { createServer } = require('../server/server');
const social = require('../main/core/social');
const tunnel = require('../main/core/tunnel');
const modrinth = require('../main/core/modrinth');

let passed = 0;
const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; } };

const srv = createServer({ dataFile: path.join(process.env.NEXORA_HOME, 'srv.json'), trustProxy: 'cloudflare' });
srv.listen(0, '127.0.0.2', async () => { // 127.0.0.2: рабочий адрес, который лаунчер не считает «только этим компьютером»
  const url = 'http://127.0.0.2:' + srv.address().port;
  const post = async (p, body) => (await fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();

  await t('код приглашения: кодирование и разбор', () => {
    const c = social.encodeInvite('https://abc.trycloudflare.com', 'Steve');
    assert.ok(c.startsWith('NX1-'));
    assert.deepStrictEqual(social.decodeInvite(' ' + c + ' '), { url: 'https://abc.trycloudflare.com', username: 'Steve' });
  });
  await t('плохие коды отклоняются понятной ошибкой', () => {
    assert.throws(() => social.decodeInvite('hello'), /NX1/);
    assert.throws(() => social.decodeInvite('NX1-!!!!!!!!!!'), /NX1|повреждён/);
    assert.throws(() => social.decodeInvite('NX1-' + Buffer.from('{"u":1}').toString('base64url')), /повреждён/);
    assert.throws(() => social.decodeInvite(social.encodeInvite('http://127.0.0.1:8787', 'Steve')), /интернет/);
  });

  await t('друг принимает код: подключается к серверу хозяина, регистрируется, заявка уходит сама', async () => {
    const host = await post('/api/register', { username: 'HostPlayer', password: 'password123' });
    assert.ok(host.token, JSON.stringify(host));
    const code = social.encodeInvite(url, 'HostPlayer');
    const r = await social.acceptInvite(code);
    assert.strictEqual(r.pending, true);
    assert.strictEqual(social.status().pendingFriend, 'HostPlayer');
    const reg = await social.register('GuestPlayer', 'password123');
    assert.strictEqual(reg.friendRequested, 'HostPlayer');
    assert.strictEqual(social.status().pendingFriend, '');
    // хозяин видит входящую заявку
    const fl = await (await fetch(url + '/api/friends', { headers: { Authorization: 'Bearer ' + host.token } })).json();
    assert.ok(fl.incoming.includes('GuestPlayer'), JSON.stringify(fl));
  });
  await t('уже на том же сервере: код сразу добавляет в друзья; свой код отклоняется', async () => {
    const other = await post('/api/register', { username: 'ThirdOne', password: 'password123' });
    assert.ok(other.token);
    const r = await social.acceptInvite(social.encodeInvite(url, 'ThirdOne'));
    assert.strictEqual(r.added, true);
    await assert.rejects(social.acceptInvite(social.encodeInvite(url, 'GuestPlayer')), /собственный/);
  });
  await t('makeInvite: нужен вход и не-локальный адрес', () => {
    assert.throws(() => social.makeInvite('http://127.0.0.1:8787'), /компьютере/);
    assert.strictEqual(social.decodeInvite(social.makeInvite()).url, url);
    const c = social.makeInvite('https://x.trycloudflare.com');
    assert.strictEqual(social.decodeInvite(c).username, 'GuestPlayer');
  });

  await t('сервер за Cloudflare берёт адрес клиента из cf-connecting-ip', async () => {
    let last = 0;
    for (let i = 0; i < 40; i++) {
      const r = await fetch(url + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.7' }, body: JSON.stringify({ username: 'nobody', password: 'x' }) });
      last = r.status; if (last === 429) break;
    }
    assert.strictEqual(last, 429);
    const other = await fetch(url + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.99' }, body: JSON.stringify({ username: 'nobody', password: 'x' }) });
    assert.notStrictEqual(other.status, 429);
  });

  await t('tunnel: разбор адреса trycloudflare из вывода cloudflared', async () => {
    let killed = false;
    const fake = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => { killed = true; }; setTimeout(() => c.stderr.emit('data', 'INF |  https://quiet-river-1234.trycloudflare.com  |'), 10); return c; };
    const r = await tunnel.start(8787, { spawnFn: fake, binPath: 'fake' });
    assert.deepStrictEqual([r.state, r.url], ['on', 'https://quiet-river-1234.trycloudflare.com']);
    tunnel.stop();
    assert.ok(killed && tunnel.info().state === 'off');
  });
  await t('tunnel: таймаут и ошибка запуска дают понятное сообщение', async () => {
    const silent = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {}; return c; };
    const r = await tunnel.start(8787, { spawnFn: silent, binPath: 'fake', timeoutMs: 80 });
    assert.strictEqual(r.state, 'error'); assert.ok(r.error);
    tunnel.stop();
    const bad = () => { throw new Error('ENOENT'); };
    assert.strictEqual((await tunnel.start(8787, { spawnFn: bad, binPath: 'fake' })).state, 'error');
    tunnel.stop();
  });
  await t('tunnel.assetName', () => {
    assert.strictEqual(tunnel.assetName('win32', 'x64'), 'cloudflared-windows-amd64.exe');
    assert.strictEqual(tunnel.assetName('linux', 'arm64'), 'cloudflared-linux-arm64');
    assert.strictEqual(tunnel.assetName('darwin', 'x64'), 'cloudflared-darwin-amd64.tgz');
  });

  await t('подборки модов: объединение без дублей, сортировка, фильтр 18+', () => {
    const a = [{ id: '1', title: 'Guns', downloads: 5 }, { id: '2', title: 'Horror', downloads: 50 }];
    const b = [{ id: '2', title: 'Horror', downloads: 50 }, { id: '3', title: 'Jenny Mod', downloads: 9999 }, { id: '4', title: 'Cool', description: 'nsfw stuff', downloads: 1 }, { id: '5', title: 'Sextant Tools', downloads: 7 }];
    const m = modrinth.mergeHits([a, b]);
    assert.deepStrictEqual(m.map((h) => h.id), ['2', '5', '1']);
    assert.ok(['horror', 'guns', 'werewolf', 'vampire'].every((k) => modrinth.PRESETS[k]));
  });

  await t('фильтр 18+: ловит слитные названия, не режет обычные слова', () => {
    const bad = ['Jenny Mod', 'SexMod', 'lewdcraft', 'NSFW Skins', 'Hentai Pack', 'Booba Tweaks', 'Nude Textures', 'R18 Companions', 'x', 'Breasts+'];
    for (const title of bad) assert.ok(modrinth.isAdult({ title }) || title === 'x', title);
    assert.ok(modrinth.isAdult({ title: 'Cool', description: 'adult content, erotic scenes' }));
    assert.ok(modrinth.isAdult({ title: 'Cool', categories: ['nsfw'] }));
    const ok = ['Sodium', 'Essex Tools', 'Sextant', 'Unisex Skins', 'Breastplate Armor', 'Illustrations', 'Werewolves', 'Vampirism', 'Horror Mobs', 'Timeless and Classics Guns'];
    for (const title of ok) assert.ok(!modrinth.isAdult({ title }), title);
  });
  console.log(`\n${passed} passed`);
  srv.close();
  process.exit(process.exitCode || 0);
});

'use strict';
// Клиент друзей против настоящего сервера: node test/social.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.NEXORA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'nexora-soc-'));
const { createServer } = require('../server/server');
const social = require('../main/core/social');
const store = require('../main/core/store');

let passed = 0;
const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; } };

const srv = createServer({ dataFile: path.join(process.env.NEXORA_HOME, 'srv.json') });
srv.listen(0, '127.0.0.1', async () => {
  const url = 'http://127.0.0.1:' + srv.address().port;
  const raw = async (p, body, token) => (await fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();

  await t('normalizeUrl / isSecure', () => {
    assert.strictEqual(social.normalizeUrl('nexora.example.com/'), 'https://nexora.example.com');
    assert.strictEqual(social.normalizeUrl('192.168.1.5:8787'), 'http://192.168.1.5:8787');
    assert.throws(() => social.normalizeUrl('ftp://x'), /http/);
    assert.ok(social.isSecure('https://a.b') && social.isSecure('http://localhost:1') && !social.isSecure('http://5.6.7.8:8787'));
  });
  await t('setUrl проверяет, что там сервер NEXORA', async () => {
    await assert.rejects(social.setUrl('http://127.0.0.1:1'), /подключиться/);
    assert.strictEqual((await social.setUrl(url)).url, url);
  });
  await t('регистрация сохраняет токен и ник; токен не светится в status()', async () => {
    const st = await social.register('Alice', 'password1');
    assert.ok(st.loggedIn && st.username === 'Alice');
    assert.strictEqual(store.getConfig().nickname, 'Alice');
    assert.ok(store.getConfig().social.token.length === 64);
    assert.ok(!('token' in st));
  });
  await t('друзья и статус «играет на сервере»', async () => {
    const bob = (await raw('/api/register', { username: 'Bob', password: 'password2' })).token;
    await social.friendAction('add', 'Bob');
    await raw('/api/friends/accept', { username: 'Alice' }, bob);
    store.setConfig({ social: { share: { enabled: true, host: 'play.test.net', port: 25570, name: 'Мир' } } });
    await social.sendPresence({ gameRunning: false });
    let f = (await social.friends()).friends[0];
    assert.strictEqual(f.username, 'Bob');
    // Bob видит Alice: онлайн, но не играет (игра не запущена)
    const bobView = await (await fetch(url + '/api/friends', { headers: { Authorization: 'Bearer ' + bob } })).json();
    assert.ok(bobView.friends[0].online && bobView.friends[0].playing === null);
    await social.sendPresence({ gameRunning: true, mc: '1.21.4', loader: 'fabric' });
    const v2 = await (await fetch(url + '/api/friends', { headers: { Authorization: 'Bearer ' + bob } })).json();
    assert.deepStrictEqual(v2.friends[0].playing, { server: { host: 'play.test.net', port: 25570, name: 'Мир' }, mc: '1.21.4', loader: 'fabric' });
    store.setConfig({ social: { share: { enabled: false } } });
    await social.sendPresence({ gameRunning: true, mc: '1.21.4', loader: 'fabric' });
    const v3 = await (await fetch(url + '/api/friends', { headers: { Authorization: 'Bearer ' + bob } })).json();
    assert.strictEqual(v3.friends[0].playing, null); // без разрешения адрес не раскрывается
  });
  await t('неверный пароль и выход', async () => {
    await social.logout();
    assert.ok(!social.status().loggedIn);
    await assert.rejects(social.login('Alice', 'wrongpass1'), /Неверный/);
    assert.ok((await social.login('Alice', 'password1')).loggedIn);
  });
  console.log(`\n${passed} тестов пройдено`);
  srv.close(); srv.closeAllConnections && srv.closeAllConnections();
  setTimeout(() => process.exit(process.exitCode || 0), 100);
});

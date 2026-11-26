'use strict';
// Тесты сервера NEXORA: node test/server.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createServer } = require('../server/server');

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-srv-')), 'data.json');
const srv = createServer({ dataFile: file });
let base;
let passed = 0;
const call = async (method, p, body, token) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; } };

srv.listen(0, '127.0.0.1', async () => {
  base = 'http://127.0.0.1:' + srv.address().port;
  let A, B;
  await t('регистрация и валидация', async () => {
    assert.strictEqual((await call('POST', '/api/register', { username: 'ab', password: '12345678' })).status, 400);
    assert.strictEqual((await call('POST', '/api/register', { username: 'Alice', password: 'short' })).status, 400);
    const a = await call('POST', '/api/register', { username: 'Alice', password: 'password1' });
    assert.strictEqual(a.status, 200); A = a.body.token; assert.match(A, /^[0-9a-f]{64}$/);
    assert.strictEqual((await call('POST', '/api/register', { username: 'alice', password: 'password1' })).status, 409); // регистр не важен
    B = (await call('POST', '/api/register', { username: 'Bob_1', password: 'password2' })).body.token;
  });
  await t('вход / неверный пароль / /me', async () => {
    assert.strictEqual((await call('POST', '/api/login', { username: 'Alice', password: 'wrongpass' })).status, 401);
    assert.strictEqual((await call('POST', '/api/login', { username: 'nobody', password: 'wrongpass' })).status, 401);
    const l = await call('POST', '/api/login', { username: 'ALICE', password: 'password1' });
    assert.strictEqual(l.status, 200);
    assert.strictEqual((await call('GET', '/api/me', null, l.body.token)).body.username, 'Alice');
    assert.strictEqual((await call('GET', '/api/me')).status, 401);
    assert.strictEqual((await call('GET', '/api/me', null, 'f'.repeat(64))).status, 401);
  });
  await t('друзья: заявка → принять', async () => {
    assert.strictEqual((await call('POST', '/api/friends/add', { username: 'Alice' }, A)).status, 400); // себя нельзя
    assert.strictEqual((await call('POST', '/api/friends/add', { username: 'ghost' }, A)).status, 404);
    const r = await call('POST', '/api/friends/add', { username: 'bob_1' }, A);
    assert.deepStrictEqual(r.body.outgoing, ['Bob_1']);
    assert.strictEqual((await call('POST', '/api/friends/add', { username: 'bob_1' }, A)).status, 400); // повтор
    assert.deepStrictEqual((await call('GET', '/api/friends', null, B)).body.incoming, ['Alice']);
    assert.strictEqual((await call('POST', '/api/friends/accept', { username: 'Alice' }, A)).status, 404); // принимает только получатель
    const ok = await call('POST', '/api/friends/accept', { username: 'Alice' }, B);
    assert.deepStrictEqual(ok.body.friends.map((f) => f.username), ['Alice']);
    assert.deepStrictEqual((await call('GET', '/api/friends', null, A)).body.friends.map((f) => f.username), ['Bob_1']);
  });
  await t('встречная заявка сразу делает друзьями; отклонение; удаление', async () => {
    const C = (await call('POST', '/api/register', { username: 'Carl', password: 'password3' })).body.token;
    await call('POST', '/api/friends/add', { username: 'Carl' }, A);
    const r = await call('POST', '/api/friends/add', { username: 'Alice' }, C);
    assert.deepStrictEqual(r.body.friends.map((f) => f.username), ['Alice']);
    await call('POST', '/api/friends/remove', { username: 'Carl' }, A);
    assert.strictEqual((await call('GET', '/api/friends', null, C)).body.friends.length, 0);
    await call('POST', '/api/friends/add', { username: 'Carl' }, A);
    await call('POST', '/api/friends/decline', { username: 'Alice' }, C);
    assert.strictEqual((await call('GET', '/api/friends', null, A)).body.outgoing.length, 0);
  });
  await t('присутствие: видно только друзьям, адрес проверяется', async () => {
    assert.strictEqual((await call('GET', '/api/friends', null, A)).body.friends[0].online, false);
    assert.strictEqual((await call('POST', '/api/presence', { status: 'playing', server: { host: '-bad host', port: 25565 } }, B)).status, 400);
    assert.strictEqual((await call('POST', '/api/presence', { status: 'playing', server: { host: 'play.example.com', port: 25570, name: 'Мой сервер' }, mc: '1.21.4', loader: 'fabric' }, B)).status, 200);
    const f = (await call('GET', '/api/friends', null, A)).body.friends[0];
    assert.ok(f.online);
    assert.deepStrictEqual(f.playing, { server: { host: 'play.example.com', port: 25570, name: 'Мой сервер' }, mc: '1.21.4', loader: 'fabric' });
    const D = (await call('POST', '/api/register', { username: 'Dave', password: 'password4' })).body.token;
    assert.strictEqual((await call('GET', '/api/friends', null, D)).body.friends.length, 0); // посторонний ничего не видит
    await call('POST', '/api/presence', { status: 'offline' }, B);
    assert.strictEqual((await call('GET', '/api/friends', null, A)).body.friends[0].online, false);
  });
  await t('личные сообщения доступны только взаимным друзьям и ограничены по длине', async () => {
    const sent = await call('POST', '/api/chat/Bob_1', { message: 'Привет, пойдём играть?' }, A);
    assert.strictEqual(sent.status, 200);
    const received = await call('GET', '/api/chat/Alice', null, B);
    assert.strictEqual(received.status, 200);
    assert.strictEqual(received.body.messages[0].message, 'Привет, пойдём играть?');
    assert.strictEqual((await call('POST', '/api/chat/Bob_1', { message: 'x'.repeat(1001) }, A)).status, 400);
    assert.strictEqual((await call('GET', '/api/chat/Alice', null, (await call('POST', '/api/register', { username: 'Eve', password: 'password5' })).body.token)).status, 403);
  });
  await t('выход закрывает сессию; пароль не хранится в открытом виде', async () => {
    await call('POST', '/api/logout', {}, B);
    assert.strictEqual((await call('GET', '/api/me', null, B)).status, 401);
    srv.flush();
    const raw = fs.readFileSync(file, 'utf8');
    assert.ok(!raw.includes('password1') && !raw.includes(A));
  });
  await t('лимит попыток входа и размер запроса', async () => {
    let last;
    for (let i = 0; i < 14; i++) last = await call('POST', '/api/login', { username: 'Alice', password: 'wrongpass' });
    assert.strictEqual(last.status, 429);
    const big = await fetch(base + '/api/presence', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(10000) }).catch(() => null);
    assert.ok(!big || [413, 429, 400].includes(big.status));
  });
  console.log(`\n${passed} тестов пройдено`);
  srv.close(); srv.closeAllConnections && srv.closeAllConnections();
  setTimeout(() => process.exit(process.exitCode || 0), 100);
});

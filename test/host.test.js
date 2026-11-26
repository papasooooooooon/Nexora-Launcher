'use strict';
// Встроенный сервер аккаунтов: регистрация и вход «из коробки»: node test/host.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.NEXORA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'nexora-host-'));
const { createServer } = require('../server/server');
const host = require('../main/core/hostserver');
const social = require('../main/core/social');
const store = require('../main/core/store');

let passed = 0;
const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; } };

(async () => {
  await t('первый запуск: сервер поднимается сам, регистрация и вход работают без ввода адреса', async () => {
    assert.strictEqual(store.getConfig().social.url, '');
    const st = await host.ensureLocal({ port: 0 });
    assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(st.url), st.url);
    assert.ok(host.info().running && store.getConfig().social.hostEnabled);
    assert.ok((await social.register('Игрок', 'password1').catch((e) => e)).message.includes('Ник'));
    assert.ok((await social.register('Player_1', 'password1')).loggedIn);
    assert.strictEqual(store.getConfig().nickname, 'Player_1');
    await social.logout();
    assert.ok((await social.login('player_1', 'password1')).loggedIn); // регистр ника не важен
  });
  await t('повторный вызов ничего не ломает', async () => {
    const before = host.info().port;
    await host.ensureLocal({ port: 0 });
    assert.strictEqual(host.info().port, before);
  });
  await t('чужой выбранный сервер не перезаписывается', async () => {
    store.setConfig({ social: { url: 'https://example.com' } });
    assert.strictEqual((await host.ensureLocal()).url, 'https://example.com');
    store.setConfig({ social: { url: `http://127.0.0.1:${host.info().port}` } });
  });
  await t('остановка сбрасывает автозапуск; порт, занятый другим NEXORA, используется повторно', async () => {
    const p = host.info().port;
    await host.stop();
    assert.ok(!host.info().running && !store.getConfig().social.hostEnabled);
    const http = require('http');
    const other = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.setHeader('connection', 'close'); res.end(JSON.stringify({ name: 'NEXORA Server' })); });
    await new Promise((r) => other.listen(p, '0.0.0.0', r));
    const i = await host.start({ port: p });
    assert.ok(i.running && i.external);
    await host.stop();
    other.closeAllConnections && other.closeAllConnections();
    await new Promise((r) => other.close(r));
  });
  await t('порт занят посторонней программой: понятная ошибка', async () => {
    const http = require('http');
    const dummy = http.createServer((q, r) => r.end('hi'));
    await new Promise((r) => dummy.listen(0, '0.0.0.0', r));
    const p = dummy.address().port;
    await assert.rejects(host.start({ port: p }), /занят другой программой/);
    dummy.close(); dummy.closeAllConnections && dummy.closeAllConnections();
  });
  await t('автозапуск при старте лаунчера, если сервер был включён', async () => {
    store.setConfig({ social: { hostEnabled: true } });
    await host.autostart();
    assert.ok(host.info().running);
    await host.stop();
  });
  console.log(`\n${passed} тестов пройдено`);
  setTimeout(() => process.exit(process.exitCode || 0), 100);
})();

'use strict';
// Загрузчики, OptiFine и разбор вылетов (без сети): node test/loaders.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.NEXORA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'nexora-ld-'));
const loaders = require('../main/core/loaders');
const optifine = require('../main/core/optifine');
const crash = require('../main/core/crash');
const store = require('../main/core/store');
const util = require('../main/core/util');
const { createZip } = require('./zipmake');

let passed = 0;
const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; } };

(async () => {
  await t('Forge: maven-metadata даёт все версии', () => {
    const xml = '<versions><version>1.20.1-47.3.0</version><version>1.20.1-47.2.0</version><version>1.7.10-10.13.4.1614-1.7.10</version><version>junk</version></versions>';
    assert.deepStrictEqual(loaders.parseForgeMetadata(xml), ['1.20.1-47.3.0', '1.20.1-47.2.0', '1.7.10-10.13.4.1614-1.7.10']);
  });
  await t('NeoForge -> версия Minecraft', () => {
    assert.strictEqual(loaders.neoMc('21.4.12'), '1.21.4');
    assert.strictEqual(loaders.neoMc('21.0.5'), '1.21');
    assert.strictEqual(loaders.neoMc('20.2.86'), '1.20.2');
    assert.strictEqual(loaders.neoMc('19.1.0'), null);
  });
  await t('типы сборок включают OptiFine', () => assert.ok(['optifine', 'forge-optifine'].every((l) => loaders.LOADERS.includes(l))));

  await t('OptiFine: имя файла разбирается', () => {
    assert.deepStrictEqual(optifine.parseName('/x/OptiFine_1.20.1_HD_U_I6.jar'), { mc: '1.20.1', edition: 'HD_U_I6' });
    assert.strictEqual(optifine.parseName('mod.jar'), null);
  });
  const mk = (name, entries) => { const p = path.join(process.env.NEXORA_HOME, name); fs.writeFileSync(p, createZip(entries)); return p; };
  const big = require('crypto').randomBytes(120000);
  await t('OptiFine: настоящий установщик принимается и копируется', () => {
    const jar = mk('OptiFine_1.20.1_HD_U_I6.jar', [{ name: 'optifine/Installer.class', data: big }]);
    const r = optifine.importInstaller(jar);
    assert.strictEqual(r.mc, '1.20.1');
    assert.ok(fs.existsSync(r.path));
  });
  await t('OptiFine: чужой JAR и мусор отклоняются', () => {
    assert.throws(() => optifine.validate(mk('OptiFine_1.20.1_X.jar', [{ name: 'a.class', data: big }])), /не установщик/);
    fs.writeFileSync(path.join(process.env.NEXORA_HOME, 'bad.jar'), Buffer.alloc(200000, 1));
    assert.throws(() => optifine.validate(path.join(process.env.NEXORA_HOME, 'bad.jar')), /повреждён|ZIP/);
    assert.throws(() => optifine.validate(mk('Other_1.20.1.jar', [{ name: 'optifine/Installer.class', data: big }])), /версию/);
  });
  await t('Forge + OptiFine: JAR кладётся в mods, старый OptiFine убирается, версия проверяется', () => {
    const jar = path.join(process.env.NEXORA_HOME, 'optifine', 'OptiFine_1.20.1_HD_U_I6.jar');
    const p = store.createProfile({ name: 'T', mc: '1.20.1', loader: 'forge-optifine', optifineJar: jar });
    const mods = path.join(util.P.profiles(), p.id, 'mods');
    fs.writeFileSync(path.join(mods, 'OptiFine_1.20.1_HD_U_H9.jar'), 'old');
    const target = optifine.ensureInMods(p);
    assert.ok(fs.existsSync(target) && !fs.existsSync(path.join(mods, 'OptiFine_1.20.1_HD_U_H9.jar')));
    assert.throws(() => optifine.ensureInMods({ ...p, mc: '1.19.4' }), /не подходит/);
    assert.throws(() => optifine.ensureInMods({ ...p, optifineJar: '' }), /выберите установщик/);
  });
  await t('OptiFine: установленная версия находится по папке', () => {
    const d = path.join(util.P.versions(), '1.20.1-OptiFine_HD_U_I6'); fs.mkdirSync(d, { recursive: true });
    assert.strictEqual(optifine.installedVersionId('1.20.1'), null);
    fs.writeFileSync(path.join(d, '1.20.1-OptiFine_HD_U_I6.json'), '{}');
    assert.strictEqual(optifine.installedVersionId('1.20.1'), '1.20.1-OptiFine_HD_U_I6');
    assert.strictEqual(optifine.installedVersionId('1.19.4'), null);
  });

  await t('crash.analyze: подсказки по типичным ошибкам', () => {
    const ids = (l, c = 1) => crash.analyze(l, c).map((h) => h.id);
    assert.deepStrictEqual(ids(['java.lang.OutOfMemoryError: Java heap space']), ['oom']);
    assert.ok(ids(['Caused by: java.lang.UnsupportedClassVersionError: class file version 65.0']).includes('java'));
    assert.ok(ids(['Missing or unsupported mandatory dependencies: fabric-api']).includes('deps'));
    assert.ok(ids(['Error: Could not reserve enough space for object heap']).includes('heap'));
    assert.deepStrictEqual(ids(['всё странно'], 3), ['unknown']);
    assert.deepStrictEqual(ids(['ok'], 0), []);
  });

  await t('смена версии/загрузчика сбрасывает установленную версию', () => {
    const p = store.createProfile({ name: 'U', mc: '1.20.1', loader: 'forge' });
    store.updateProfile(p.id, { versionId: 'forge-x' });
    assert.strictEqual(store.updateProfile(p.id, { name: 'U2' }).versionId, 'forge-x');
    assert.strictEqual(store.updateProfile(p.id, { loader: 'forge-optifine' }).versionId, '');
  });
  await t('writeJson атомарна: временного файла не остаётся, данные читаются', () => {
    const f = path.join(process.env.NEXORA_HOME, 'a', 'x.json');
    util.writeJson(f, { a: 1 });
    assert.deepStrictEqual(util.readJson(f), { a: 1 });
    assert.ok(!fs.existsSync(f + '.tmp'));
  });
  await t('экспорт/импорт сборки: только безопасные поля, мусор отклоняется', () => {
    const p = store.createProfile({ name: 'Моя', mc: '1.20.1', loader: 'forge', ram: 6144, optifineJar: 'C:/secret.jar' });
    const ex = store.exportProfile(p.id);
    assert.strictEqual(ex.nexoraProfile, 1);
    assert.ok(!('optifineJar' in ex) && !('id' in ex));
    const im = store.importProfile(JSON.parse(JSON.stringify(ex)));
    assert.deepStrictEqual([im.mc, im.loader, im.ram, im.versionId], ['1.20.1', 'forge', 6144, '']);
    assert.throws(() => store.importProfile({ mc: '1.20.1' }), /не файл/);
    assert.throws(() => store.importProfile({ nexoraProfile: 1, mc: '../../x' }), /версии/);
    assert.strictEqual(store.importProfile({ nexoraProfile: 1, mc: '1.20.1', loader: 'evil', ram: 999999 }).ram, 32768);
  });
  await t('токен шифруется кодеком и читается обратно; без кодека работает как раньше', () => {
    store.setConfig({ social: { token: 'secret-token' } });
    assert.strictEqual(store.getConfig().social.token, 'secret-token');
    store.setSecretCodec({ encrypt: (t) => Buffer.from(t).toString('base64'), decrypt: (b) => Buffer.from(b, 'base64').toString() });
    store.setConfig({});
    const raw = JSON.parse(fs.readFileSync(util.P.config(), 'utf8'));
    assert.ok(raw.social.token.startsWith('enc:') && !raw.social.token.includes('secret-token'));
    assert.strictEqual(store.getConfig().social.token, 'secret-token');
    store.setSecretCodec(null);
    assert.strictEqual(store.getConfig().social.token, '');
    store.setConfig({ social: { token: '' } });
  });
  await t('modrinth: некорректный id сборки отклоняется (защита от ../)', () => {
    const mr = require('../main/core/modrinth');
    assert.throws(() => mr.listInstalled('../../etc', 'mod'), /id сборки/);
    assert.throws(() => mr.listInstalled('default', 'evil'), /тип/);
  });
  console.log(`\n${passed} passed`);
})();

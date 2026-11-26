'use strict';
// Офлайн-тесты ядра (без сети): node test/core.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createZip } = require('./zipmake');

process.env.NEXORA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'nexora-test-'));
const util = require('../main/core/util');
const store = require('../main/core/store');
const launch = require('../main/core/launch');
const java = require('../main/core/java');
const versions = require('../main/core/versions');

let passed = 0;
const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; } };

(async () => {
  await t('mavenPath', () => {
    assert.strictEqual(util.mavenPath('net.fabricmc:fabric-loader:0.16.9'), 'net/fabricmc/fabric-loader/0.16.9/fabric-loader-0.16.9.jar');
    assert.strictEqual(util.mavenPath('a.b:c:1.0:natives-linux'), 'a/b/c/1.0/c-1.0-natives-linux.jar');
    assert.strictEqual(util.mavenPath('a.b:c:1.0@zip'), 'a/b/c/1.0/c-1.0.zip');
  });

  await t('rulesAllow', () => {
    assert.ok(util.rulesAllow(undefined));
    assert.ok(util.rulesAllow([{ action: 'allow' }]));
    assert.ok(!util.rulesAllow([{ action: 'allow' }, { action: 'disallow', os: { name: util.osName() } }]));
    assert.ok(util.rulesAllow([{ action: 'allow', os: { name: util.osName() } }]));
    assert.ok(!util.rulesAllow([{ action: 'allow', os: { name: 'nonexistent' } }]));
    assert.ok(!util.rulesAllow([{ action: 'allow', features: { is_demo_user: true } }], {}));
  });

  await t('requiredJava', () => {
    assert.strictEqual(java.requiredJava(null, '1.21.4'), 21);
    assert.strictEqual(java.requiredJava(null, '1.20.1'), 17);
    assert.strictEqual(java.requiredJava(null, '1.20.6'), 21);
    assert.strictEqual(java.requiredJava(null, '1.16.5'), 8);
    assert.strictEqual(java.requiredJava({ javaVersion: { majorVersion: 25 } }, '1.99'), 25);
    const list = [{ major: 21, path: 'a' }, { major: 8, path: 'b' }];
    assert.strictEqual(java.pickJava(list, 8).path, 'b');
    assert.strictEqual(java.pickJava(list, 17).path, 'a');
    assert.strictEqual(java.pickJava([{ major: 8, path: 'b' }], 17), null);
  });

  await t('offlineUuid совпадает с Minecraft (md5 OfflinePlayer)', () => {
    // известное значение для ника "Notch" в офлайн-режиме
    assert.strictEqual(launch.offlineUuid('Notch'), 'b50ad385-829d-3141-a216-7e7d7539ba7f');
  });

  await t('optimizedJvmArgs', () => {
    const a = launch.optimizedJvmArgs(4096, 17);
    assert.ok(a.includes('-XX:+UseG1GC') && a.includes('-XX:G1HeapRegionSize=8M'));
    assert.ok(launch.optimizedJvmArgs(16384, 21).includes('-XX:G1HeapRegionSize=16M'));
  });

  await t('профили: создать / копировать / переименовать / удалить', () => {
    const first = store.listProfiles();
    assert.strictEqual(first.length, 1);
    const p = store.createProfile({ name: 'A', mc: '1.20.1', loader: 'forge' });
    const c = store.copyProfile(p.id);
    assert.ok(c.id !== p.id && c.name.includes('копия'));
    const u = store.updateProfile(p.id, { name: 'B' });
    assert.strictEqual(u.name, 'B');
    store.updateProfile(p.id, { versionId: 'x' });
    assert.strictEqual(store.updateProfile(p.id, { mc: '1.19.4' }).versionId, ''); // смена версии сбрасывает установку
    assert.strictEqual(store.deleteProfile(c.id).length, 2);
    store.deleteProfile(p.id);
    assert.throws(() => store.deleteProfile('default'), /последний/);
  });

  await t('конфиг: слияние темы и статистика', () => {
    store.setConfig({ theme: { accent: '#ff0000' } });
    const c = store.getConfig();
    assert.strictEqual(c.theme.accent, '#ff0000');
    assert.strictEqual(c.theme.blur, 18);
    store.addPlaytime('default', 125);
    assert.strictEqual(store.getConfig().playtime.default, 125);
  });

  await t('скины: валидация PNG', () => {
    const bad = path.join(process.env.NEXORA_HOME, 'bad.png');
    fs.writeFileSync(bad, 'not a png at all, definitely long enough to pass length check');
    assert.throws(() => store.addSkin(bad), /PNG/);
    const png = (w, h) => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
    const f1 = path.join(process.env.NEXORA_HOME, 's.png'); fs.writeFileSync(f1, png(64, 64));
    assert.ok(store.addSkin(f1, { model: 'slim' }).id);
    const f2 = path.join(process.env.NEXORA_HOME, 's2.png'); fs.writeFileSync(f2, png(128, 128));
    assert.throws(() => store.addSkin(f2), /размер/);
    assert.strictEqual(store.listSkins().length, 1);
  });

  await t('unzipJar (store + deflate)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-'));
    fs.writeFileSync(path.join(dir, 'a.txt'), 'hello'.repeat(200));
    fs.mkdirSync(path.join(dir, 'META-INF'));
    fs.writeFileSync(path.join(dir, 'META-INF', 'skip.txt'), 'x');
    fs.writeFileSync(path.join(dir, 't.zip'), createZip([{ name: 'a.txt', data: Buffer.from('hello'.repeat(200)) }, { name: 'META-INF/skip.txt', data: Buffer.from('x') }, { name: '../evil.txt', data: Buffer.from('bad') }]));
    const out = path.join(dir, 'out');
    launch.unzipJar(path.join(dir, 't.zip'), out, ['META-INF/']);
    assert.strictEqual(fs.readFileSync(path.join(out, 'a.txt'), 'utf8'), 'hello'.repeat(200));
    assert.ok(!fs.existsSync(path.join(out, 'META-INF')));
    assert.ok(!fs.existsSync(path.join(dir, 'evil.txt')));
  });

  await t('inheritsFrom + buildLaunch (локальный фейковый профиль)', async () => {
    const vdir = path.join(util.P.versions(), 'fake-vanilla'); fs.mkdirSync(vdir, { recursive: true });
    fs.writeFileSync(path.join(vdir, 'fake-vanilla.json'), JSON.stringify({
      id: 'fake-vanilla', type: 'release', mainClass: 'net.minecraft.client.main.Main', assets: 'x', assetIndex: { id: 'x', url: '', sha1: '' },
      javaVersion: { majorVersion: 8 },
      libraries: [{ name: 'com.example:lib:1.0', downloads: { artifact: { path: 'com/example/lib/1.0/lib-1.0.jar', url: 'http://x', sha1: 'a' } } },
        { name: 'bad:os:1', rules: [{ action: 'allow', os: { name: 'nonexistent' } }], downloads: { artifact: { path: 'bad/os.jar', url: 'x', sha1: 'a' } } }],
      arguments: { jvm: ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}'], game: ['--username', '${auth_player_name}', '--version', '${version_name}', { rules: [{ action: 'allow', features: { has_custom_resolution: true } }], value: ['--width', '${resolution_width}'] }] },
      downloads: { client: { url: 'x', sha1: 'a' } },
    }));
    const cdir = path.join(util.P.versions(), 'fake-fabric'); fs.mkdirSync(cdir, { recursive: true });
    fs.writeFileSync(path.join(cdir, 'fake-fabric.json'), JSON.stringify({
      id: 'fake-fabric', inheritsFrom: 'fake-vanilla', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      libraries: [{ name: 'net.fabricmc:fabric-loader:0.16.9', url: 'https://maven.fabricmc.net/' }], arguments: { game: [], jvm: ['-DFabricMcEmu= net.minecraft.client.main.Main '] },
    }));
    const merged = await versions.resolveVersion('fake-fabric');
    assert.strictEqual(merged.mainClass, 'net.fabricmc.loader.impl.launch.knot.KnotClient');
    assert.strictEqual(merged.libraries.length, 3);
    assert.ok(merged.assetIndex && merged.arguments.game.includes('--username'));

    const spec = await launch.buildLaunch({ id: 'p', mc: 'fake-vanilla', versionId: 'fake-fabric', javaPath: 'java', ram: 3072, width: 1000, height: 600, optimized: true, jvmArgs: '-Dcustom=1' }, { name: 'Tester' }, {});
    const a = spec.args;
    assert.ok(a.includes('-Xmx3072M') && a.includes('-Dcustom=1') && a.includes('-XX:+UseG1GC'));
    assert.strictEqual(a[a.indexOf('--username') + 1], 'Tester');
    assert.strictEqual(a[a.indexOf('--width') + 1], '1000');
    const cp = a[a.indexOf('-cp') + 1];
    assert.ok(cp.includes('lib-1.0.jar') && cp.includes('fabric-loader-0.16.9.jar') && !cp.includes('os.jar'));
    assert.strictEqual(a[a.indexOf('net.fabricmc.loader.impl.launch.knot.KnotClient') - 0], 'net.fabricmc.loader.impl.launch.knot.KnotClient');
  });

  await t('pickJava: для Java 8 новая версия не подходит', () => {
    assert.strictEqual(java.pickJava([{ major: 21, path: 'a' }], 8), null);
    assert.strictEqual(java.pickJava([{ major: 21, path: 'a' }], 17).path, 'a');
    assert.ok(/api\.adoptium\.net\/v3\/binary\/latest\/21\/ga\/.+\/jre\/hotspot/.test(java.adoptiumUrl(21)));
  });

  await t('parseJoin принимает только безопасные адреса', () => {
    assert.deepStrictEqual(launch.parseJoin('mc.example.com:25570'), { host: 'mc.example.com', port: 25570 });
    assert.deepStrictEqual(launch.parseJoin({ host: '26.1.2.3' }), { host: '26.1.2.3', port: 25565 });
    for (const bad of ['-Xmx9G', 'a b', 'x;rm', '', null, { host: 'ok', port: 70000 }]) assert.strictEqual(launch.parseJoin(bad), null, String(bad));
  });

  await t('вход на сервер: 1.20+ через quickPlayMultiplayer, старые через --server/--port', async () => {
    const mk = (id, extra) => { const d = path.join(util.P.versions(), id); fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, id + '.json'), JSON.stringify({ id, type: 'release', mainClass: 'M', assets: 'x', assetIndex: { id: 'x', url: '', sha1: '' }, libraries: [], downloads: { client: { url: 'x', sha1: 'a' } }, ...extra })); };
    mk('qp-new', { arguments: { jvm: ['-cp', '${classpath}'], game: ['--username', '${auth_player_name}', { rules: [{ action: 'allow', features: { is_quick_play_multiplayer: true } }], value: ['--quickPlayMultiplayer', '${quickPlayMultiplayer}'] }] } });
    mk('qp-old', { minecraftArguments: '--username ${auth_player_name}' });
    const base = { id: 'p', ram: 2048, javaPath: 'java', mc: '1.99' };
    const n = (await launch.buildLaunch({ ...base, mc: 'qp-new', versionId: 'qp-new', joinServer: 'play.x.com:25570' }, { name: 'T' }, {})).args;
    assert.strictEqual(n[n.indexOf('--quickPlayMultiplayer') + 1], 'play.x.com:25570');
    assert.ok(!n.includes('--server'));
    const o = (await launch.buildLaunch({ ...base, mc: 'qp-old', versionId: 'qp-old', joinServer: 'play.x.com' }, { name: 'T' }, {})).args;
    assert.strictEqual(o[o.indexOf('--server') + 1], 'play.x.com'); assert.strictEqual(o[o.indexOf('--port') + 1], '25565');
    const none = (await launch.buildLaunch({ ...base, mc: 'qp-new', versionId: 'qp-new' }, { name: 'T' }, {})).args;
    assert.ok(!none.includes('--quickPlayMultiplayer'));
  });

  await t('каталог скинов: разбор ответа Mojang и защита от чужих адресов', () => {
    const sc = require('../main/core/skincatalog');
    const enc = (o) => ({ properties: [{ name: 'textures', value: Buffer.from(JSON.stringify(o)).toString('base64') }] });
    const ok = sc.parseTextures(enc({ textures: { SKIN: { url: 'https://textures.minecraft.net/texture/abc', metadata: { model: 'slim' } } } }));
    assert.deepStrictEqual(ok, { url: 'https://textures.minecraft.net/texture/abc', model: 'slim' });
    assert.throws(() => sc.parseTextures(enc({ textures: { SKIN: { url: 'https://evil.example.com/a.png' } } })), /Недопустимый/);
    assert.throws(() => sc.parseTextures(enc({ textures: {} })), /стандартный/);
    assert.throws(() => sc.parseTextures({ properties: [] }), /нет данных/);
    return sc.lookup('a b').then(() => assert.fail('ожидалась ошибка'), (e) => assert.match(e.message, /Ник/));
  });

  console.log(`\n${passed} тестов пройдено`);
})();

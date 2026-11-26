'use strict';
// Установка загрузчиков модов: Fabric, Quilt (через meta API), Forge/NeoForge (через официальный installer.jar).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { P, getJson, download, ensureDir, writeJson, readJson } = require('./util');
const versions = require('./versions');

const FABRIC_META = 'https://meta.fabricmc.net/v2';
const QUILT_META = 'https://meta.quiltmc.org/v3';
const FORGE_PROMOS = 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json';
const FORGE_MAVEN = 'https://maven.minecraftforge.net/net/minecraftforge/forge';
const NEO_META = 'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge';
const FORGE_META = 'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml';
const NEO_MAVEN = 'https://maven.neoforged.net/releases/net/neoforged/neoforge';

const LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge', 'optifine', 'forge-optifine'];

// Forge: maven-metadata.xml содержит ВСЕ сборки (в promotions только latest/recommended).
function parseForgeMetadata(xml) {
  return [...String(xml).matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]).filter((v) => /^\d+\.\d+(\.\d+)?-/.test(v));
}
// NeoForge 21.4.x -> 1.21.4, 21.0.x -> 1.21, 20.2.x -> 1.20.2
function neoMc(v) {
  const m = /^(\d+)\.(\d+)\./.exec(v);
  if (!m || Number(m[1]) < 20) return null;
  return `1.${m[1]}${m[2] === '0' ? '' : '.' + m[2]}`;
}
async function getText(url) {
  const { request } = require('./util');
  const res = await request(url);
  const chunks = [];
  for await (const c of res) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}
const memo = new Map();
async function cached(key, fn, ttl = 10 * 60 * 1000) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  const v = await fn();
  memo.set(key, { at: Date.now(), v });
  return v;
}

// Какие версии Minecraft вообще поддерживает загрузчик (для фильтра в редакторе сборки).
async function supportedMc(loader) {
  const base = loader === 'forge-optifine' ? 'forge' : loader;
  return cached('mc:' + base, async () => {
    if (base === 'fabric') return (await getJson(`${FABRIC_META}/versions/game`)).map((x) => x.version);
    if (base === 'quilt') return (await getJson(`${QUILT_META}/versions/game`)).map((x) => x.version);
    if (base === 'forge') return [...new Set(parseForgeMetadata(await getText(FORGE_META)).map((v) => v.split('-')[0]))];
    if (base === 'neoforge') return [...new Set(((await getJson(NEO_META)).versions || []).map(neoMc).filter(Boolean))];
    return null; // null = без ограничений
  });
}

// ---------- списки версий загрузчиков для данной версии MC ----------
async function listLoaderVersions(loader, mc) {
  if (loader === 'forge-optifine') loader = 'forge';
  if (loader === 'fabric') {
    const arr = await getJson(`${FABRIC_META}/versions/loader/${encodeURIComponent(mc)}`);
    return arr.map(x => ({ id: x.loader.version, stable: x.loader.stable }));
  }
  if (loader === 'quilt') {
    const arr = await getJson(`${QUILT_META}/versions/loader/${encodeURIComponent(mc)}`);
    return arr.map(x => ({ id: x.loader.version, stable: !/beta|pre/.test(x.loader.version) }));
  }
  if (loader === 'forge') {
    const [meta, promos] = await Promise.all([
      cached('forge-meta', async () => parseForgeMetadata(await getText(FORGE_META))).catch(() => []),
      getJson(FORGE_PROMOS).then((r) => r.promos).catch(() => ({})),
    ]);
    const rec = promos[`${mc}-recommended`], lat = promos[`${mc}-latest`];
    let ids = meta.filter((v) => v.startsWith(mc + '-')).map((v) => v.slice(mc.length + 1));
    if (!ids.length) ids = [...new Set([rec, lat].filter(Boolean))]; // maven недоступен: хотя бы рекомендованные
    return ids.reverse().map((id) => ({ id, stable: id === rec || id === lat }))
      .sort((a, b) => Number(b.stable) - Number(a.stable));
  }
  if (loader === 'neoforge') {
    // NeoForge: 1.21.4 -> 21.4.x ; 1.20.1 использует старую схему (forge-форк), поддерживаем 1.20.2+
    const m = /^1\.(\d+)(?:\.(\d+))?/.exec(mc);
    if (!m) return [];
    const prefix = `${m[1]}.${m[2] || 0}.`;
    const res = await getJson(NEO_META);
    const list = (res.versions || []).filter(v => v.startsWith(prefix));
    return list.reverse().map(v => ({ id: v, stable: !/beta|alpha/.test(v) }));
  }
  return [];
}

// ---------- Fabric / Quilt: готовый профиль JSON ----------
async function installMetaLoader(loader, mc, loaderVersion) {
  const base = loader === 'fabric' ? FABRIC_META : QUILT_META;
  const profile = await getJson(`${base}/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(loaderVersion)}/profile/json`);
  const id = profile.id;
  writeJson(path.join(P.versions(), id, `${id}.json`), profile);
  return id;
}

// ---------- Forge / NeoForge: запуск installer.jar --installClient ----------
function runInstaller(javaPath, installerJar, cwd, log) {
  return new Promise((resolve, reject) => {
    const p = spawn(javaPath, ['-jar', installerJar, '--installClient', P.root()], { cwd });
    p.stdout.on('data', d => log && log(String(d)));
    p.stderr.on('data', d => log && log(String(d)));
    p.on('error', reject);
    p.on('close', code => code === 0 ? resolve() : reject(new Error('Установщик завершился с кодом ' + code)));
  });
}

function findInstalledVersionId(prefixes) {
  try {
    for (const d of fs.readdirSync(P.versions())) {
      if (prefixes.some(p => d.toLowerCase().includes(p.toLowerCase()))) return d;
    }
  } catch (_) {}
  return null;
}

async function installForgeLike(loader, mc, loaderVersion, javaPath, log) {
  if (!javaPath) throw new Error('Для установки Forge/NeoForge нужна Java');
  await versions.installVersion(mc); // vanilla нужен до запуска installer
  // installer ищет launcher_profiles.json
  const lp = path.join(P.root(), 'launcher_profiles.json');
  if (!fs.existsSync(lp)) writeJson(lp, { profiles: {}, version: 3 });

  let url, name;
  if (loader === 'forge') {
    const full = `${mc}-${loaderVersion}`;
    url = `${FORGE_MAVEN}/${full}/forge-${full}-installer.jar`;
    name = `forge-${full}-installer.jar`;
  } else {
    url = `${NEO_MAVEN}/${loaderVersion}/neoforge-${loaderVersion}-installer.jar`;
    name = `neoforge-${loaderVersion}-installer.jar`;
  }
  const jar = path.join(ensureDir(P.cache()), name);
  await download(url, jar);
  const before = new Set(fs.existsSync(P.versions()) ? fs.readdirSync(P.versions()) : []);
  await runInstaller(javaPath, jar, P.cache(), log);
  const after = fs.readdirSync(P.versions()).filter(d => !before.has(d));
  const id = after.find(d => d.toLowerCase().includes(loader === 'forge' ? 'forge' : 'neoforge'))
    || findInstalledVersionId([loaderVersion]);
  if (!id) throw new Error('Не удалось определить установленную версию загрузчика');
  return id;
}

// Возвращает id версии, которую нужно запускать.
async function installLoader({ loader, mc, loaderVersion, javaPath, progress, log }) {
  if (loader === 'forge-optifine') loader = 'forge';
  if (loader === 'vanilla' || !loader) { await versions.installVersion(mc, progress); return mc; }
  let id;
  if (loader === 'fabric' || loader === 'quilt') {
    let lv = loaderVersion;
    if (!lv) { const l = await listLoaderVersions(loader, mc); lv = (l.find(x => x.stable) || l[0] || {}).id; }
    if (!lv) throw new Error(`${loader} не поддерживает Minecraft ${mc}`);
    await versions.installVersion(mc, progress);
    id = await installMetaLoader(loader, mc, lv);
  } else {
    let lv = loaderVersion;
    if (!lv) { const l = await listLoaderVersions(loader, mc); lv = (l.find(x => x.stable) || l[0] || {}).id; }
    if (!lv) throw new Error(`${loader} не поддерживает Minecraft ${mc}`);
    progress && progress({ stage: 'Установка ' + loader, done: 0, total: 1 });
    id = await installForgeLike(loader, mc, lv, javaPath, log);
  }
  await versions.installVersion(id, progress);
  return id;
}

module.exports = { LOADERS, listLoaderVersions, installLoader, supportedMc, parseForgeMetadata, neoMc };

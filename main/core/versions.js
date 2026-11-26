'use strict';
// Манифест версий Mojang, загрузка client.jar, библиотек, assets и natives.
const fs = require('fs');
const path = require('path');
const { P, getJson, download, ensureDir, pool, rulesAllow, mavenPath, readJson, writeJson, osName } = require('./util');

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

async function getManifest({ force = false } = {}) {
  const cache = path.join(P.cache(), 'version_manifest.json');
  try {
    if (!force && fs.existsSync(cache) && Date.now() - fs.statSync(cache).mtimeMs < 10 * 60 * 1000) return readJson(cache);
    const m = await getJson(MANIFEST_URL);
    writeJson(cache, m);
    return m;
  } catch (e) {
    const old = readJson(cache);
    if (old) return old;
    throw e;
  }
}

// type: release | snapshot | old_beta | old_alpha
async function listVersions() {
  const m = await getManifest();
  return { latest: m.latest, versions: m.versions.map(v => ({ id: v.id, type: v.type, releaseTime: v.releaseTime })) };
}

async function getVersionJson(id) {
  const file = path.join(P.versions(), id, `${id}.json`);
  if (fs.existsSync(file)) return readJson(file);
  const m = await getManifest();
  const entry = m.versions.find(v => v.id === id);
  if (!entry) throw new Error('Неизвестная версия Minecraft: ' + id);
  const json = await getJson(entry.url);
  writeJson(file, json);
  return json;
}

// Склейка inheritsFrom (Fabric/Forge-профили наследуют vanilla).
async function resolveVersion(id) {
  const json = await getVersionJson(id);
  if (!json.inheritsFrom) return json;
  const parent = await resolveVersion(json.inheritsFrom);
  const merged = { ...parent, ...json };
  merged.libraries = [...(json.libraries || []), ...(parent.libraries || [])];
  const pa = parent.arguments || {}, ja = json.arguments || {};
  if (parent.arguments || json.arguments) {
    merged.arguments = { game: [...(pa.game || []), ...(ja.game || [])], jvm: [...(pa.jvm || []), ...(ja.jvm || [])] };
  }
  if (!json.assetIndex) merged.assetIndex = parent.assetIndex;
  if (!json.downloads) merged.downloads = parent.downloads;
  merged.jar = json.jar || parent.jar || parent.id;
  return merged;
}

function libraryFiles(lib) {
  // -> [{ url, path, sha1, native? }]
  const out = [];
  if (lib.rules && !rulesAllow(lib.rules)) return out;
  const d = lib.downloads;
  if (d && d.artifact && d.artifact.path) {
    out.push({ url: d.artifact.url, path: d.artifact.path, sha1: d.artifact.sha1, size: d.artifact.size });
  } else if (!d) {
    // формат Fabric/Forge: только name + url (maven)
    const rel = mavenPath(lib.name);
    const base = (lib.url || 'https://libraries.minecraft.net/').replace(/\/?$/, '/');
    out.push({ url: base + rel, path: rel, sha1: lib.sha1 });
  }
  if (lib.natives && d && d.classifiers) {
    const key = lib.natives[osName()];
    const c = key && d.classifiers[key.replace('${arch}', process.arch === 'x64' ? '64' : '32')];
    if (c) out.push({ url: c.url, path: c.path, sha1: c.sha1, size: c.size, native: true, extract: lib.extract });
  }
  return out;
}

// Полная установка: client.jar, libraries, assets. progress({stage, done, total})
async function installVersion(id, progress = () => {}) {
  const json = await resolveVersion(id);
  const vanillaId = json.inheritsFrom || id;
  const jarId = json.jar || vanillaId;

  // client.jar
  const jarVersionJson = jarId === id ? json : await getVersionJson(jarId);
  const clientDl = (jarVersionJson.downloads || json.downloads || {}).client;
  if (clientDl) {
    const dest = path.join(P.versions(), jarId, `${jarId}.jar`);
    progress({ stage: 'Загрузка клиента', done: 0, total: 1 });
    await download(clientDl.url, dest, { sha1: clientDl.sha1, size: clientDl.size });
  }

  // libraries
  const files = json.libraries.flatMap(libraryFiles);
  let done = 0;
  progress({ stage: 'Библиотеки', done, total: files.length });
  await pool(files, 8, async (f) => {
    await download(f.url, path.join(P.libraries(), f.path), { sha1: f.sha1, size: f.size });
    progress({ stage: 'Библиотеки', done: ++done, total: files.length });
  });

  // assets
  if (json.assetIndex) {
    const idxFile = path.join(P.assets(), 'indexes', `${json.assetIndex.id}.json`);
    await download(json.assetIndex.url, idxFile, { sha1: json.assetIndex.sha1 });
    const index = readJson(idxFile);
    const objs = Object.entries(index.objects);
    let n = 0;
    progress({ stage: 'Ресурсы игры', done: 0, total: objs.length });
    await pool(objs, 24, async ([name, o]) => {
      const sub = o.hash.slice(0, 2);
      if (index.map_to_resources || index.virtual) {
        const dest = path.join(P.assets(), index.map_to_resources ? '../resources' : 'virtual/legacy', name);
        await download(`https://resources.download.minecraft.net/${sub}/${o.hash}`, dest, { sha1: o.hash, size: o.size });
      }
      await download(`https://resources.download.minecraft.net/${sub}/${o.hash}`, path.join(P.assets(), 'objects', sub, o.hash), { sha1: o.hash, size: o.size });
      if (++n % 50 === 0 || n === objs.length) progress({ stage: 'Ресурсы игры', done: n, total: objs.length });
    });
  }
  return json;
}

function isInstalled(id) {
  return fs.existsSync(path.join(P.versions(), id, `${id}.json`));
}

module.exports = { getManifest, listVersions, getVersionJson, resolveVersion, libraryFiles, installVersion, isInstalled };

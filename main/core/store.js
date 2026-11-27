'use strict';
// Хранилище: настройки, профили (создать/переименовать/копировать/удалить), статистика, скины.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { P, ensureDir, readJson, writeJson } = require('./util');

// Секреты (токен друзей) шифруются средствами ОС (Electron safeStorage); main.js подключает кодек. В тестах кодека нет, токен хранится как есть.
let codec = null;
const setSecretCodec = (c) => { codec = c; };
const PFX = 'enc:';
const seal = (v) => (codec && v && !String(v).startsWith(PFX) ? PFX + codec.encrypt(String(v)) : v);
const unseal = (v) => {
  if (!v || !String(v).startsWith(PFX)) return v;
  try { return codec ? codec.decrypt(String(v).slice(PFX.length)) : ''; } catch (_) { return ''; } // не расшифровать (другой компьютер/пользователь): просто войти заново
};

const DEFAULT_CONFIG = {
  nickname: 'Player',
  welcomed: false,
  langChosen: false,
  newsDismissedVersion: '',
  ram: 4096,
  threads: 0,
  javaPath: '',
  jvmArgs: '',
  optimized: true,
  selectedProfile: null,
  lang: 'ru',
  playtime: {},         // profileId -> секунды
  recent: [],           // [{profileId, at}]
  theme: {
    mode: 'dark', accent: '#7c5cff', opacity: 0.72, blur: 18,
    animations: 'smooth', layout: 'sidebar', background: '', radius: 16,
  },
  skin: { active: null, model: 'classic' },
  social: { url: '', token: '', username: '', pendingFriend: '', hostEnabled: false, hostLan: false, share: { enabled: false, host: '', port: 25565, name: '' } },
};

function getConfig() {
  const c = readJson(P.config(), {});
  if (c.social && c.social.token) c.social = { ...c.social, token: unseal(c.social.token) };
  return { ...DEFAULT_CONFIG, ...c, theme: { ...DEFAULT_CONFIG.theme, ...(c.theme || {}) }, skin: { ...DEFAULT_CONFIG.skin, ...(c.skin || {}) }, social: mergeSocial(DEFAULT_CONFIG.social, c.social) };
}
function mergeSocial(a, b) { return { ...a, ...(b || {}), share: { ...a.share, ...((b && b.share) || {}) } }; }
function setConfig(patch) {
  const cur = getConfig();
  const next = { ...cur, ...patch };
  if (patch.theme) next.theme = { ...cur.theme, ...patch.theme };
  if (patch.skin) next.skin = { ...cur.skin, ...patch.skin };
  if (patch.social) next.social = mergeSocial(cur.social, patch.social);
  writeJson(P.config(), next.social && next.social.token ? { ...next, social: { ...next.social, token: seal(next.social.token) } } : next);
  return next;
}

// ----- профили -----
function listProfiles() {
  const list = readJson(P.profilesFile(), null);
  if (list) return list;
  const first = [{ id: 'default', name: 'Основной', mc: '1.21.4', loader: 'fabric', loaderVersion: '', versionId: '', ram: 0, optimized: true, createdAt: Date.now() }];
  writeJson(P.profilesFile(), first);
  return first;
}
function saveProfiles(list) { writeJson(P.profilesFile(), list); return list; }

function newId() { return crypto.randomBytes(4).toString('hex'); }

function createProfile(data) {
  const list = listProfiles();
  const p = { id: newId(), name: data.name || 'Новая сборка', mc: data.mc, loader: data.loader || 'vanilla', loaderVersion: data.loaderVersion || '', versionId: '', ram: data.ram || 0, optimized: data.optimized !== false, optifineJar: data.optifineJar || '', createdAt: Date.now() };
  list.push(p);
  ensureDir(path.join(P.profiles(), p.id, 'mods'));
  saveProfiles(list);
  return p;
}
function updateProfile(id, patch) {
  const list = listProfiles();
  const i = list.findIndex(p => p.id === id);
  if (i < 0) throw new Error('Профиль не найден');
  // смена версии/лоадера сбрасывает установленный versionId
  if (['mc', 'loader', 'loaderVersion'].some(k => k in patch && patch[k] !== list[i][k])) patch.versionId = '';
  list[i] = { ...list[i], ...patch, id };
  saveProfiles(list);
  return list[i];
}
function copyProfile(id, withFiles = true) {
  const list = listProfiles();
  const src = list.find(p => p.id === id);
  if (!src) throw new Error('Профиль не найден');
  const copy = { ...src, id: newId(), name: src.name + ' (копия)', createdAt: Date.now() };
  list.push(copy);
  saveProfiles(list);
  const from = path.join(P.profiles(), id), to = path.join(P.profiles(), copy.id);
  if (withFiles && fs.existsSync(from)) fs.cpSync(from, to, { recursive: true });
  else ensureDir(path.join(to, 'mods'));
  return copy;
}
function deleteProfile(id, withFiles = true) {
  const list = listProfiles().filter(p => p.id !== id);
  if (!list.length) throw new Error('Нельзя удалить последний профиль');
  saveProfiles(list);
  if (withFiles) fs.rmSync(path.join(P.profiles(), id), { recursive: true, force: true });
  return list;
}

// Экспорт/импорт настроек сборки (без миров и файлов): файл .nexora-profile.json
const EXPORT_KEYS = ['name', 'mc', 'loader', 'loaderVersion', 'ram', 'optimized', 'jvmArgs', 'threads'];
function exportProfile(id) {
  const p = listProfiles().find((x) => x.id === id);
  if (!p) throw new Error('Профиль не найден');
  const out = { nexoraProfile: 1 };
  for (const k of EXPORT_KEYS) if (p[k] !== undefined) out[k] = p[k];
  return out;
}
function importProfile(data) {
  if (!data || data.nexoraProfile !== 1) throw new Error('Это не файл сборки NEXORA');
  if (typeof data.mc !== 'string' || !/^[\w.\-]{1,40}$/.test(data.mc)) throw new Error('В файле нет корректной версии Minecraft');
  const loader = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge', 'optifine', 'forge-optifine'].includes(data.loader) ? data.loader : 'vanilla';
  const ram = Math.min(32768, Math.max(0, Number(data.ram) || 0));
  const p = createProfile({ name: String(data.name || 'Импорт').slice(0, 60), mc: data.mc, loader, loaderVersion: String(data.loaderVersion || '').slice(0, 60), ram, optimized: data.optimized !== false });
  const extra = {};
  if (typeof data.jvmArgs === 'string') extra.jvmArgs = data.jvmArgs.slice(0, 500);
  if (Number(data.threads) > 0) extra.threads = Math.min(64, Number(data.threads));
  return Object.keys(extra).length ? updateProfile(p.id, extra) : p;
}

// ----- статистика -----
function addPlaytime(profileId, seconds) {
  const c = getConfig();
  const pt = { ...c.playtime, [profileId]: (c.playtime[profileId] || 0) + Math.round(seconds) };
  const recent = [{ profileId, at: Date.now() }, ...c.recent.filter(r => r.profileId !== profileId)].slice(0, 8);
  setConfig({ playtime: pt, recent });
}

// ----- скины (локальная галерея) -----
function listSkins() {
  ensureDir(P.skins());
  const meta = readJson(path.join(P.skins(), 'skins.json'), []);
  return meta.filter(s => fs.existsSync(path.join(P.skins(), s.file)));
}
function addSkin(srcPath, { name, model = 'classic' } = {}) {
  return addSkinBuffer(fs.readFileSync(srcPath), { name: name || path.basename(srcPath, '.png'), model });
}
function addSkinBuffer(buf, { name, model = 'classic' } = {}) {
  // PNG-сигнатура и размеры 64x64 / 64x32
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('Файл не является PNG');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  if (w !== 64 || (h !== 64 && h !== 32)) throw new Error(`Неверный размер скина ${w}x${h}: нужен 64x64 или 64x32`);
  const id = newId();
  const file = id + '.png';
  ensureDir(P.skins());
  fs.writeFileSync(path.join(P.skins(), file), buf);
  const meta = listSkins();
  const s = { id, file, name: name || 'Скин', model, addedAt: Date.now() };
  meta.push(s);
  writeJson(path.join(P.skins(), 'skins.json'), meta);
  return s;
}
function removeSkin(id) {
  const meta = listSkins();
  const s = meta.find(x => x.id === id);
  if (s) fs.rmSync(path.join(P.skins(), s.file), { force: true });
  writeJson(path.join(P.skins(), 'skins.json'), meta.filter(x => x.id !== id));
}
function setSkinModel(id, model) {
  const meta = listSkins().map(s => s.id === id ? { ...s, model } : s);
  writeJson(path.join(P.skins(), 'skins.json'), meta);
}
function skinDataUrl(id) {
  const s = listSkins().find(x => x.id === id);
  if (!s) return null;
  return 'data:image/png;base64,' + fs.readFileSync(path.join(P.skins(), s.file)).toString('base64');
}

module.exports = { exportProfile, importProfile, setSecretCodec, getConfig, setConfig, listProfiles, createProfile, updateProfile, copyProfile, deleteProfile, addPlaytime, listSkins, addSkin, addSkinBuffer, removeSkin, setSkinModel, skinDataUrl };

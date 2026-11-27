'use strict';
// Каталог Modrinth: моды, шейдеры, текстурпаки. Установка/обновление/удаление файлов в профиле.
// CurseForge пока не подключён: ему нужен личный API-ключ (см. README, «Что дальше»).
const fs = require('fs');
const path = require('path');
const { P, getJson, download, ensureDir, readJson, writeJson, sha1File, request } = require('./util');

const API = 'https://api.modrinth.com/v2';
// Типы сборок лаунчера -> загрузчик в терминах Modrinth (OptiFine отдельной версией не поддерживает моды)
const ML = (l) => (l === 'forge-optifine' ? 'forge' : l === 'optifine' ? 'vanilla' : l);

const KINDS = {
  mod: { project_type: 'mod', dir: 'mods', ext: ['.jar'] },
  shader: { project_type: 'shader', dir: 'shaderpacks', ext: ['.zip'] },
  resourcepack: { project_type: 'resourcepack', dir: 'resourcepacks', ext: ['.zip'] },
};

// id сборки приходит из интерфейса: пускаем только вид a1b2c3d4 или default (защита от ../)
const safeId = (id) => { if (!/^[a-f0-9]{8}$|^default$/.test(String(id))) throw new Error('Некорректный id сборки'); return id; };
function kindDir(profileId, kind) { safeId(profileId); if (!KINDS[kind]) throw new Error('Неизвестный тип контента'); return ensureDir(path.join(P.profiles(), profileId, KINDS[kind].dir)); }
function manifestFile(profileId) { safeId(profileId); return path.join(P.profiles(), profileId, 'nexora-installed.json'); }
function readManifest(profileId) { return readJson(manifestFile(profileId), {}); }
function writeManifest(profileId, m) { writeJson(manifestFile(profileId), m); }

// opts: { query, kind, mc, loader, category, resolution, offset, limit, sort }
async function search(opts) {
  opts = { ...opts, loader: ML(opts.loader) };
  if (opts.query && ADULT_RE.test(opts.query)) return { total: 0, hits: [] }; // такие запросы не выполняем
  const kind = KINDS[opts.kind || 'mod'];
  const facets = [[`project_type:${kind.project_type}`]];
  if (opts.mc) facets.push([`versions:${opts.mc}`]);
  if (opts.kind === 'mod' && opts.loader && opts.loader !== 'vanilla') facets.push([`categories:${opts.loader}`]);
  if (opts.category) facets.push([`categories:${opts.category}`]);
  if (opts.resolution) facets.push([`categories:${opts.resolution}`]);
  const qs = new URLSearchParams({
    query: opts.query || '', facets: JSON.stringify(facets),
    limit: String(opts.limit || 20), offset: String(opts.offset || 0), index: opts.sort || (opts.query ? 'relevance' : 'downloads'),
  });
  const r = await getJson(`${API}/search?${qs}`);
  return {
    total: r.total_hits,
    hits: r.hits.map(h => ({
      id: h.project_id, slug: h.slug, title: h.title, description: h.description, author: h.author,
      icon: h.icon_url, downloads: h.downloads, follows: h.follows, categories: h.display_categories || h.categories,
      versions: h.versions, gallery: h.gallery || [], updated: h.date_modified,
    })).filter((h) => !isAdult(h)),
  };
}

// Контент 18+ в каталоге лаунчера не показываем (в том числе моды вроде «Jenny») и не даём установить по id.
// Проверка по ключевым словам в названии, адресе (slug), описании и категориях: основа гарантией не является, но ловит и слитные названия (SexMod, LewdCraft).
const ADULT_RE = new RegExp([
  'jenny', 'nsfw', 'r-?18\\b', '18\\+', 'adults? only', 'hentai', 'ecchi', 'lewd', 'erotic', 'porn', 'futanari', 'fetish', 'bdsm', 'kinky', 'lingerie', 'milf', 'horny', 'orgasm', 'seduc', 'nipple', 'boob', 'sensual',
  '(?<![a-z])sex(?!t(?:ant|on|et|uple)|ton\\b)', '(?<![a-z])nud(?:e|ity)', '(?<![a-z])naked', '(?<![a-z])breasts?\\b', 'strip ?club', 'sexual',
].join('|'), 'i');
const isAdult = (h) => ADULT_RE.test(`${h.title || ''} ${h.slug || ''} ${h.description || ''} ${(h.categories || []).join(' ')}`);

// Тематические подборки: несколько поисковых запросов, результаты объединяются и сортируются по загрузкам.
const PRESETS = {
  horror: { title: 'Хоррор', queries: ['inside the system', 'horror', 'scary monsters', 'creepy', 'herobrine', 'backrooms', 'SCP', 'five nights at freddy', 'slender', 'cave dweller', 'paranormal'] },
  guns: { title: 'Оружие', queries: ['guns', 'firearms', 'modern weapons', 'tactical shooter', 'rifle pistol', 'timeless and classics guns', 'weapons pack', 'sniper'] },
  werewolf: { title: 'Оборотни', queries: ['werewolf', 'werewolves', 'lycanthropy', 'wolf transformation', 'shapeshifter'] },
  vampire: { title: 'Вампиры', queries: ['vampire', 'vampirism', 'dracula', 'blood magic', 'undead'] },
  monsters: { title: 'Монстры и боссы', queries: ['mobs monsters', 'boss fights', 'dragons', 'new mobs', 'creatures bosses', 'giant monsters', 'demons'] },
  zombie: { title: 'Зомби-апокалипсис', queries: ['zombie apocalypse', 'zombies', 'survival apocalypse', 'infection', 'post apocalyptic'] },
  dungeons: { title: 'Подземелья и RPG', queries: ['dungeons', 'rpg', 'loot', 'structures dungeons', 'quests', 'skills classes'] },
  companions: { title: 'Компаньоны', queries: ['companions', 'pets', 'friends npc', 'villager companions', 'followers'] },
  vehicles: { title: 'Транспорт', queries: ['vehicles', 'cars', 'planes', 'motorcycles', 'tanks'] },
  magic: { title: 'Магия', queries: ['magic', 'spells', 'wizard', 'witchcraft', 'sorcery'] },
  tech: { title: 'Техно', queries: ['technology', 'industrial', 'automation', 'machines', 'energy'] },
};

function mergeHits(lists, limit = 40) {
  const seen = new Map();
  for (const l of lists) for (const h of (l || [])) if (!isAdult(h) && !seen.has(h.id)) seen.set(h.id, h);
  return [...seen.values()].sort((a, b) => (b.downloads || 0) - (a.downloads || 0)).slice(0, limit);
}

// opts как у search(), плюс preset: ключ из PRESETS. Падение отдельных запросов не ломает подборку.
async function searchMany(opts) {
  const pr = PRESETS[opts.preset];
  if (!pr) throw new Error('Неизвестная подборка');
  const settled = await Promise.allSettled(pr.queries.map((q) => search({ ...opts, query: q, category: undefined, limit: 20, sort: 'relevance' })));
  const ok = settled.filter((r) => r.status === 'fulfilled').map((r) => r.value.hits);
  if (!ok.length) throw settled[0].reason;
  const hits = mergeHits(ok, opts.limit || 40);
  return { total: hits.length, hits };
}

async function project(id) {
  const p = await getJson(`${API}/project/${encodeURIComponent(id)}`);
  if (isAdult(p)) throw new Error('Контент 18+ недоступен в этом лаунчере');
  return {
    id: p.id, slug: p.slug, title: p.title, description: p.description, body: p.body, icon: p.icon_url,
    gallery: (p.gallery || []).map(g => ({ url: g.url, title: g.title })), downloads: p.downloads,
    categories: p.categories, versions: p.game_versions, loaders: p.loaders, source: p.source_url, wiki: p.wiki_url,
  };
}

// Подбор подходящей версии файла: проверка совместимости с MC и лоадером.
async function compatibleVersion(projectId, { kind, mc, loader }) {
  loader = ML(loader);
  const qs = new URLSearchParams();
  if (mc) qs.set('game_versions', JSON.stringify([mc]));
  if (kind === 'mod' && loader && loader !== 'vanilla') qs.set('loaders', JSON.stringify([loader]));
  const arr = await getJson(`${API}/project/${encodeURIComponent(projectId)}/version?${qs}`);
  if (!arr.length) return null;
  return arr.find(v => v.version_type === 'release') || arr[0];
}

async function install({ profileId, kind, projectId, mc, loader, title, withDeps = true }, onProgress) {
  loader = ML(loader);
  const done = new Set();
  const installed = [];
  const run = async (pid, isDep) => {
    if (done.has(pid)) return; done.add(pid);
    if (!isDep) await project(pid); // бросает ошибку для контента 18+
    const v = await compatibleVersion(pid, { kind, mc, loader });
    if (!v) { if (isDep) return; throw new Error(`Нет версии для Minecraft ${mc}${loader && kind === 'mod' ? ' / ' + loader : ''}`); }
    const f = v.files.find(x => x.primary) || v.files[0];
    const dest = path.join(kindDir(profileId, kind), f.filename);
    onProgress && onProgress({ stage: 'Загрузка ' + f.filename });
    await download(f.url, dest, { sha1: f.hashes && f.hashes.sha1 });
    const m = readManifest(profileId);
    m[f.filename] = { projectId: pid, versionId: v.id, version: v.version_number, kind, title: (isDep ? '' : title) || v.name, sha1: f.hashes && f.hashes.sha1, installedAt: Date.now() };
    writeManifest(profileId, m);
    installed.push(f.filename);
    if (withDeps && kind === 'mod') {
      for (const d of v.dependencies || []) if (d.dependency_type === 'required' && d.project_id) await run(d.project_id, true);
    }
  };
  await run(projectId, false);
  return installed;
}

// Список установленного (по файлам в папке + манифест).
function listInstalled(profileId, kind) {
  const dir = kindDir(profileId, kind);
  const m = readManifest(profileId);
  const exts = KINDS[kind].ext;
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    const disabled = name.endsWith('.disabled');
    const base = disabled ? name.slice(0, -9) : name;
    if (!exts.some(e => base.toLowerCase().endsWith(e)) && !(kind !== 'mod' && fs.statSync(path.join(dir, name)).isDirectory())) continue;
    const st = fs.statSync(path.join(dir, name));
    const meta = m[base] || {};
    out.push({ file: name, name: meta.title || base.replace(/\.(jar|zip)$/i, ''), enabled: !disabled, size: st.size, version: meta.version || '', projectId: meta.projectId || null, kind });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function remove(profileId, kind, file) {
  const dir = kindDir(profileId, kind);
  const target = path.join(dir, path.basename(file));
  fs.rmSync(target, { recursive: true, force: true });
  const m = readManifest(profileId);
  delete m[path.basename(file).replace(/\.disabled$/, '')];
  writeManifest(profileId, m);
}

// Включить/выключить: для модов и текстурпаков через суффикс .disabled
function toggle(profileId, kind, file) {
  const dir = kindDir(profileId, kind);
  const cur = path.join(dir, path.basename(file));
  const next = file.endsWith('.disabled') ? cur.slice(0, -9) : cur + '.disabled';
  fs.renameSync(cur, next);
  return path.basename(next);
}

function addLocal(profileId, kind, srcPath) {
  const ext = path.extname(srcPath).toLowerCase();
  if (!KINDS[kind].ext.includes(ext)) throw new Error(`Нужен файл ${KINDS[kind].ext.join('/')}`);
  const dest = path.join(kindDir(profileId, kind), path.basename(srcPath));
  fs.copyFileSync(srcPath, dest);
  return path.basename(dest);
}

// Проверка обновлений по sha1 файлов через Modrinth version_files/update.
async function checkUpdates(profileId, kind, { mc, loader }) {
  loader = ML(loader);
  const m = readManifest(profileId);
  const hashes = Object.values(m).filter(x => x.kind === kind && x.sha1).map(x => x.sha1);
  if (!hashes.length) return [];
  const body = { hashes, algorithm: 'sha1', loaders: kind === 'mod' && loader !== 'vanilla' ? [loader] : undefined, game_versions: mc ? [mc] : undefined };
  const res = await postJson(`${API}/version_files/update`, body);
  const out = [];
  for (const [file, meta] of Object.entries(m)) {
    if (meta.kind !== kind || !meta.sha1) continue;
    const nv = res[meta.sha1];
    if (nv && nv.id !== meta.versionId) out.push({ file, projectId: meta.projectId, current: meta.version, latest: nv.version_number });
  }
  return out;
}

function postJson(url, body) {
  return new Promise((resolve, reject) => {
    const https = require('https');
    const u = new URL(url);
    const data = JSON.stringify(body);
    const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), 'User-Agent': 'NEXORA-Launcher/1.1' } }, (res) => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => { try { if (res.statusCode >= 400) throw new Error('HTTP ' + res.statusCode); resolve(JSON.parse(Buffer.concat(chunks).toString())); } catch (e) { reject(e); } });
    });
    req.on('error', reject); req.write(data); req.end();
  });
}

async function update({ profileId, kind, file, mc, loader }) {
  const m = readManifest(profileId);
  const meta = m[file];
  if (!meta) throw new Error('Файл установлен не через лаунчер');
  await install({ profileId, kind, projectId: meta.projectId, mc, loader, title: meta.title, withDeps: false });
  const after = readManifest(profileId);
  if (after[file] && after[file].versionId === meta.versionId) return false;
  // новая версия лежит под другим именем — удаляем старую
  const names = Object.keys(after).filter(k => after[k].projectId === meta.projectId && k !== file);
  if (names.length) remove(profileId, kind, file);
  return true;
}

// Рекомендованные оптимизационные моды (slug Modrinth).
const OPTIMIZATION_MODS = [
  { slug: 'sodium', title: 'Sodium', desc: 'Современный рендер: многократный прирост FPS', loaders: ['fabric', 'quilt', 'neoforge'] },
  { slug: 'lithium', title: 'Lithium', desc: 'Оптимизация игровой логики и серверной части', loaders: ['fabric', 'quilt', 'neoforge'] },
  { slug: 'ferrite-core', title: 'FerriteCore', desc: 'Снижает потребление оперативной памяти', loaders: ['fabric', 'quilt', 'forge', 'neoforge'] },
  { slug: 'immediatelyfast', title: 'ImmediatelyFast', desc: 'Ускоряет отрисовку интерфейса и текста', loaders: ['fabric', 'quilt', 'forge', 'neoforge'] },
  { slug: 'entityculling', title: 'Entity Culling', desc: 'Не рисует невидимые сущности', loaders: ['fabric', 'quilt', 'forge', 'neoforge'] },
  { slug: 'modernfix', title: 'ModernFix', desc: 'Быстрая загрузка и меньше памяти', loaders: ['fabric', 'quilt', 'forge', 'neoforge'] },
  { slug: 'iris', title: 'Iris Shaders', desc: 'Поддержка шейдеров (нужен для вкладки «Шейдеры»)', loaders: ['fabric', 'quilt', 'neoforge'] },
];

module.exports = { PRESETS, mergeHits, searchMany, isAdult, KINDS, search, project, compatibleVersion, install, listInstalled, remove, toggle, addLocal, checkUpdates, update, OPTIMIZATION_MODS };

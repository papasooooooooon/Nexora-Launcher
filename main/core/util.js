'use strict';
// Общие утилиты ядра: пути, HTTP, загрузка файлов с проверкой SHA1, ОС-правила.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const https = require('https');
const http = require('http');

function dataDir() {
  if (process.env.NEXORA_HOME) return process.env.NEXORA_HOME;
  const home = os.homedir();
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), '.nexora');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'nexora');
  return path.join(home, '.nexora');
}

const P = {
  root: () => dataDir(),
  versions: () => path.join(dataDir(), 'versions'),
  libraries: () => path.join(dataDir(), 'libraries'),
  assets: () => path.join(dataDir(), 'assets'),
  runtimes: () => path.join(dataDir(), 'runtimes'),
  profiles: () => path.join(dataDir(), 'profiles'),
  skins: () => path.join(dataDir(), 'skins'),
  cache: () => path.join(dataDir(), 'cache'),
  config: () => path.join(dataDir(), 'config.json'),
  profilesFile: () => path.join(dataDir(), 'profiles.json'),
};

function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); return d; }

function osName() {
  return process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
}
function osArch() {
  return process.arch === 'x64' ? 'x86_64' : process.arch;
}

function request(url, opts = {}, redirects = 5) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, {
      headers: { 'User-Agent': 'NEXORA-Launcher/1.9.9', ...(opts.headers || {}) },
      timeout: opts.timeout || 20000,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(request(new URL(res.headers.location, url).toString(), opts, redirects - 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode} для ${url}`)); }
      resolve(res);
    });
    req.on('timeout', () => req.destroy(new Error('Таймаут запроса: ' + url)));
    req.on('error', reject);
  });
}

async function getJson(url, opts) {
  const res = await request(url, opts);
  const chunks = [];
  for await (const c of res) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Скачать небольшой файл в память с ограничением размера.
async function getBuffer(url, maxBytes = 5e6, opts) {
  const res = await request(url, opts);
  const chunks = [];
  let n = 0;
  for await (const c of res) {
    n += c.length;
    if (n > maxBytes) { res.destroy(); throw new Error('Файл слишком большой'); }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

// Отмена установки: кнопка «Отмена» в интерфейсе.
const cancel = {
  requested: false,
  request() { this.requested = true; },
  reset() { this.requested = false; },
  check() { if (this.requested) { const e = new Error('Установка отменена'); e.cancelled = true; throw e; } },
};

// Скачать файл (атомарно через .part), проверить sha1 при наличии.
// Если файл уже есть и его размер совпал с ожидаемым, повторно не хэшируем: запуск игры становится быстрым и работает без сети.
async function download(url, dest, { sha1, size, onBytes } = {}) {
  cancel.check();
  if (fs.existsSync(dest)) {
    try {
      if (size && fs.statSync(dest).size === size) return false;
      if (!sha1) return false;
      if ((await sha1File(dest)) === sha1) return false;
    } catch (_) { /* перекачаем */ }
  }
  ensureDir(path.dirname(dest));
  const tmp = dest + '.part';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      cancel.check();
      const res = await request(url);
      await new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(tmp);
        res.on('data', (c) => { if (cancel.requested) { res.destroy(Object.assign(new Error('Установка отменена'), { cancelled: true })); return; } if (onBytes) onBytes(c.length); });
        res.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
        res.on('error', reject);
        res.on('close', () => { if (!res.complete) reject(res.errored || new Error('Соединение оборвано')); });
      });
      if (sha1 && (await sha1File(tmp)) !== sha1) throw new Error('SHA1 не совпал: ' + url);
      fs.renameSync(tmp, dest);
      return true;
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch (_) {}
      if (e.cancelled || attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
}

// Параллельный пул задач; при отмене или первой ошибке остальные не стартуют.
async function pool(items, limit, worker) {
  let i = 0, failed = null;
  const run = async () => {
    while (i < items.length && !failed) {
      cancel.check();
      const idx = i++;
      try { await worker(items[idx], idx); } catch (e) { failed = failed || e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  if (failed) throw failed;
}

// Правила библиотек Mojang (rules: allow/disallow по os/features).
function rulesAllow(rules, features = {}) {
  if (!rules || !rules.length) return true;
  let allowed = false;
  for (const r of rules) {
    let match = true;
    if (r.os) {
      if (r.os.name && r.os.name !== osName()) match = false;
      if (r.os.arch && r.os.arch !== (process.arch === 'x64' ? 'x86_64' : process.arch) && r.os.arch !== process.arch) match = false;
    }
    if (r.features) {
      for (const [k, v] of Object.entries(r.features)) if (!!features[k] !== v) match = false;
    }
    if (match) allowed = r.action === 'allow';
  }
  return allowed;
}

// Maven-координаты -> относительный путь
function mavenPath(name) {
  let [group, artifact, version, classifier] = name.split(':');
  let ext = 'jar';
  if (version && version.includes('@')) [version, ext] = version.split('@');
  if (classifier && classifier.includes('@')) [classifier, ext] = classifier.split('@');
  const file = `${artifact}-${version}${classifier ? '-' + classifier : ''}.${ext}`;
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}
// Атомарная запись: сначала во временный файл, потом переименование. Обрыв (выключили ПК, закрыли лаунчер) не портит config/profiles.
function writeJson(file, data) {
  ensureDir(path.dirname(file));
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

module.exports = { cancel, P, dataDir, ensureDir, osName, osArch, request, getJson, getBuffer, download, sha1File, pool, rulesAllow, mavenPath, readJson, writeJson };

'use strict';
// OptiFine: импорт официального установщика (его нельзя скачать автоматически: сайт OptiFine отдаёт файл через страницу с рекламой),
// проверка файла, поиск уже установленной версии и подкладывание JAR в mods для Forge + OptiFine.
const fs = require('fs');
const path = require('path');
const { P, ensureDir } = require('./util');
const { listEntries } = require('./zip');

// OptiFine_1.20.1_HD_U_I6.jar -> { mc: '1.20.1', edition: 'HD_U_I6' }
function parseName(file) {
  const m = /^OptiFine_(\d+\.\d+(?:\.\d+)?)_(.+?)(?:\.jar)?$/i.exec(path.basename(file));
  return m ? { mc: m[1], edition: m[2] } : null;
}

const dir = () => path.join(P.root(), 'optifine');

// Проверка: это действительно установщик OptiFine (внутри optifine/Installer.class), а не случайный JAR.
function validate(jar) {
  if (path.extname(jar).toLowerCase() !== '.jar') throw new Error('Нужен файл .jar (установщик OptiFine)');
  if (fs.statSync(jar).size < 100000) throw new Error('Файл слишком маленький для установщика OptiFine');
  let names;
  try { names = listEntries(jar); } catch (e) { throw new Error('Файл повреждён или не является JAR: ' + e.message); }
  if (!names.some((n) => /^optifine\/Installer\.class$/i.test(n))) throw new Error('Это не установщик OptiFine (внутри нет optifine/Installer.class). Скачайте файл с optifine.net/downloads.');
  const info = parseName(jar);
  if (!info) throw new Error('Не удалось определить версию по имени файла. Оставьте исходное имя вида OptiFine_1.20.1_HD_U_I6.jar');
  return info;
}

// Копирует установщик в папку лаунчера; возвращает { file, path, mc, edition }
function importInstaller(jar) {
  const info = validate(jar);
  ensureDir(dir());
  const dest = path.join(dir(), path.basename(jar));
  if (path.resolve(jar) !== path.resolve(dest)) fs.copyFileSync(jar, dest);
  return { file: path.basename(dest), path: dest, ...info };
}

// После работы установщика в versions появляется папка вида 1.20.1-OptiFine_HD_U_I6
function installedVersionId(mc) {
  try {
    const found = fs.readdirSync(P.versions()).filter((d) => d.startsWith(mc + '-OptiFine'))
      .filter((d) => fs.existsSync(path.join(P.versions(), d, d + '.json')));
    return found.sort().pop() || null;
  } catch (_) { return null; }
}

// Forge + OptiFine: JAR должен лежать в mods. Старые копии OptiFine убираем, чтобы не было двух одновременно.
function ensureInMods(profile) {
  const jar = profile.optifineJar;
  if (!jar || !fs.existsSync(jar)) throw new Error('Для «Forge + OptiFine» выберите установщик OptiFine в настройках сборки (Версии → ⚙)');
  const info = parseName(jar);
  if (info && info.mc !== profile.mc) throw new Error(`OptiFine ${info.mc} не подходит к Minecraft ${profile.mc}. Выберите другой файл в настройках сборки.`);
  const mods = ensureDir(path.join(P.profiles(), profile.id, 'mods'));
  for (const f of fs.readdirSync(mods)) if (/^OptiFine_/i.test(f) && f !== path.basename(jar)) fs.rmSync(path.join(mods, f), { force: true });
  const target = path.join(mods, path.basename(jar));
  if (!fs.existsSync(target) || fs.statSync(target).size !== fs.statSync(jar).size) fs.copyFileSync(jar, target);
  return target;
}

module.exports = { parseName, validate, importInstaller, installedVersionId, ensureInMods };

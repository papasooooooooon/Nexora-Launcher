'use strict';
// Каталог скинов: публичные скины игроков берутся напрямую у Mojang (api.mojang.com / sessionserver).
const { getJson, getBuffer, pool } = require('./util');

// Популярные ники для витрины. Если ника нет, он тихо пропускается.
const FEATURED = [
  'Notch', 'jeb_', 'Dinnerbone', 'Grumm', 'Dream', 'Sapnap', 'GeorgeNotFound', 'TommyInnit',
  'Skeppy', 'BadBoyHalo', 'Ranboo', 'Quackity', 'Technoblade', 'Philza', 'WilburSoot', 'Tubbo',
  'Fundy', 'Punz', 'Antfrost', 'Foolish', 'Purpled', 'TapL', 'Preston', 'PopularMMOs',
  'CaptainSparklez', 'DanTDM', 'Stampylonghead', 'MumboJumbo', 'Grian', 'GoodTimesWithScar',
  'SmallishBeans', 'LDShadowLady', 'FalseSymmetry', 'GeminiTay', 'PearlescentMoon', 'Iskall85',
  'Xisumavoid', 'Etho', 'BdoubleO100', 'Keralis', 'Welsknight', 'ImpulseSV', 'ZombieCleo',
  'TangoTek', 'Rendog', 'iJevin', 'Hypnotizd', 'Cubfan135', 'VintageBeef', 'Docm77',
  'Aphmau', 'ItsFunneh', 'Krew', 'GamingWithJen', 'Unspeakable', 'MooseCraft', 'BajanCanadian',
  'JeromeASF', 'Vikkstar123', 'Lachlan', 'PrestonPlayz', 'Logdotzip', 'TheAtlanticCraft',
  'TheOrionSound', 'Shubble', 'Seapeekay', 'HBomb94', 'Eret', 'Badlinu', 'Aimsey', 'JackManifoldTV',
  'Nihachu', 'Michaelmcchill', 'ConnorEatsPants', 'Hannahxxrose', 'Wallibear', 'ClownPierce',
  'Parrot', 'Wemmbu', 'MinuteTech', 'P0LAND', 'Mogswamp', 'rekrap2', 'Wifies', 'SkipTheTutorial',
  'Pixlriffs', 'fWhip', 'MythicalSausage', 'KatherineElizabeth', 'JoeyGraceffa', 'Yammy', 'TheDiamondMinecart',
  'iBallisticSquid', 'SolidarityGaming', 'InTheLittleWood', 'Smajor1995', 'AntVenom', 'A6d',
  'ItsJerryAndHarry', 'ExplodingTNT', 'CavemanFilms', 'TheCampingRusher', 'Eystreem', 'Wattles', 'SystemZee', 'SB737', 'ParrotX2'
];

const cache = new Map(); // ник (нижний регистр) -> { name, model, buffer }
let featuredCache = null;

function checkName(name) {
  const n = String(name || '').trim();
  if (!/^\w{3,16}$/.test(n)) throw new Error('Ник: 3–16 символов, латиница, цифры и _');
  return n;
}

// Достаёт ссылку на скин из ответа sessionserver. Принимает только textures.minecraft.net.
function parseTextures(profile) {
  const prop = (profile.properties || []).find((p) => p.name === 'textures');
  if (!prop) throw new Error('У игрока нет данных о скине');
  let data;
  try { data = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8')); } catch (_) { throw new Error('Ответ Mojang не разобрать'); }
  const skin = data.textures && data.textures.SKIN;
  if (!skin || !skin.url) throw new Error('У игрока стандартный скин (своего нет)');
  let host;
  try { host = new URL(skin.url).hostname; } catch (_) { host = ''; }
  if (host !== 'textures.minecraft.net') throw new Error('Недопустимый адрес скина');
  return { url: skin.url, model: skin.metadata && skin.metadata.model === 'slim' ? 'slim' : 'classic' };
}

async function fetchSkin(rawName) {
  const name = checkName(rawName);
  const key = name.toLowerCase();
  if (cache.has(key)) return cache.get(key);
  let prof;
  try {
    prof = await getJson(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`);
  } catch (e) {
    if (/HTTP (404|204)/.test(e.message)) throw new Error(`Игрок «${name}» не найден`);
    if (/HTTP 429/.test(e.message)) throw new Error('Слишком много запросов к Mojang, подождите минуту');
    throw new Error('Не удалось связаться с Mojang: ' + e.message);
  }
  if (!prof || !/^[0-9a-f]{32}$/i.test(prof.id || '')) throw new Error(`Игрок «${name}» не найден`);
  const session = await getJson(`https://sessionserver.mojang.com/session/minecraft/profile/${prof.id}`);
  const { url, model } = parseTextures(session);
  const buffer = await getBuffer(url, 262144);
  const out = { name: prof.name, model, buffer };
  cache.set(key, out);
  return out;
}

const toView = (s) => ({ name: s.name, model: s.model, dataUrl: 'data:image/png;base64,' + s.buffer.toString('base64') });

async function lookup(name) { return toView(await fetchSkin(name)); }

async function featured() {
  if (featuredCache) return featuredCache;
  const out = new Array(FEATURED.length).fill(null);
  await pool(FEATURED, 3, async (n, i) => { try { out[i] = toView(await fetchSkin(n)); } catch (_) { /* пропускаем */ } });
  const list = out.filter(Boolean);
  if (list.length) featuredCache = list;
  return list;
}

module.exports = { fetchSkin, lookup, featured, parseTextures, FEATURED };

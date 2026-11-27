// Демо-реализация API для предпросмотра интерфейса вне Electron.
let cfg = { lang: 'ru', nickname: 'Steve', ram: 4096, threads: 0, javaPath: '', jvmArgs: '', optimized: true, selectedProfile: 'default',
  playtime: { default: 15420, b: 4300 }, recent: [{ profileId: 'default', at: Date.now() - 3600e3 }, { profileId: 'b', at: Date.now() - 86400e3 }],
  theme: { mode: 'dark', accent: '#7c5cff', opacity: 0.72, blur: 18, animations: 'smooth', layout: 'sidebar', background: '', radius: 16 }, skin: { active: null, model: 'classic' }, welcomed: true,
  social: { url: 'https://nexora.demo', loggedIn: !/welcome/.test(location.search), username: 'Steve', share: { enabled: true, host: 'play.example.com', port: 25565, name: 'Наш мир' } } };
let profiles = [
  { id: 'default', name: 'Основной', mc: '1.21.4', loader: 'fabric', loaderVersion: '', versionId: '', ram: 0, optimized: true },
  { id: 'b', name: 'Выживание с модами', mc: '1.20.1', loader: 'forge', loaderVersion: '', versionId: '', ram: 6144, optimized: true },
  { id: 'c', name: 'PvP 1.8', mc: '1.8.9', loader: 'vanilla', loaderVersion: '', versionId: '', ram: 2048, optimized: true },
];
// Простые демо-скины для предпросмотра каталога вне Electron
function demoSkin(i) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
  const hue = (i * 47) % 360; const col = (h, l) => `hsl(${h} 55% ${l}%)`;
  g.fillStyle = col(30, 62); g.fillRect(8, 8, 8, 8); g.fillRect(0, 0, 32, 16); g.fillStyle = col(hue, 25); g.fillRect(8, 0, 8, 2); g.fillRect(8, 8, 8, 3); g.fillRect(0, 8, 32, 2);
  g.fillStyle = '#fff'; g.fillRect(9, 12, 2, 1); g.fillRect(13, 12, 2, 1);
  g.fillStyle = col(hue, 48); g.fillRect(16, 16, 24, 16); g.fillRect(40, 16, 16, 16); g.fillRect(32, 48, 16, 16);
  g.fillStyle = col((hue + 120) % 360, 35); g.fillRect(0, 16, 16, 16); g.fillRect(16, 48, 16, 16);
  return c.toDataURL('image/png');
}
const gate = /welcome/.test(location.search); let hasUrl = false; let authed = false; // ?welcome — показать экран первого входа
const delay = (v, ms = 250) => new Promise(r => setTimeout(() => r(v), ms));
const ids = ['1.21.4', '1.21.3', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5', '1.12.2', '1.8.9', '1.7.10'];
const hits = ['Sodium', 'Lithium', 'FerriteCore', 'Iris Shaders', 'Xaero\'s Minimap', 'JourneyMap', 'Mod Menu', 'Fabric API', 'Create', 'Just Enough Items'].map((t, i) => ({
  id: 'p' + i, slug: t.toLowerCase(), title: t, description: 'Описание проекта ' + t + ': быстрый, стабильный и популярный.', author: 'Автор' + i,
  icon: null, downloads: 12_000_000 - i * 900_000, follows: 3000, categories: ['optimization', 'utility'], versions: ['1.21.4', '1.20.1', '1.20.4'], gallery: [],
}));
export const mock = {
  win: { minimize() {}, maximize() {}, close() {} }, openExternal() {}, openFolder() {},
  config: { get: () => delay(cfg, 50), set: (p) => { cfg = { ...cfg, ...p, theme: { ...cfg.theme, ...(p.theme || {}) }, skin: { ...cfg.skin, ...(p.skin || {}) }, social: { ...cfg.social, ...(p.social || {}) } }; return delay(cfg, 20); } },
  profiles: {
    export: () => delay({ path: 'C:/demo.nexora-profile.json' }), import: () => delay({ canceled: true }),
    list: () => delay(profiles, 50),
    create: (d) => { const p = { id: Math.random().toString(16).slice(2, 8), versionId: '', ram: 0, optimized: true, loaderVersion: '', ...d }; profiles = [...profiles, p]; return delay(p); },
    update: (id, patch) => { profiles = profiles.map(p => p.id === id ? { ...p, ...patch } : p); return delay(profiles.find(p => p.id === id)); },
    copy: (id) => { const s = profiles.find(p => p.id === id); const c = { ...s, id: Math.random().toString(16).slice(2, 8), name: s.name + ' (копия)' }; profiles = [...profiles, c]; return delay(c); },
    delete: (id) => { profiles = profiles.filter(p => p.id !== id); return delay(profiles); },
  },
  optifine: { install: async () => ({ mode: 'demo' }), import: async () => ({ file: 'OptiFine_1.21.4_HD_U_J1.jar', path: 'C:/OptiFine_1.21.4_HD_U_J1.jar', mc: '1.21.4', edition: 'HD_U_J1' }) },
  versions: {
    list: () => delay({ latest: { release: '1.21.4', snapshot: '25w02a' }, versions: [{ id: '25w02a', type: 'snapshot' }, ...ids.map(id => ({ id, type: 'release' })), { id: 'b1.7.3', type: 'old_beta' }, { id: 'a1.2.6', type: 'old_alpha' }] }),
    supportedMc: (l) => delay(l === 'forge' || l === 'forge-optifine' ? ['1.21.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5', '1.12.2', '1.8.9', '1.7.10'] : null),
    loaderVersions: (l) => delay(l === 'vanilla' ? [] : [{ id: '0.16.9', stable: true }, { id: '0.16.8', stable: true }]),
  },
  java: { find: () => delay([{ path: '/usr/lib/jvm/java-21/bin/java', version: '21.0.4', major: 21 }, { path: '/usr/lib/jvm/java-17/bin/java', version: '17.0.12', major: 17 }, { path: '/usr/lib/jvm/java-8/bin/java', version: '1.8.0_422', major: 8 }]) },
  system: {
    ram: () => delay({ totalMb: 16384, recommendedMb: 6144, maxMb: 15360 }),
    snapshot: () => delay({ cpu: 20 + Math.round(Math.random() * 30), ramUsedMb: 7000 + Math.round(Math.random() * 800), ramTotalMb: 16384, temp: 52 + Math.round(Math.random() * 8), cores: 12, gameRssMb: null }, 20),
  },
  game: { status: () => delay({ running: false }, 10), play: () => delay({}, 600), stop: () => delay(null), cancel: () => delay(null), onProgress: () => () => {}, onLog: () => () => {}, onStarted: () => () => {}, onExit: () => () => {} },
  content: {
    search: (o) => delay({ total: 4821, hits: hits.filter(h => !o.query || h.title.toLowerCase().includes(o.query.toLowerCase())) }),
    searchMany: () => delay({ total: hits.length, hits }),
    presets: () => delay([]),
    project: (id) => delay({ ...hits[0], body: 'Подробное описание.\n\nФункции:\n• Быстрый рендер\n• Совместимость с последними версиями', gallery: [], loaders: ['fabric', 'quilt'], versions: ['1.21.4'] }),
    install: () => delay(['file.jar'], 900), installed: () => delay([{ file: 'sodium-0.6.jar', name: 'Sodium', enabled: true, size: 1400000, version: '0.6.0', projectId: 'p0' }, { file: 'lithium-0.14.jar', name: 'Lithium', enabled: false, size: 700000, version: '0.14.2', projectId: 'p1' }]),
    remove: () => delay(null), toggle: () => delay(null), updates: () => delay([{ file: 'sodium-0.6.jar', current: '0.6.0', latest: '0.6.1' }]), update: () => delay(true),
    optimizationMods: () => delay([{ slug: 'sodium', title: 'Sodium', desc: 'Современный рендер: многократный прирост FPS', loaders: ['fabric', 'quilt', 'neoforge'] }, { slug: 'lithium', title: 'Lithium', desc: 'Оптимизация игровой логики', loaders: ['fabric', 'quilt', 'neoforge'] }, { slug: 'ferrite-core', title: 'FerriteCore', desc: 'Снижает потребление RAM', loaders: ['fabric', 'quilt', 'forge', 'neoforge'] }]),
    addLocal: () => delay([]),
  },
  skins: { list: () => delay([]), add: () => delay(null), remove: () => delay(null), model: () => delay(null), activate: () => delay(null),
    featured: () => delay(['Notch', 'jeb_', 'Dinnerbone', 'Grumm', 'Dream', 'Sapnap', 'Ranboo', 'Quackity'].map((n, i) => ({ name: n, model: i % 3 === 2 ? 'slim' : 'classic', dataUrl: demoSkin(i) })), 400),
    lookup: (n) => delay({ name: n, model: 'classic', dataUrl: demoSkin(n.length) }), saveFromCatalog: (n) => delay({ id: 'x', name: n }) },
  social: {
    status: () => delay(gate ? { url: hasUrl ? 'http://127.0.0.1:8787' : '', secure: true, loggedIn: authed, username: 'Steve', defaultUrl: '' } : { url: 'https://nexora.demo', secure: true, loggedIn: true, username: 'Steve' }, 30),
    ensureLocal: () => { hasUrl = true; return delay({}, 500); },
    setUrl: () => { hasUrl = true; return delay({ url: 'https://nexora.demo', secure: true, loggedIn: false }); }, register: (u) => { if (!/^[A-Za-z0-9_]{3,16}$/.test(u)) return Promise.reject(new Error('Ник: 3–16 символов, латиница, цифры и _')); authed = true; return delay({}); }, login: () => { authed = true; return delay({}); }, logout: () => delay({}),
    friends: () => delay({ friends: [{ username: 'Alex_PvP', online: true, playing: { server: { host: 'play.example.com', port: 25565, name: 'Наш мир' }, mc: '1.21.4', loader: 'fabric' } }, { username: 'CreeperKing', online: true, playing: null }, { username: 'Herobrine', online: false, playing: null }], incoming: ['NewGuy'], outgoing: ['Zed'] }, 60),
    action: () => delay({ friends: [], incoming: [], outgoing: [] }), setLan: () => delay({ running: true, port: 8787, addresses: [], tunnel: { state: 'off', url: '', error: '' } }), hostStatus: () => delay({ running: true, port: 8787, addresses: ['http://192.168.1.20:8787'], tunnel: { state: 'off', url: '', error: '' } }), invite: () => delay({ code: 'NX1-eyJ1IjoiaHR0cHM6Ly9kZW1vLnRyeWNsb3VkZmxhcmUuY29tIiwibiI6IlN0ZXZlIn0', viaInternet: true }), acceptInvite: () => delay({ added: false, pending: true, friend: 'Alex', status: { loggedIn: false } }), openInternet: () => delay({ running: true, port: 8787, addresses: [], tunnel: { state: 'on', url: 'https://demo-nexora.trycloudflare.com', error: '' } }, 900), closeInternet: () => delay({ running: true, port: 8787, addresses: [], tunnel: { state: 'off', url: '', error: '' } }), hostStart: () => delay({ running: true, port: 8787, addresses: ['http://192.168.1.20:8787'] }), hostStop: () => delay({ running: false, port: 8787, addresses: [] }),
  },
  background: { pick: () => delay(null) },
  news: { get: () => delay([{ title: 'Minecraft: Java Edition 1.21.4', version: '1.21.4', type: 'release', date: '2024-12-03', image: null, shortText: 'Pale Garden, creaking и многое другое.' }, { title: 'Snapshot 25w02a', version: '25w02a', type: 'snapshot', date: '2025-01-08', image: null, shortText: 'Новые изменения в экспериментальной сборке.' }]) },
};

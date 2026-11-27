'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');

const store = require('./core/store');
const versions = require('./core/versions');
const loaders = require('./core/loaders');
const launcher = require('./core/launch');
const javaMod = require('./core/java');
const modrinth = require('./core/modrinth');
const optifine = require('./core/optifine');
const crash = require('./core/crash');
const skinCatalog = require('./core/skincatalog');
const social = require('./core/social');
const hostServer = require('./core/hostserver');
const system = require('./system');
const os = require('os');
const { P, ensureDir, cancel } = require('./core/util');

let win;
let game = null; // { child, profileId, startedAt }

function createWindow() {
  ensureDir(P.root());
  win = new BrowserWindow({
    width: 1180, height: 760, minWidth: 900, minHeight: 600,
    frame: false, backgroundColor: '#0b0b12', show: false, icon: path.join(__dirname, '..', 'build', 'icon.png'),
    titleBarStyle: process.platform === 'darwin' ? 'hidden' : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}

const send = (ch, payload) => { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); };
const wrap = (fn) => async (_e, ...a) => {
  try { return { ok: true, data: await fn(...a) }; } catch (e) { return { ok: false, error: e.message || String(e) }; }
};
const handle = (name, fn) => ipcMain.handle(name, wrap(fn));

// ---- окно ----
ipcMain.on('win:minimize', () => win && win.minimize());
ipcMain.on('win:maximize', () => win && (win.isMaximized() ? win.unmaximize() : win.maximize()));
ipcMain.on('win:close', () => win && win.close());
ipcMain.on('shell:open', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
ipcMain.on('shell:openFolder', (_e, profileId) => {
  const dir = profileId ? path.join(P.profiles(), String(profileId).replace(/[^\w-]/g, '')) : P.root();
  ensureDir(dir); shell.openPath(dir);
});

// ---- конфиг / профили ----
// Токен входа в NEXORA в интерфейс не отдаём.
const publicConfig = (c) => ({ ...c, social: { ...c.social, token: undefined, loggedIn: !!c.social.token } });
handle('config:get', () => publicConfig(store.getConfig()));
handle('config:set', (patch) => {
  patch = { ...patch };
  if (patch.social) patch.social = { share: patch.social.share }; // из интерфейса меняется только «мой сервер для друзей»
  if ('welcomed' in patch || 'nickname' in patch) { /* ник при входе в NEXORA задаёт аккаунт */ }
  if ('nickname' in patch && store.getConfig().social.token) delete patch.nickname;
  return publicConfig(store.setConfig(patch));
});
handle('profiles:list', () => store.listProfiles());
handle('profiles:create', (d) => store.createProfile(d));
handle('profiles:update', (id, patch) => store.updateProfile(id, patch));
handle('profiles:copy', (id) => store.copyProfile(id));
handle('profiles:export', async (id) => {
  const data = store.exportProfile(id);
  const r = await dialog.showSaveDialog(win, { defaultPath: (data.name || 'profile').replace(/[^\w\-]+/g, '_') + '.nexora-profile.json', filters: [{ name: 'NEXORA profile', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return { canceled: true };
  fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2));
  return { path: r.filePath };
});
handle('profiles:import', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'NEXORA profile', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  if (fs.statSync(r.filePaths[0]).size > 100000) throw new Error('Файл слишком большой для настроек сборки');
  let data;
  try { data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch (_) { throw new Error('Файл повреждён: это не JSON'); }
  return store.importProfile(data);
});
handle('profiles:delete', (id) => store.deleteProfile(id));

// ---- версии ----
handle('versions:list', () => versions.listVersions());
handle('loaders:versions', (loader, mc) => loaders.listLoaderVersions(loader, mc));
handle('loaders:supportedMc', (loader) => loaders.supportedMc(loader));
handle('optifine:import', async () => {
  const picked = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'OptiFine (.jar)', extensions: ['jar'] }] });
  if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
  return optifine.importInstaller(picked.filePaths[0]);
});

// ---- OptiFine: standalone installer or OptiFine JAR inside a Forge profile ----
handle('optifine:install', async (profileId, mode) => {
  const profiles = store.listProfiles();
  const profile = profiles.find((x) => x.id === profileId);
  if (!profile) throw new Error('Сборка не найдена');
  const picked = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'OptiFine installer (.jar)', extensions: ['jar'] }] });
  if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
  const jar = picked.filePaths[0];
  if (path.extname(jar).toLowerCase() !== '.jar' || fs.statSync(jar).size < 100000) throw new Error('Выберите настоящий JAR-файл установщика OptiFine');
  if (mode === 'forge') {
    if (profile.loader !== 'forge') throw new Error('Для Forge + OptiFine выберите сборку с загрузчиком Forge');
    const targetDir = ensureDir(path.join(P.profiles(), profile.id, 'mods'));
    const target = path.join(targetDir, path.basename(jar));
    fs.copyFileSync(jar, target);
    return { mode: 'forge', file: path.basename(target), path: target, note: 'JAR добавлен в mods. Убедитесь, что версия OptiFine совместима с Minecraft и Forge в этой сборке.' };
  }
  const javaList = await javaMod.findJava();
  const chosen = javaMod.pickJava(javaList, 8);
  if (!chosen) throw new Error('Для установщика OptiFine нужна Java. Установите Java и повторите попытку.');
  const { spawn } = require('child_process');
  const child = spawn(chosen.path, ['-jar', jar], { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  return { mode: 'standalone', note: 'Открылся официальный установщик OptiFine. В поле папки Minecraft укажите:\n' + P.root() + '\nЗатем нажмите Install. Установщик должен завершиться успешно до запуска этой сборки.' };
});

// ---- Java и система ----
handle('java:find', () => javaMod.findJava());
handle('system:ram', () => system.recommendedRam());
handle('system:snapshot', () => system.snapshot(game && game.child.pid));

// ---- запуск ----
handle('game:status', () => game ? { running: true, profileId: game.profileId, startedAt: game.startedAt } : { running: false });
let launching = false;
let lastLog = [];
handle('game:play', async (profileId, opts = {}) => {
  if (game || launching) throw new Error('Игра уже запущена');
  launching = true;
  try { return await doPlay(profileId, opts); } finally { launching = false; }
});
async function doPlay(profileId, opts) {
  cancel.reset();
  lastLog = [];
  const cfg = store.getConfig();
  const profile = store.listProfiles().find(p => p.id === profileId);
  if (!profile) throw new Error('Профиль не найден');
  const progress = (p) => send('game:progress', p);
  const userJava = profile.javaPath || cfg.javaPath || '';

  if (profile.loader === 'optifine' && !profile.versionId) {
    // OptiFine отдельной версией: ставится официальным установщиком (окно с кнопкой Install), дальше лаунчер находит результат сам
    await versions.installVersion(profile.mc, progress);
    let vid = optifine.installedVersionId(profile.mc);
    if (!vid) {
      if (!profile.optifineJar || !fs.existsSync(profile.optifineJar)) throw new Error('Для OptiFine выберите установщик в настройках сборки (Версии → ⚙)');
      const chosen = javaMod.pickJava(await javaMod.findJava(), 8);
      if (!chosen) throw new Error('Для установщика OptiFine нужна Java. Установите Java и повторите.');
      require('child_process').spawn(chosen.path, ['-jar', profile.optifineJar], { detached: true, stdio: 'ignore' }).unref();
      throw new Error('Открылся установщик OptiFine. В поле папки Minecraft укажите ' + P.root() + ' и нажмите Install, затем снова нажмите ИГРАТЬ.');
    }
    store.updateProfile(profile.id, { versionId: vid });
    profile.versionId = vid;
  }
  if (!profile.versionId) {
    // Forge/NeoForge запускают установщик на Java, остальным Java нужна только для запуска игры
    const early = ['forge', 'neoforge', 'forge-optifine'].includes(profile.loader) ? await javaMod.ensureJava(javaMod.requiredJava(null, profile.mc), userJava, progress) : null;
    const id = await loaders.installLoader({ loader: profile.loader, mc: profile.mc, loaderVersion: profile.loaderVersion, javaPath: early, progress, log: (l) => send('game:log', l) });
    store.updateProfile(profile.id, { versionId: id });
    profile.versionId = id;
  } else {
    await versions.installVersion(profile.versionId, progress); // докачка недостающих файлов
  }
  // Точная версия Java берётся из описания установленной версии; если её нет в системе — скачиваем сами
  const resolved = await versions.resolveVersion(profile.versionId);
  const javaPath = await javaMod.ensureJava(javaMod.requiredJava(resolved, profile.mc), userJava, progress);

  if (profile.loader === 'forge-optifine') optifine.ensureInMods(profile);
  send('game:progress', { stage: 'Запуск', done: 1, total: 1 });
  const spec = await launcher.buildLaunch({ ...profile, javaPath, threads: profile.threads || cfg.threads, joinServer: opts.join || null }, { name: cfg.nickname }, cfg);
  const startedAt = Date.now();
  const child = launcher.launch(spec, {
    onLog: (l) => { lastLog.push(String(l)); if (lastLog.length > 600) lastLog.shift(); send('game:log', l); },
    onExit: (code) => {
      store.addPlaytime(profile.id, (Date.now() - startedAt) / 1000);
      game = null;
      send('game:exit', { code, hints: code ? crash.analyze(lastLog, code) : [] });
      pushPresence();
    },
  });
  game = { child, profileId, startedAt, mc: profile.mc, loader: profile.loader };
  send('game:started', { profileId, startedAt });
  pushPresence();
  return { pid: child.pid };
}
handle('game:cancel', () => { cancel.request(); });
handle('game:stop', () => { if (game) game.child.kill(); });

// ---- каталог / установка контента ----
handle('content:search', (opts) => modrinth.search(opts));
handle('content:searchMany', (opts) => modrinth.searchMany(opts));
handle('content:presets', () => Object.entries(modrinth.PRESETS).map(([key, v]) => ({ key, title: v.title })));
handle('content:project', (id) => modrinth.project(id));
handle('content:install', async (opts) => modrinth.install(opts, (p) => send('game:progress', p)));
handle('content:installed', (profileId, kind) => modrinth.listInstalled(profileId, kind));
handle('content:remove', (profileId, kind, file) => modrinth.remove(profileId, kind, file));
handle('content:toggle', (profileId, kind, file) => modrinth.toggle(profileId, kind, file));
handle('content:updates', (profileId, kind, ctx) => modrinth.checkUpdates(profileId, kind, ctx));
handle('content:update', (opts) => modrinth.update(opts));
handle('content:optimizationMods', () => modrinth.OPTIMIZATION_MODS);
handle('content:addLocal', async (profileId, kind) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: kind === 'mod' ? 'JAR' : 'ZIP', extensions: [kind === 'mod' ? 'jar' : 'zip'] }] });
  if (r.canceled) return [];
  return r.filePaths.map(f => modrinth.addLocal(profileId, kind, f));
});

// ---- скины ----
handle('skins:list', () => store.listSkins().map(s => ({ ...s, dataUrl: store.skinDataUrl(s.id) })));
handle('skins:add', async (model) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'PNG', extensions: ['png'] }] });
  if (r.canceled) return null;
  return store.addSkin(r.filePaths[0], { model });
});
// каталог скинов: публичные скины игроков Mojang
handle('skins:featured', () => skinCatalog.featured());
handle('skins:lookup', (name) => skinCatalog.lookup(name));
handle('skins:saveFromCatalog', async (name) => { const sk = await skinCatalog.fetchSkin(name); return store.addSkinBuffer(sk.buffer, { name: sk.name, model: sk.model }); });
handle('skins:remove', (id) => store.removeSkin(id));
handle('skins:model', (id, model) => store.setSkinModel(id, model));
handle('skins:activate', (id, model) => store.setConfig({ skin: { active: id, model } }));

// ---- фон ----
handle('background:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] });
  if (r.canceled) return null;
  const dest = path.join(ensureDir(P.root()), 'background' + path.extname(r.filePaths[0]).toLowerCase());
  fs.copyFileSync(r.filePaths[0], dest);
  const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }[path.extname(dest)];
  return `data:${mime};base64,${fs.readFileSync(dest).toString('base64')}`;
});

// ---- новости Minecraft (официальный JSON) ----
handle('news:get', async () => {
  const { getJson } = require('./core/util');
  const r = await getJson('https://launchercontent.mojang.com/v2/javaPatchNotes.json');
  return (r.entries || []).slice(0, 8).map(e => ({ title: e.title, version: e.version, type: e.type, date: e.date, image: e.image && e.image.url ? 'https://launchercontent.mojang.com' + e.image.url : null, shortText: e.shortText }));
});

// ---- друзья / аккаунт NEXORA ----
let defaultServer = '';
try { defaultServer = String(require('./default-server.json').url || '').trim(); } catch (_) { /* файла нет — адрес вводится вручную */ }
handle('social:status', () => ({ ...social.status(), defaultUrl: defaultServer }));
handle('social:setUrl', (url) => social.setUrl(url));
handle('social:register', (u, p) => social.register(u, p));
handle('social:login', (u, p) => social.login(u, p));
handle('social:logout', () => social.logout());
handle('social:friends', () => social.friends());
handle('social:getChat', (name) => social.getChat(name));
handle('social:sendChat', (name, message) => social.sendChat(name, message));
handle('social:friendAction', (action, name) => {
  if (!['add', 'accept', 'decline', 'remove'].includes(action)) throw new Error('Неизвестное действие');
  return social.friendAction(action, name);
});
handle('social:invite', () => {
  const h = hostServer.info();
  const own = social.isLoopback(social.status().url);
  // свой сервер: публичный адрес — туннель, иначе адрес в локальной сети; чужой сервер: его адрес из настроек
  const url = own ? (h.tunnel.url || (h.addresses[0] || '')) : undefined;
  return { code: social.makeInvite(url), viaInternet: !own || !!h.tunnel.url };
});
handle('social:acceptInvite', (code) => social.acceptInvite(code));
handle('social:openInternet', () => hostServer.openInternet());
handle('social:closeInternet', () => hostServer.closeInternet());
handle('social:setLan', (on) => hostServer.setLan(on));
handle('social:hostStatus', () => hostServer.info());
handle('social:hostStart', () => hostServer.start());
handle('social:hostStop', () => hostServer.stop());
handle('social:ensureLocal', () => hostServer.ensureLocal());

// статус онлайн / «играет на сервере» раз в 25 секунд
function pushPresence() {
  social.sendPresence({ gameRunning: !!game, mc: game && game.mc, loader: game && game.loader }).catch(() => {});
}
setInterval(pushPresence, 25000).unref();

app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark';
  try {
    const { safeStorage } = require('electron');
    if (safeStorage.isEncryptionAvailable()) store.setSecretCodec({ encrypt: (t) => safeStorage.encryptString(t).toString('base64'), decrypt: (b) => safeStorage.decryptString(Buffer.from(b, 'base64')) });
  } catch (_) { /* без шифрования: токен хранится как раньше */ }
  store.setConfig({}); // перезапись конфига уже с шифрованием токена
  createWindow(); hostServer.autostart().then(pushPresence); });
app.on('window-all-closed', async () => { if (game) game.child.kill(); await Promise.race([social.goOffline(), new Promise((r) => setTimeout(r, 1500))]); hostServer.flush(); app.quit(); });

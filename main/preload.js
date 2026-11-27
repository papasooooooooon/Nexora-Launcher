'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = async (ch, ...a) => {
  const r = await ipcRenderer.invoke(ch, ...a);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const on = (ch, cb) => {
  const h = (_e, p) => cb(p);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('nexora', {
  win: { minimize: () => ipcRenderer.send('win:minimize'), maximize: () => ipcRenderer.send('win:maximize'), close: () => ipcRenderer.send('win:close') },
  openExternal: (u) => ipcRenderer.send('shell:open', u),
  openFolder: (id) => ipcRenderer.send('shell:openFolder', id),
  config: { get: () => invoke('config:get'), set: (p) => invoke('config:set', p) },
  profiles: { export: (id) => invoke('profiles:export', id), import: () => invoke('profiles:import'),
    list: () => invoke('profiles:list'), create: (d) => invoke('profiles:create', d),
    update: (id, p) => invoke('profiles:update', id, p), copy: (id) => invoke('profiles:copy', id), delete: (id) => invoke('profiles:delete', id),
  },
  versions: { list: () => invoke('versions:list'), supportedMc: (l) => invoke('loaders:supportedMc', l), loaderVersions: (l, mc) => invoke('loaders:versions', l, mc) },
  optifine: { import: () => invoke('optifine:import'), install: (profileId, mode) => invoke('optifine:install', profileId, mode) },
  java: { find: () => invoke('java:find') },
  system: { ram: () => invoke('system:ram'), snapshot: () => invoke('system:snapshot') },
  game: {
    status: () => invoke('game:status'), play: (id, opts) => invoke('game:play', id, opts), stop: () => invoke('game:stop'), cancel: () => invoke('game:cancel'),
    onProgress: (cb) => on('game:progress', cb), onLog: (cb) => on('game:log', cb),
    onStarted: (cb) => on('game:started', cb), onExit: (cb) => on('game:exit', cb),
  },
  content: {
    search: (o) => invoke('content:search', o), searchMany: (o) => invoke('content:searchMany', o), presets: () => invoke('content:presets'), project: (id) => invoke('content:project', id),
    install: (o) => invoke('content:install', o), installed: (pid, k) => invoke('content:installed', pid, k),
    remove: (pid, k, f) => invoke('content:remove', pid, k, f), toggle: (pid, k, f) => invoke('content:toggle', pid, k, f),
    updates: (pid, k, c) => invoke('content:updates', pid, k, c), update: (o) => invoke('content:update', o),
    optimizationMods: () => invoke('content:optimizationMods'), addLocal: (pid, k) => invoke('content:addLocal', pid, k),
  },
  skins: {
    list: () => invoke('skins:list'), add: (m) => invoke('skins:add', m), remove: (id) => invoke('skins:remove', id),
    model: (id, m) => invoke('skins:model', id, m), featured: () => invoke('skins:featured'), lookup: (n) => invoke('skins:lookup', n), saveFromCatalog: (n) => invoke('skins:saveFromCatalog', n), activate: (id, m) => invoke('skins:activate', id, m),
  },
  social: {
    status: () => invoke('social:status'), setUrl: (u) => invoke('social:setUrl', u), register: (u, p) => invoke('social:register', u, p),
    login: (u, p) => invoke('social:login', u, p), logout: () => invoke('social:logout'), friends: () => invoke('social:friends'),
    action: (a, n) => invoke('social:friendAction', a, n), getChat: (n) => invoke('social:getChat', n), sendChat: (n, m) => invoke('social:sendChat', n, m), hostStatus: () => invoke('social:hostStatus'), setLan: (v) => invoke('social:setLan', v), invite: () => invoke('social:invite'), acceptInvite: (c) => invoke('social:acceptInvite', c), openInternet: () => invoke('social:openInternet'), closeInternet: () => invoke('social:closeInternet'),
    hostStart: () => invoke('social:hostStart'), ensureLocal: () => invoke('social:ensureLocal'), hostStop: () => invoke('social:hostStop'),
  },
  background: { pick: () => invoke('background:pick') },
  news: { get: () => invoke('news:get') },
});

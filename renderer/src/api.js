import { mock } from './mock.js';

// В Electron API даёт preload.js; в обычном браузере (npm run build, открыть index.html) — демо-данные.
export const APP_LABEL = '1.9.9 Pre Global';
export const isMock = !window.nexora;
export const api = window.nexora || mock;

export const fmtTime = (sec) => {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h} ч ${m} мин` : `${m} мин`;
};
export const fmtNum = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n || 0);
export const fmtSize = (b) => b > 1048576 ? (b / 1048576).toFixed(1) + ' МБ' : Math.max(1, Math.round(b / 1024)) + ' КБ';
export const LOADER_NAMES = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', optifine: 'OptiFine', 'forge-optifine': 'Forge + OptiFine' };
// Загрузчик для каталога модов: у чистого OptiFine моды не ставятся
export const modLoader = (l) => (l === 'forge-optifine' ? 'forge' : l === 'optifine' ? 'vanilla' : l);

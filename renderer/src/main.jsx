import { createRoot } from 'react-dom/client';
import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { api, isMock, APP_LABEL } from './api.js';
const APP_VERSION = '1.9.9';
import { setLanguage } from './i18n.js';
import { Icon, Modal, ToastProvider, useToast } from './ui.jsx';
import Home from './pages/Home.jsx';
import Versions from './pages/Versions.jsx';
import Skins from './pages/Skins.jsx';
import Content from './pages/Content.jsx';
import Performance from './pages/Performance.jsx';
import Personalize from './pages/Personalize.jsx';
import Friends from './pages/Friends.jsx';

export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

const NAV = [
  ['home', 'Главная', 'home'], ['versions', 'Версии', 'layers'], ['mods', 'Моды', 'puzzle'], ['shaders', 'Шейдеры', 'sun'],
  ['resourcepacks', 'Текстурпаки', 'image'], ['friends', 'Друзья', 'user'], ['skins', 'Скины', 'image'], ['perf', 'Оптимизация', 'zap'], ['look', 'Персонализация', 'palette'],
];

function applyTheme(t) {
  const r = document.documentElement;
  r.dataset.theme = t.mode === 'light' ? 'light' : 'dark';
  r.dataset.anim = t.animations || 'smooth';
  r.style.setProperty('--accent', t.accent);
  r.style.setProperty('--opacity', String(t.opacity));
  r.style.setProperty('--blur', t.blur + 'px');
  r.style.setProperty('--radius', (t.radius ?? 16) + 'px');
}

function App() {
  const toast = useToast();
  const [page, setPage] = useState('home');
  const [cfg, setCfgState] = useState(null);
  const [profiles, setProfiles] = useState([]);
  const [game, setGame] = useState({ running: false, profileId: null, startedAt: 0, progress: null, busy: false, logs: [] });
  const [showReleaseNotes, setShowReleaseNotes] = useState(false);

  const refresh = useCallback(async () => {
    const [c, p] = await Promise.all([api.config.get(), api.profiles.list()]);
    setCfgState(c); setProfiles(p);
    return { c, p };
  }, []);

  useEffect(() => {
    refresh().then(({ c }) => { if (c.newsDismissedVersion !== APP_VERSION) setShowReleaseNotes(true); }).catch((e) => toast(e.message, 'err'));
    api.game.status().then((s) => s.running && setGame((g) => ({ ...g, running: true, profileId: s.profileId, startedAt: s.startedAt })));
    const off = [
      api.game.onProgress((p) => setGame((g) => ({ ...g, progress: p }))),
      api.game.onLog((l) => setGame((g) => ({ ...g, logs: [...g.logs.slice(-300), l] }))),
      api.game.onStarted((s) => setGame((g) => ({ ...g, running: true, busy: false, progress: null, profileId: s.profileId, startedAt: s.startedAt }))),
      api.game.onExit(async ({ code, hints }) => {
        setGame((g) => ({ ...g, running: false, busy: false, progress: null, crash: code ? { code, hints: hints || [] } : null }));
        if (code) toast('Игра завершилась с кодом ' + code + '. Логи — на вкладке «Оптимизация».', 'err');
        refresh();
      }),
    ];
    return () => off.forEach((f) => f && f());
  }, [refresh, toast]);

  useEffect(() => { if (cfg) applyTheme(cfg.theme); }, [cfg && cfg.theme]);
  useEffect(() => { if (cfg) setLanguage(cfg.lang || 'ru'); });
  useEffect(() => { // первый запуск: язык системы, если человек его ещё не выбирал
    if (!cfg || cfg.langChosen) return;
    const sys = String(navigator.language || 'ru').slice(0, 2).toLowerCase();
    const lang = ['ru', 'uk', 'pl', 'en'].includes(sys) ? sys : 'en';
    setCfg({ lang, langChosen: true });
  }, [cfg && cfg.langChosen]);

  const setCfg = useCallback(async (patch) => {
    setCfgState((c) => ({ ...c, ...patch, theme: { ...c.theme, ...(patch.theme || {}) }, skin: { ...c.skin, ...(patch.skin || {}) } }));
    try { const next = await api.config.set(patch); setCfgState(next); } catch (e) { toast(e.message, 'err'); }
  }, [toast]);

  const selected = useMemo(() => profiles.find((p) => p.id === (cfg && cfg.selectedProfile)) || profiles[0], [profiles, cfg]);
  const select = useCallback((id) => setCfg({ selectedProfile: id }), [setCfg]);

  // opts: { profile, join: {host, port} } — profile нужен, когда сборку только что создали
  const play = useCallback(async (opts = {}) => {
    const prof = opts.profile || selected;
    if (!prof) return;
    setGame((g) => ({ ...g, busy: true, crash: null, progress: { stage: 'Подготовка', done: 0, total: 1 }, logs: [] }));
    try { await api.game.play(prof.id, opts.join ? { join: opts.join } : {}); }
    catch (e) { toast(e.message, 'err'); setGame((g) => ({ ...g, busy: false, progress: null })); }
    refresh();
  }, [selected, toast, refresh]);
  const stop = useCallback(() => api.game.stop(), []);
  const dismissReleaseNotes = useCallback(async (remember) => {
    setShowReleaseNotes(false);
    if (remember) { try { const next = await api.config.set({ newsDismissedVersion: APP_VERSION }); setCfgState((c) => ({ ...c, ...next })); } catch (e) { toast(e.message, 'err'); } }
  }, [toast]);

  if (!cfg) return <div className="app"><div className="bg-layer" /></div>;

  const ctx = { cfg, setCfg, profiles, refresh, selected, select, game, setGame, play, stop, go: setPage };
  const t = cfg.theme;
  const PageEl = { home: Home, versions: Versions, skins: Skins, friends: Friends, perf: Performance, look: Personalize }[page];

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <div className={'bg-layer' + (t.background ? ' img' : '')} style={t.background ? { backgroundImage: `url("${t.background}")` } : undefined} />
        <div className="titlebar">
          <div className="brand"><i />NEXORA<span className="badge beta">{APP_LABEL}</span>{isMock && <span className="badge warn">ДЕМО</span>}</div>
          <div className="spacer" />
          <div className="winbtns">
            <button onClick={() => api.win.minimize()} aria-label="Свернуть"><Icon name="min" size={14} /></button>
            <button onClick={() => api.win.maximize()} aria-label="Развернуть"><Icon name="max" size={13} /></button>
            <button className="x" onClick={() => api.win.close()} aria-label="Закрыть"><Icon name="x" size={15} /></button>
          </div>
        </div>
        <div className={'shell' + (t.layout === 'top' ? ' top' : '')}>
          <nav className="nav">
            {NAV.map(([id, label, icon], i) => (
              <span key={id} style={{ display: 'contents' }}>
                {(id === 'friends' || id === 'perf') && <div className="nav-sep" />}
                <button className={'nav-item' + (page === id ? ' active' : '')} onClick={() => setPage(id)}><Icon name={icon} /><span>{label}</span></button>
              </span>
            ))}
            <div className="grow" />
            <div className="user-chip"><div className="av">{(cfg.nickname || 'P')[0].toUpperCase()}</div><div><b>{cfg.nickname}</b><small>{cfg.social.loggedIn ? 'Аккаунт NEXORA' : 'Гость · без входа'}</small></div></div>
          </nav>
          <main className="content" key={page + t.layout}>
            {PageEl ? <PageEl /> : <Content kind={page === 'mods' ? 'mod' : page === 'shaders' ? 'shader' : 'resourcepack'} />}
          </main>
        </div>
      </div>
      {showReleaseNotes && <Modal title={'Что нового в NEXORA ' + APP_LABEL} onClose={() => dismissReleaseNotes(false)} wide>
        <div className="release-hero"><span className="badge accent">ОБНОВЛЕНИЕ</span><h2>NEXORA Launcher 1.9.9 Pre Global</h2><p className="dim">Новые возможности и улучшения лаунчера</p></div>
        <div className="release-list">
          <div><b>OptiFine, Forge + OptiFine, версии загрузчиков</b><p>Новые типы сборок, полный список версий Forge и фильтр версий Minecraft.</p></div>
          <div><b>Безопасность</b><p>Токен аккаунта шифруется средствами Windows, сервер по умолчанию слушает только этот компьютер, усилены проверки.</p></div>
          <div><b>Импорт и экспорт сборок</b><p>Переносите настройки сборки между компьютерами одним файлом.</p></div>
          <div><b>Языки, подсказки при вылете, копирование лога</b><p>Язык выбирается по системе при первом запуске; в «Персонализации» есть раздел «О программе».</p></div>
        </div>
        <div className="row between wrap" style={{ marginTop: 20 }}>
          <button className="btn" onClick={() => dismissReleaseNotes(true)}>Больше не показывать</button>
          <button className="btn primary" onClick={() => dismissReleaseNotes(false)}>Закрыть</button>
        </div>
      </Modal>}
    </AppCtx.Provider>
  );
}

createRoot(document.getElementById('root')).render(<ToastProvider><App /></ToastProvider>);

import { useState } from 'react';
import { useApp } from '../main.jsx';
import { api, APP_LABEL } from '../api.js';
import { LANGS } from '../i18n.js';
import { Icon, Slider, useAsync } from '../ui.jsx';

const ACCENTS = ['#7c5cff', '#4f8cff', '#2dd4bf', '#3ddc97', '#ffb84d', '#ff7a45', '#ff5c7a', '#e056fd'];
const ANIMS = [['smooth', 'Плавные'], ['bouncy', 'Упругие'], ['fast', 'Быстрые'], ['none', 'Без анимаций']];

export default function Personalize() {
  const { cfg, setCfg } = useApp();
  const run = useAsync();
  const t = cfg.theme;
  const [nick, setNick] = useState(cfg.nickname);
  const set = (patch) => setCfg({ theme: patch });

  const pickBg = async () => { const url = await run(() => api.background.pick()); if (url) set({ background: url }); };

  return (
    <div className="page">
      <div className="page-title"><h1>Персонализация</h1><p>Изменения применяются сразу</p></div>
      <section className="card col" style={{ marginBottom: 16 }}>
        <h3>Язык интерфейса</h3>
        <div className="row wrap">
          {LANGS.map((l) => <button key={l.id} className={'chip' + ((cfg.lang || 'ru') === l.id ? ' on' : '')} onClick={() => setCfg({ lang: l.id, langChosen: true })} lang={l.id}>{l.name}</button>)}
        </div>
        <span className="small dim">English · Українська · Русский · Polski</span>
      </section>
      <section className="card col" style={{ marginBottom: 16 }}>
        <h3>О программе</h3>
        <div className="small" style={{ lineHeight: 1.7 }}>
          <b>NEXORA Launcher {APP_LABEL}</b> — неофициальный лаунчер. Он не связан с Mojang Studios и Microsoft; Minecraft — товарный знак Mojang.<br />
          Данные хранятся только на вашем компьютере (папка лаунчера). Лаунчер обращается к серверам Mojang, Modrinth, Fabric/Quilt/Forge/NeoForge и Adoptium. Друзья и чат работают через сервер NEXORA (свой или друга); телеметрии нет.<br />
          Контент 18+ в каталоге скрыт. OptiFine распространяется его авторами: скачайте файл с optifine.net.
        </div>
      </section>
      <div className="grid g2">
        <section className="card col" style={{ gap: 18 }}>
          <h3>Тема</h3>
          <div className="field"><label>Режим</label>
            <div className="tabs" style={{ alignSelf: 'flex-start' }}>
              <button className={t.mode !== 'light' ? 'on' : ''} onClick={() => set({ mode: 'dark' })}><Icon name="moon" size={14} /> Тёмная</button>
              <button className={t.mode === 'light' ? 'on' : ''} onClick={() => set({ mode: 'light' })}><Icon name="sun" size={14} /> Светлая</button>
            </div></div>
          <div className="field"><label>Акцентный цвет</label>
            <div className="swatches">
              {ACCENTS.map((c) => <button key={c} className={'swatch' + (t.accent.toLowerCase() === c ? ' on' : '')} style={{ background: c }} onClick={() => set({ accent: c })} aria-label={c} />)}
              <input type="color" value={t.accent} onChange={(e) => set({ accent: e.target.value })} aria-label="Свой цвет" />
            </div></div>
          <div className="field"><div className="row between"><label>Прозрачность интерфейса</label><b>{Math.round(t.opacity * 100)}%</b></div>
            <Slider value={Math.round(t.opacity * 100)} min={30} max={100} onChange={(v) => set({ opacity: v / 100 })} /></div>
          <div className="field"><div className="row between"><label>Интенсивность размытия</label><b>{t.blur}px</b></div>
            <Slider value={t.blur} min={0} max={40} onChange={(v) => set({ blur: v })} /></div>
          <div className="field"><div className="row between"><label>Скругление углов</label><b>{t.radius}px</b></div>
            <Slider value={t.radius} min={0} max={28} onChange={(v) => set({ radius: v })} /></div>
        </section>

        <section className="card col" style={{ gap: 18 }}>
          <h3>Анимации и расположение</h3>
          <div className="field"><label>Стиль анимаций</label>
            <div className="row wrap">{ANIMS.map(([id, l]) => <button key={id} className={'chip' + (t.animations === id ? ' on' : '')} onClick={() => set({ animations: id })}>{l}</button>)}</div></div>
          <div className="field"><label>Расположение меню</label>
            <div className="row wrap">
              <button className={'chip' + (t.layout !== 'top' ? ' on' : '')} onClick={() => set({ layout: 'sidebar' })}>Слева</button>
              <button className={'chip' + (t.layout === 'top' ? ' on' : '')} onClick={() => set({ layout: 'top' })}>Сверху</button>
            </div></div>
          <div className="field"><label>Фоновое изображение</label>
            <div className="row wrap">
              <button className="btn" onClick={pickBg}><Icon name="image" />Выбрать изображение</button>
              {t.background && <button className="btn danger" onClick={() => set({ background: '' })}><Icon name="trash" />Убрать</button>}
            </div>
            <span className="dim small">PNG, JPG, WebP или GIF. Копия хранится в папке лаунчера.</span>
          </div>
          <div className="field"><label>Ник в игре{cfg.social.loggedIn ? ' (задаёт аккаунт NEXORA)' : ''}</label>
            <div className="row"><input className="input" value={cfg.social.loggedIn ? cfg.social.username : nick} maxLength={16} disabled={cfg.social.loggedIn} onChange={(e) => setNick(e.target.value.replace(/[^\w]/g, ''))} />
              <button className="btn primary" disabled={cfg.social.loggedIn || !/^\w{3,16}$/.test(nick) || nick === cfg.nickname} onClick={() => setCfg({ nickname: nick })}>Сохранить</button></div></div>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setCfg({ theme: { mode: 'dark', accent: '#7c5cff', opacity: 0.72, blur: 18, animations: 'smooth', layout: 'sidebar', background: '', radius: 16 } })}><Icon name="refresh" />Сбросить оформление</button>
        </section>
      </div>
    </div>
  );
}

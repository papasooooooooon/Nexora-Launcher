import { useEffect, useState } from 'react';
import { useApp } from '../main.jsx';
import { api, fmtTime, LOADER_NAMES } from '../api.js';
import { Icon } from '../ui.jsx';

export default function Home() {
  const { cfg, setCfg, profiles, selected, select, game, setGame, play, stop, go } = useApp();
  const cancelInstall = () => api.game.cancel().catch(() => {});
  const [nick, setNick] = useState(cfg.nickname === 'Player' ? '' : cfg.nickname);
  const [news, setNews] = useState(null);
  useEffect(() => { api.news.get().then(setNews).catch(() => setNews([])); }, []);

  const total = Object.values(cfg.playtime || {}).reduce((a, b) => a + b, 0);
  const maxPt = Math.max(1, ...Object.values(cfg.playtime || {}));
  const prog = game.progress;
  const pct = prog && prog.total ? Math.min(100, Math.round((prog.done / prog.total) * 100)) : 0;
  const recent = (cfg.recent || []).map((r) => ({ ...r, p: profiles.find((x) => x.id === r.profileId) })).filter((r) => r.p);

  return (
    <div className="page">
      <section className="card hero">
        <div>
          <span className="badge accent">{selected ? `${LOADER_NAMES[selected.loader] || selected.loader} · Minecraft ${selected.mc}` : 'Нет сборок'}</span>
          <h1 style={{ marginTop: 10 }}>{selected ? selected.name : 'Создайте сборку'}</h1>
          <p className="dim">Привет, {cfg.nickname}! Готов к игре.</p>
        </div>
        <div className="play">
          {game.running
            ? <button className="play-btn stop" onClick={stop}><Icon name="stop" size={22} />ВЫКЛЮЧИТЬ</button>
            : <button className="play-btn" onClick={() => play()} disabled={!selected || game.busy}>{game.busy ? <span className="spinner" /> : <Icon name="play" size={22} />}{game.busy ? 'ЗАГРУЗКА' : 'ИГРАТЬ'}</button>}
          <select className="select" style={{ maxWidth: 280 }} value={selected ? selected.id : ''} onChange={(e) => select(e.target.value)} disabled={game.running || game.busy} aria-label="Сборка">
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.mc} {LOADER_NAMES[p.loader]}</option>)}
          </select>
          <button className="btn" onClick={() => go('perf')}><Icon name="settings" />Настройки</button>
        </div>
        {(game.busy || prog) && !game.running && (
          <div className="col" style={{ gap: 6 }}>
            <div className="row between small"><span>{prog ? prog.stage : '…'}</span><span className="row" style={{ gap: 10 }}><span className="dim">{prog && prog.total > 1 ? `${prog.done}/${prog.total}` : ''}</span><button className="btn sm" onClick={cancelInstall}>Отмена</button></span></div>
            <div className="progress"><i style={{ width: pct + '%' }} /></div>
          </div>
        )}
      </section>

      {game.crash && !game.running && (
        <section className="card col" style={{ borderColor: 'color-mix(in srgb, var(--bad) 55%, var(--line))' }}>
          <div className="row between"><b>Игра завершилась с ошибкой (код {game.crash.code})</b><button className="btn sm" onClick={() => setGame((g) => ({ ...g, crash: null }))}>Закрыть</button></div>
          {game.crash.hints.map((h) => <div key={h.id} className="small" style={{ lineHeight: 1.5 }}>• {h.text}</div>)}
          <div className="row"><button className="btn sm" onClick={() => go('perf')}><Icon name="settings" size={14} />Открыть лог</button></div>
        </section>
      )}

      {!cfg.social.loggedIn && (
        <section className="card row wrap" style={{ gap: 16, borderColor: 'color-mix(in srgb, var(--accent) 45%, var(--line))' }}>
          <div className="grow" style={{ minWidth: 260 }}>
            <b>Создайте аккаунт NEXORA для социальных функций</b>
            <div className="dim small" style={{ marginTop: 4, lineHeight: 1.5 }}>Он нужен для списка друзей, заявок и статуса «в сети». Для игры аккаунт необязателен.</div>
          </div>
          <input className="input" style={{ width: 160 }} placeholder="Ник (латиница)" value={nick} maxLength={16} aria-label="Ник в игре"
            onChange={(e) => setNick(e.target.value.replace(/[^\w]/g, ''))} onBlur={() => /^\w{3,16}$/.test(nick) && nick !== cfg.nickname && setCfg({ nickname: nick })} />
          <button className="btn primary" onClick={() => go('friends')}><Icon name="user" />Войти / Регистрация</button>
        </section>
      )}

      <section className="card col" style={{ gap: 8, borderColor: 'color-mix(in srgb, var(--warn) 38%, var(--line))' }}>
        <div className="row between wrap"><div className="row"><Icon name="shield-alert" color="var(--warn)" /><b>Важно о сетевой игре Minecraft</b></div><span className="badge warn">Microsoft Account</span></div>
        <p className="dim small" style={{ margin: 0, lineHeight: 1.6 }}>Аккаунт NEXORA не заменяет вход Microsoft/Minecraft. Для официальных серверов и Realms требуется авторизованный Microsoft-аккаунт с разрешённой многопользовательской игрой. Если кнопка «Сетевая игра» в Minecraft отключена, проверьте настройки конфиденциальности Xbox/Microsoft и возрастные разрешения аккаунта. NEXORA не обходит эти ограничения.</p>
        <div className="row wrap"><button className="btn sm" onClick={() => go('friends')}><Icon name="users" size={14} />Аккаунт NEXORA</button><span className="dim small">Beta 1.6.1 · расширенный каталог модов</span></div>
      </section>

      <div className="grid g3">
        <section className="card"><h3>Статистика</h3>
          <div className="row" style={{ gap: 28 }}>
            <div className="stat"><b>{fmtTime(total)}</b><span>всего в игре</span></div>
            <div className="stat"><b>{profiles.length}</b><span>сборок</span></div>
          </div>
          <div className="col" style={{ marginTop: 14, gap: 8 }}>
            {profiles.slice(0, 4).map((p) => (
              <div key={p.id} className="bar small"><span className="ellipsis" style={{ width: 110 }}>{p.name}</span>
                <div className="progress"><i style={{ width: ((cfg.playtime[p.id] || 0) / maxPt) * 100 + '%' }} /></div>
                <span className="dim" style={{ width: 62, textAlign: 'right' }}>{fmtTime(cfg.playtime[p.id] || 0)}</span></div>
            ))}
          </div>
        </section>

        <section className="card"><h3>Выбранная сборка</h3>
          {selected ? (
            <div className="col small" style={{ gap: 8 }}>
              <div className="row between"><span className="dim">Версия</span><b>{selected.mc}</b></div>
              <div className="row between"><span className="dim">Загрузчик</span><b>{LOADER_NAMES[selected.loader]}{selected.loaderVersion ? ' ' + selected.loaderVersion : ''}</b></div>
              <div className="row between"><span className="dim">Память</span><b>{selected.ram || cfg.ram} МБ</b></div>
              <div className="row between"><span className="dim">Оптимизация JVM</span><span className={'badge ' + (selected.optimized !== false ? 'good' : '')}>{selected.optimized !== false ? 'включена' : 'выкл.'}</span></div>
              <div className="row between"><span className="dim">Установлена</span><span className={'badge ' + (selected.versionId ? 'good' : 'warn')}>{selected.versionId ? 'да' : 'при первом запуске'}</span></div>
              <div className="row" style={{ marginTop: 6 }}>
                <button className="btn sm grow" onClick={() => go('versions')}><Icon name="edit" size={14} />Изменить</button>
                <button className="btn sm grow" onClick={() => api.openFolder(selected.id)}><Icon name="folder" size={14} />Папка</button>
              </div>
            </div>
          ) : <div className="empty">Нет сборок</div>}
        </section>

        <section className="card"><h3>Недавно запускались</h3>
          {recent.length ? (
            <div className="col" style={{ gap: 6 }}>
              {recent.slice(0, 4).map(({ p, at }) => (
                <button key={p.id} className="news-item" style={{ alignItems: 'center', textAlign: 'left' }} onClick={() => select(p.id)}>
                  <div className="ico" style={{ width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center', fontWeight: 800, color: '#fff', background: 'linear-gradient(135deg,var(--accent),var(--accent-2))' }}>{p.name[0]}</div>
                  <div className="grow"><b className="ellipsis" style={{ display: 'block' }}>{p.name}</b><span className="dim small">{p.mc} · {new Date(at).toLocaleDateString('ru-RU')}</span></div>
                  <Icon name="play" size={14} />
                </button>
              ))}
            </div>
          ) : <div className="empty small">Здесь появятся запущенные версии</div>}
        </section>
      </div>

      <section className="card"><h3>Новости Minecraft</h3>
        {news === null && <div className="skeleton" style={{ height: 80 }} />}
        {news && !news.length && <div className="empty small">Не удалось загрузить новости (нет сети?)</div>}
        <div className="grid g2">
          {(news || []).slice(0, 6).map((n, i) => (
            <div key={i} className="news-item">
              {n.image ? <img src={n.image} alt="" /> : <div className="skeleton" style={{ width: 64, height: 64, flexShrink: 0 }} />}
              <div className="grow"><div className="row"><b className="ellipsis">{n.title}</b><span className={'badge ' + (n.type === 'snapshot' ? 'warn' : 'good')}>{n.type === 'snapshot' ? 'снапшот' : 'релиз'}</span></div>
                <p className="dim small" style={{ marginTop: 4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{n.shortText}</p></div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

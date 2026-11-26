import { useEffect, useRef, useState, useMemo } from 'react';
import { useApp } from '../main.jsx';
import { api } from '../api.js';
import { Icon, useAsync } from '../ui.jsx';

// ---------- запасной скин (рисуется на canvas, если своих скинов ещё нет) ----------
function makeDefaultSkin() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const box = (u, v, w, h, d, col, front) => {
    g.fillStyle = col;
    g.fillRect(u, v, 2 * (w + d), d + h);
    if (front) front(u + d, v + d);
  };
  const skin = '#e0ac84', hair = '#3b2a20', shirt = '#7c5cff', pants = '#2d3a8c', shoe = '#26263a';
  box(8, 0, 8, 8, 8, skin); g.fillStyle = hair; g.fillRect(8, 0, 8, 2); g.fillRect(0, 8, 32, 3); g.fillRect(8, 8, 8, 3);
  g.fillStyle = '#fff'; g.fillRect(9, 12, 2, 1); g.fillRect(13, 12, 2, 1); g.fillStyle = '#4a3bd6'; g.fillRect(10, 12, 1, 1); g.fillRect(13, 12, 1, 1);
  g.fillStyle = '#b5775a'; g.fillRect(11, 14, 2, 1); g.fillRect(11, 15, 2, 1);
  box(16, 16, 8, 12, 4, shirt);
  box(40, 16, 4, 12, 4, shirt); g.fillStyle = skin; g.fillRect(44, 24, 4, 4); g.fillRect(40, 20, 16, 0);
  box(32, 48, 4, 12, 4, shirt); g.fillStyle = skin; g.fillRect(36, 56, 4, 4);
  box(0, 16, 4, 12, 4, pants); g.fillStyle = shoe; g.fillRect(4, 26, 4, 2);
  box(16, 48, 4, 12, 4, pants); g.fillStyle = shoe; g.fillRect(20, 58, 4, 2);
  return c.toDataURL('image/png');
}

// ---------- 3D-модель на чистом CSS (6 граней на часть тела) ----------
const PARTS = (slim) => {
  const aw = slim ? 3 : 4;
  return [
    // name, w,h,d, cx,cy, baseUV, overUV
    ['head', 8, 8, 8, 0, -10, [0, 0], [32, 0]],
    ['body', 8, 12, 4, 0, 0, [16, 16], [16, 32]],
    ['rarm', aw, 12, 4, -(4 + aw / 2), 0, [40, 16], [40, 32]],
    ['larm', aw, 12, 4, 4 + aw / 2, 0, [32, 48], [48, 48]],
    ['rleg', 4, 12, 4, -2, 12, [0, 16], [0, 32]],
    ['lleg', 4, 12, 4, 2, 12, [16, 48], [0, 48]],
  ];
};

function Box({ url, s, w, h, d, uv, grow = 0, legacy, name }) {
  let [u, v] = uv;
  if (legacy && (name === 'larm') ) { [u, v] = [40, 16]; }
  if (legacy && name === 'lleg') { [u, v] = [0, 16]; }
  const W = (w + grow) * s, H = (h + grow) * s, D = (d + grow) * s;
  const texH = legacy ? 32 : 64;
  const face = (fw, fh, fu, fv, tf) => (
    <div className="sk-face" style={{
      width: fw * s, height: fh * s, left: -(fw * s) / 2, top: -(fh * s) / 2, transform: tf,
      backgroundImage: `url(${url})`, backgroundSize: `${64 * s}px ${texH * s}px`, backgroundPosition: `${-fu * s}px ${-fv * s}px`,
    }} />
  );
  return (
    <div className="sk-box" style={{ transformStyle: 'preserve-3d' }}>
      {face(w, h, u + d, v + d, `translateZ(${D / 2}px)`)}
      {face(w, h, u + 2 * d + w, v + d, `rotateY(180deg) translateZ(${D / 2}px)`)}
      {face(d, h, u, v + d, `rotateY(-90deg) translateZ(${W / 2}px)`)}
      {face(d, h, u + d + w, v + d, `rotateY(90deg) translateZ(${W / 2}px)`)}
      {face(w, d, u + d, v, `rotateX(90deg) translateZ(${H / 2}px)`)}
      {face(w, d, u + d + w, v, `rotateX(-90deg) translateZ(${H / 2}px)`)}
    </div>
  );
}

export function SkinViewer({ url, slim, size = 11, autoRotate = true }) {
  const [rot, setRot] = useState({ x: -12, y: -28 });
  const drag = useRef(null);
  const [legacy, setLegacy] = useState(false);
  useEffect(() => { const im = new Image(); im.onload = () => setLegacy(im.height === 32); im.src = url; }, [url]);
  useEffect(() => {
    if (!autoRotate) return;
    let raf, last = performance.now();
    const tick = (t) => { if (!drag.current) setRot((r) => ({ ...r, y: r.y + (t - last) * 0.03 })); last = t; raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [autoRotate]);
  const parts = useMemo(() => PARTS(slim), [slim]);
  return (
    <div className="skin-stage"
      onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, r: rot }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { const d = drag.current; if (d) setRot({ x: Math.max(-60, Math.min(60, d.r.x - (e.clientY - d.y) * 0.5)), y: d.r.y + (e.clientX - d.x) * 0.6 }); }}
      onPointerUp={() => { drag.current = null; }}>
      <div className="sk-root" style={{ transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)` }}>
        {parts.map(([name, w, h, d, cx, cy, base, over]) => (
          <div key={name} className="sk-box" style={{ transform: `translate3d(${cx * size}px, ${cy * size}px, 0)`, transformStyle: 'preserve-3d' }}>
            <Box url={url} s={size} w={w} h={h} d={d} uv={base} legacy={legacy} name={name} />
            {!legacy && <Box url={url} s={size} w={w} h={h} d={d} uv={over} grow={0.9} legacy={false} name={name} />}
          </div>
        ))}
      </div>
    </div>
  );
}

// Миниатюра: лицо (голова) на canvas
function Face({ url }) {
  const ref = useRef(null);
  useEffect(() => {
    const im = new Image();
    im.onload = () => {
      const c = ref.current; if (!c) return; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, 8, 8);
      g.drawImage(im, 8, 8, 8, 8, 0, 0, 8, 8); if (im.height >= 64) g.drawImage(im, 40, 8, 8, 8, 0, 0, 8, 8);
    };
    im.src = url;
  }, [url]);
  return <canvas ref={ref} width="8" height="8" />;
}

// ---------- каталог: публичные скины игроков ----------
function Catalog({ onSaved, tabs }) {
  const run = useAsync();
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.skins.featured().then((l) => { setList(l); if (l[0]) setSel(l[0]); }).catch(() => setList([])); }, []);
  const search = async () => {
    if (!q.trim()) return;
    setBusy(true);
    const r = await run(() => api.skins.lookup(q.trim()));
    setBusy(false);
    if (r) { setSel(r); setList((l) => [r, ...(l || []).filter((x) => x.name !== r.name)]); }
  };
  const save = async () => { setBusy(true); const r = await run(() => api.skins.saveFromCatalog(sel.name), 'Скин сохранён в вашу галерею'); setBusy(false); if (r) onSaved(r); };
  return (
    <div className="page">
      <div className="row between wrap"><div className="page-title"><h1>Каталог скинов</h1><p>Скины игроков Minecraft</p></div>{tabs}</div>
      <div className="row">
        <div className="search grow"><Icon name="search" size={16} /><input className="input" placeholder="Ник игрока Minecraft…" value={q} maxLength={16} onChange={(e) => setQ(e.target.value.replace(/[^\w]/g, ''))} onKeyDown={(e) => e.key === 'Enter' && search()} /></div>
        <button className="btn primary" disabled={!q.trim() || busy} onClick={search}>{busy ? <span className="spinner" /> : <Icon name="search" />}Найти</button>
      </div>
      <div className="grid g2" style={{ gridTemplateColumns: 'minmax(320px, 1fr) 1.2fr' }}>
        <section className="card">
          <h3>{sel ? sel.name : 'Просмотр'}</h3>
          {sel ? <SkinViewer url={sel.dataUrl} slim={sel.model === 'slim'} /> : <div className="empty">Выберите скин справа или найдите игрока по нику</div>}
          {sel && <div className="row" style={{ marginTop: 10 }}><span className="badge">{sel.model === 'slim' ? 'Slim' : 'Классика'}</span><div className="grow" /><button className="btn primary" disabled={busy} onClick={save}><Icon name="download" />Сохранить в галерею</button></div>}
        </section>
        <section className="card">
          <h3>Популярные и найденные</h3><p className="dim small" style={{ marginBottom: 10 }}>Витрина загружает доступные публичные скины игроков. Ищи любой ник Minecraft через поиск.</p>
          {list === null && <div className="skeleton" style={{ height: 120 }} />}
          {list && !list.length && <div className="empty small">Не удалось загрузить каталог (нет сети или Mojang недоступен). Поиск по нику работает так же.</div>}
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' }}>
            {(list || []).map((s) => (
              <div key={s.name} className={'card skin-card' + (sel && sel.name === s.name ? ' sel' : '')} onClick={() => setSel(s)}>
                <div className="skin-thumb"><Face url={s.dataUrl} /></div>
                <b className="small ellipsis" style={{ display: 'block', marginTop: 8 }}>{s.name}</b>
                <span className="dim small">{s.model === 'slim' ? 'Slim' : 'Классика'}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export default function Skins() {
  const { cfg, setCfg } = useApp();
  const run = useAsync();
  const [skins, setSkins] = useState([]);
  const [def] = useState(makeDefaultSkin);
  const [viewId, setViewId] = useState(null);
  const [model, setModel] = useState(cfg.skin.model || 'classic');
  const [tab, setTab] = useState('mine');

  const load = async () => { const l = (await run(() => api.skins.list())) || []; setSkins(l); return l; };
  useEffect(() => { load(); }, []);
  const active = skins.find((s) => s.id === cfg.skin.active);
  const view = skins.find((s) => s.id === viewId) || active;
  const url = view ? view.dataUrl : def;
  const slim = (view ? view.model : model) === 'slim';

  const add = async () => {
    const s = await run(() => api.skins.add(model), 'Скин добавлен');
    if (s) { const l = await load(); const n = l.find((x) => x.id === s.id); if (n) setViewId(n.id); }
  };

  const tabs = <div className="tabs"><button className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>Мои скины</button><button className={tab === 'catalog' ? 'on' : ''} onClick={() => setTab('catalog')}>Каталог</button></div>;
  if (tab === 'catalog') return <Catalog tabs={tabs} onSaved={async (sk) => { const l = await load(); const n = l.find((x) => x.id === sk.id); if (n) setViewId(n.id); setTab('mine'); }} />;

  return (
    <div className="page">
      <div className="row between wrap">
        <div className="page-title"><h1>Скины</h1><p>{skins.length} сохранено</p></div>
        <div className="row wrap">
          {tabs}
          <div className="tabs"><button className={model === 'classic' ? 'on' : ''} onClick={() => setModel('classic')}>Классика</button><button className={model === 'slim' ? 'on' : ''} onClick={() => setModel('slim')}>Slim</button></div>
          <button className="btn primary" onClick={add}><Icon name="upload" />Загрузить PNG</button>
        </div>
      </div>
      <div className="grid g2" style={{ gridTemplateColumns: 'minmax(320px, 1fr) 1.2fr' }}>
        <section className="card">
          <h3>Просмотр {view ? '· ' + view.name : '· стандартный'}</h3>
          <SkinViewer url={url} slim={slim} />
          <p className="dim small" style={{ textAlign: 'center' }}>Потяните мышью, чтобы повернуть модель</p>
          {view && (
            <div className="row wrap" style={{ marginTop: 10 }}>
              <div className="tabs">
                <button className={view.model === 'classic' ? 'on' : ''} onClick={async () => { await api.skins.model(view.id, 'classic'); load(); }}>Классика</button>
                <button className={view.model === 'slim' ? 'on' : ''} onClick={async () => { await api.skins.model(view.id, 'slim'); load(); }}>Slim</button>
              </div>
              <div className="grow" />
              <button className="btn primary" disabled={cfg.skin.active === view.id} onClick={async () => { await run(() => api.skins.activate(view.id, view.model), 'Скин выбран'); setCfg({ skin: { active: view.id, model: view.model } }); }}>{cfg.skin.active === view.id ? <><Icon name="check" />Текущий</> : 'Сделать текущим'}</button>
              <button className="btn icon danger" onClick={async () => { await run(() => api.skins.remove(view.id), 'Скин удалён'); if (cfg.skin.active === view.id) setCfg({ skin: { active: null } }); setViewId(null); load(); }}><Icon name="trash" /></button>
            </div>
          )}
        </section>
        <section className="card">
          <h3>Галерея</h3>
          {!skins.length && <div className="empty">Загрузите PNG 64×64 (или 64×32) с компьютера — он появится здесь.</div>}
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' }}>
            {skins.map((s) => (
              <div key={s.id} className={'card skin-card' + (view && view.id === s.id ? ' sel' : '')} onClick={() => setViewId(s.id)}>
                <div className="skin-thumb"><Face url={s.dataUrl} /></div>
                <div className="row between" style={{ marginTop: 8 }}><b className="small ellipsis">{s.name}</b>{cfg.skin.active === s.id && <span className="badge good"><Icon name="check" size={11} /></span>}</div>
                <span className="dim small">{s.model === 'slim' ? 'Slim' : 'Классика'}</span>
              </div>
            ))}
          </div>
          <div className="card small dim" style={{ marginTop: 14, background: 'var(--glass-2)', boxShadow: 'none' }}>
            Выбранный скин хранится в лаунчере. Аккаунт сейчас офлайн, поэтому на лицензионных серверах он не появится: для этого нужна вход через Microsoft, который будет добавлен отдельным этапом. Локально скин подхватывает, например, мод CustomSkinLoader.
          </div>
        </section>
      </div>
    </div>
  );
}

import { useEffect, useState, useCallback } from 'react';
import { useApp } from '../main.jsx';
import { api, fmtNum, fmtSize, modLoader } from '../api.js';
import { Icon, Modal, Toggle, useAsync, useDebounced, useToast } from '../ui.jsx';

const META = {
  mod: { title: 'Моды', hint: 'Каталог Modrinth', icon: 'puzzle', cats: [['optimization', 'Оптимизация'], ['utility', 'Утилиты'], ['adventure', 'Приключения'], ['technology', 'Технологии'], ['magic', 'Магия'], ['decoration', 'Декор'], ['library', 'Библиотеки'], ['worldgen', 'Генерация мира'], ['equipment', 'Снаряжение'], ['game-mechanics', 'Механики']] },
  shader: { title: 'Шейдеры', hint: 'Нужен Iris или OptiFine/Oculus', icon: 'sun', cats: [['realistic', 'Реалистичные'], ['fantasy', 'Фэнтези'], ['semi-realistic', 'Полуреалистичные'], ['vanilla-like', 'В стиле ванили'], ['potato', 'Для слабых ПК'], ['low', 'Низкая нагрузка']] },
  resourcepack: { title: 'Текстурпаки', hint: 'Ресурспаки Modrinth', icon: 'image', cats: [] },
};
const RES = ['16x', '32x', '64x', '128x', '256x'];

function Detail({ hit, kind, profile, installedNames, onClose, onInstall }) {
  const [p, setP] = useState(null);
  useEffect(() => { api.content.project(hit.id).then(setP).catch(() => setP(hit)); }, [hit.id]);
  const compat = hit.versions && hit.versions.includes(profile.mc);
  const loaderOk = kind !== 'mod' || profile.loader === 'vanilla' || !p || !p.loaders || p.loaders.includes(modLoader(profile.loader));
  const body = ((p && p.body) || hit.description || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/<[^>]+>/g, '').replace(/[#*_`>]/g, '').trim().slice(0, 1800);
  return (
    <Modal title={hit.title} onClose={onClose} wide>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {hit.icon ? <img className="icon" src={hit.icon} alt="" style={{ width: 72, height: 72, borderRadius: 16 }} /> : null}
        <div className="grow col" style={{ gap: 6 }}>
          <span className="dim">{hit.description}</span>
          <div className="row wrap">
            <span className="badge">{fmtNum(hit.downloads)} загрузок</span>
            {hit.author && <span className="badge">{hit.author}</span>}
            <span className={'badge ' + (compat && loaderOk ? 'good' : 'bad')}>{compat && loaderOk ? `Совместим с ${profile.mc}` : `Нет версии для ${profile.mc}${!loaderOk ? ' / ' + profile.loader : ''}`}</span>
            {(hit.categories || []).slice(0, 4).map((c) => <span key={c} className="badge accent">{c}</span>)}
          </div>
        </div>
        <button className="btn primary" disabled={!compat || !loaderOk || installedNames.has(hit.title)} onClick={() => onInstall(hit)}>
          <Icon name={installedNames.has(hit.title) ? 'check' : 'download'} />{installedNames.has(hit.title) ? 'Установлен' : 'Установить'}
        </button>
      </div>
      {p && p.gallery && p.gallery.length > 0 && <div className="gallery" style={{ marginTop: 14 }}>{p.gallery.map((g, i) => <img key={i} src={g.url} alt={g.title || ''} loading="lazy" />)}</div>}
      <div className="desc" style={{ marginTop: 12 }}>{p ? body : 'Загрузка…'}</div>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn sm" onClick={() => api.openExternal(`https://modrinth.com/${kind === 'resourcepack' ? 'resourcepack' : kind}/${hit.slug}`)}><Icon name="globe" size={14} />Открыть на Modrinth</button>
      </div>
    </Modal>
  );
}

const PRESET_CHIPS = [
  ['horror', '👻 Хоррор'], ['guns', '🔫 Оружие'], ['werewolf', '🐺 Оборотни'], ['vampire', '🦇 Вампиры'], ['monsters', '🐉 Монстры и боссы'],
  ['zombie', '🧟 Зомби-апокалипсис'], ['dungeons', '🏰 Подземелья и RPG'], ['companions', '🐾 Компаньоны'], ['vehicles', '🚗 Транспорт'], ['magic', '🔮 Магия'], ['tech', '⚙️ Техно'],
];

export default function Content({ kind }) {
  const { selected, game, go } = useApp();
  const toast = useToast();
  const run = useAsync();
  const meta = META[kind];
  const [tab, setTab] = useState('catalog');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [cat, setCat] = useState('');
  const [res, setRes] = useState('');
  const [preset, setPreset] = useState('');
  const [hits, setHits] = useState(null);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [installed, setInstalled] = useState([]);
  const [updates, setUpdates] = useState({});
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState({});
  const [onlyCompat, setOnlyCompat] = useState(true);

  const pid = selected && selected.id;
  const loadInstalled = useCallback(async () => { if (pid) setInstalled((await run(() => api.content.installed(pid, kind))) || []); }, [pid, kind, run]);
  useEffect(() => { setTab('catalog'); setCat(''); setRes(''); setQ(''); setPreset(''); setOffset(0); }, [kind, pid]);
  useEffect(() => { loadInstalled(); }, [loadInstalled]);

  useEffect(() => {
    if (!selected || tab !== 'catalog') return;
    let alive = true;
    setHits(null);
    const base = { query: dq, kind, mc: onlyCompat ? selected.mc : undefined, loader: selected.loader, category: cat || undefined, resolution: res || undefined, offset, limit: 20 };
    (preset && kind === 'mod' ? api.content.searchMany({ ...base, preset, limit: 40 }) : api.content.search(base))
      .then((r) => { if (alive) { setHits(r.hits); setTotal(r.total); } })
      .catch((e) => { if (alive) { setHits([]); toast('Каталог недоступен: ' + e.message, 'err'); } });
    return () => { alive = false; };
  }, [dq, kind, cat, res, preset, offset, selected && selected.mc, selected && selected.loader, tab, onlyCompat]);
  useEffect(() => { setOffset(0); }, [dq, cat, res, preset, onlyCompat]);

  if (!selected) return <div className="page"><div className="empty">Сначала создайте сборку на вкладке «Версии»</div></div>;
  const names = new Set(installed.map((i) => i.name));

  const install = async (hit) => {
    setBusy((b) => ({ ...b, [hit.id]: true }));
    await run(() => api.content.install({ profileId: pid, kind, projectId: hit.id, mc: selected.mc, loader: selected.loader, title: hit.title }), `${hit.title} установлен`);
    setBusy((b) => ({ ...b, [hit.id]: false }));
    loadInstalled();
  };
  const checkUpdates = async () => {
    const r = (await run(() => api.content.updates(pid, kind, { mc: selected.mc, loader: selected.loader }))) || [];
    setUpdates(Object.fromEntries(r.map((u) => [u.file, u])));
    toast(r.length ? `Доступно обновлений: ${r.length}` : 'Всё актуально', r.length ? '' : 'ok');
  };
  const updateOne = async (file) => {
    setBusy((b) => ({ ...b, [file]: true }));
    await run(() => api.content.update({ profileId: pid, kind, file, mc: selected.mc, loader: selected.loader }), 'Обновлено');
    setBusy((b) => ({ ...b, [file]: false }));
    setUpdates((u) => { const n = { ...u }; delete n[file]; return n; });
    loadInstalled();
  };

  return (
    <div className="page">
      <div className="row between wrap">
        <div className="page-title"><h1>{meta.title}</h1><p>{selected.name} · {selected.mc}</p></div>
        <div className="tabs">
          <button className={tab === 'catalog' ? 'on' : ''} onClick={() => setTab('catalog')}>Каталог</button>
          <button className={tab === 'installed' ? 'on' : ''} onClick={() => setTab('installed')}>Установлено ({installed.length})</button>
        </div>
      </div>
      {kind === 'shader' && !installed.length && tab === 'catalog' && <div className="card small row"><Icon name="zap" />Для шейдеров нужен мод Iris (Fabric/Quilt/NeoForge). Установите его на вкладке «Оптимизация».<button className="btn sm" onClick={() => go('perf')}>Перейти</button></div>}

      {tab === 'catalog' && (
        <>
          <div className="row wrap">
            <div className="search grow" style={{ minWidth: 220 }}><Icon name="search" size={16} /><input className="input" placeholder={`Поиск: ${meta.title.toLowerCase()}…`} value={q} onChange={(e) => { setQ(e.target.value); if (preset) setPreset(''); }} /></div>
            <label className="row small dim" style={{ gap: 8 }}>Только совместимые <Toggle on={onlyCompat} onChange={setOnlyCompat} /></label>
          </div>
          <div className="row wrap">
            {kind === 'resourcepack'
              ? RES.map((r) => <button key={r} className={'chip' + (res === r ? ' on' : '')} onClick={() => setRes(res === r ? '' : r)}>{r}</button>)
              : meta.cats.map(([id, l]) => <button key={id} className={'chip' + (cat === id ? ' on' : '')} onClick={() => setCat(cat === id ? '' : id)}>{l}</button>)}
          </div>
          {kind === 'mod' && (
            <div className="col" style={{ gap: 8 }}>
              <div className="small dim">Подборки модов (ищут сразу по многим запросам):</div>
              <div className="row wrap">
                {PRESET_CHIPS.map(([key, label]) => (
                  <button key={key} className={'chip' + (preset === key ? ' on' : '')} onClick={() => { setPreset(preset === key ? '' : key); setQ(''); setCat(''); setOffset(0); }}>{label}</button>
                ))}
                <button className={'chip' + (q === 'Inside the System' ? ' on' : '')} onClick={() => { setPreset(''); setQ(q === 'Inside the System' ? '' : 'Inside the System'); setCat(''); setOffset(0); }}>🕳️ Inside the System</button>
              </div>
              <div className="small dim">Моды берутся из Modrinth. Контент 18+ (в том числе «Jenny») в лаунчере не показывается. «Только совместимые» учитывает версию Minecraft и загрузчик сборки: для большинства модов нужен Fabric, Forge или NeoForge.</div>
            </div>
          )}
          <div className="col">
            {hits === null && Array.from({ length: 5 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 82 }} />)}
            {hits && !hits.length && <div className="card empty">Ничего не найдено. Попробуйте другой запрос или отключите «Только совместимые».</div>}
            {(hits || []).map((h) => {
              const compat = h.versions && h.versions.includes(selected.mc);
              return (
                <div key={h.id} className="card hover item" onClick={() => setDetail(h)} style={{ cursor: 'pointer' }}>
                  {h.icon ? <img className="icon" src={h.icon} alt="" loading="lazy" /> : <div className="icon"><Icon name={meta.icon} size={24} /></div>}
                  <div className="grow">
                    <div className="row"><h4 className="ellipsis">{h.title}</h4><span className="dim small">от {h.author}</span></div>
                    <p>{h.description}</p>
                    <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
                      <span className="badge"><Icon name="download" size={11} />{fmtNum(h.downloads)}</span>
                      <span className={'badge ' + (compat ? 'good' : 'warn')}>{compat ? selected.mc : 'нет для ' + selected.mc}</span>
                      {(h.categories || []).slice(0, 3).map((c) => <span key={c} className="badge">{c}</span>)}
                    </div>
                  </div>
                  <button className="btn primary" disabled={busy[h.id] || names.has(h.title) || !compat} onClick={(e) => { e.stopPropagation(); install(h); }}>
                    {busy[h.id] ? <span className="spinner" /> : <Icon name={names.has(h.title) ? 'check' : 'download'} />}{names.has(h.title) ? 'Есть' : 'Установить'}
                  </button>
                </div>
              );
            })}
          </div>
          {hits && !preset && total > 20 && (
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}>Назад</button>
              <span className="dim small">{offset + 1}–{Math.min(total, offset + 20)} из {fmtNum(total)}</span>
              <button className="btn" disabled={offset + 20 >= total} onClick={() => setOffset(offset + 20)}>Далее</button>
            </div>
          )}
        </>
      )}

      {tab === 'installed' && (
        <>
          <div className="row wrap">
            <button className="btn" onClick={async () => { const r = await run(() => api.content.addLocal(pid, kind)); if (r && r.length) { toast(`Добавлено: ${r.length}`, 'ok'); loadInstalled(); } }}><Icon name="upload" />Добавить {kind === 'mod' ? '.jar' : 'ZIP'}</button>
            <button className="btn" onClick={checkUpdates}><Icon name="refresh" />Проверить обновления</button>
            {Object.keys(updates).length > 0 && <button className="btn primary" onClick={async () => { for (const f of Object.keys(updates)) await updateOne(f); }}>Обновить всё ({Object.keys(updates).length})</button>}
            <button className="btn" onClick={() => api.openFolder(pid)}><Icon name="folder" />Папка</button>
          </div>
          <div className="col">
            {!installed.length && <div className="card empty">Пока ничего не установлено</div>}
            {installed.map((m) => (
              <div key={m.file} className="card item" style={{ opacity: m.enabled ? 1 : .55 }}>
                <div className="icon"><Icon name={meta.icon} size={22} /></div>
                <div className="grow"><h4 className="ellipsis">{m.name}</h4><span className="dim small">{m.file} · {fmtSize(m.size)}{m.version ? ' · v' + m.version : ''}</span></div>
                {updates[m.file] && <button className="btn sm primary" disabled={busy[m.file]} onClick={() => updateOne(m.file)}>{busy[m.file] ? <span className="spinner" /> : <Icon name="refresh" size={14} />}→ {updates[m.file].latest}</button>}
                {kind !== 'shader' && <label className="row small dim" style={{ gap: 8 }}>{m.enabled ? 'Вкл' : 'Выкл'}<Toggle on={m.enabled} onChange={async () => { await run(() => api.content.toggle(pid, kind, m.file)); loadInstalled(); }} /></label>}
                <button className="btn sm icon danger" onClick={async () => { await run(() => api.content.remove(pid, kind, m.file), 'Удалено'); loadInstalled(); }}><Icon name="trash" size={15} /></button>
              </div>
            ))}
          </div>
        </>
      )}
      {detail && <Detail hit={detail} kind={kind} profile={selected} installedNames={names} onClose={() => setDetail(null)} onInstall={(h) => { install(h); setDetail(null); }} />}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../main.jsx';
import { api, LOADER_NAMES } from '../api.js';
import { Icon, Modal, useAsync, Toggle, useToast } from '../ui.jsx';

const TYPES = [['release', 'Релизы'], ['snapshot', 'Снапшоты'], ['old', 'Старые (beta/alpha)']];
const LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge', 'optifine', 'forge-optifine'];
const isOpti = (l) => l === 'optifine' || l === 'forge-optifine';

function ProfileEditor({ profile, onClose, onSaved }) {
  const run = useAsync();
  const [all, setAll] = useState(null);
  const [type, setType] = useState('release');
  const [q, setQ] = useState('');
  const [f, setF] = useState(() => profile || { name: 'Новая сборка', mc: '', loader: 'vanilla', loaderVersion: '', ram: 0, optimized: true });
  const [lv, setLv] = useState([]);
  const [lvLoading, setLvLoading] = useState(false);
  const [only, setOnly] = useState(true);
  const [supported, setSupported] = useState(null);
  const [ofErr, setOfErr] = useState('');

  useEffect(() => { api.versions.list().then((r) => { setAll(r); if (!f.mc) setF((x) => ({ ...x, mc: r.latest.release })); }).catch(() => setAll({ versions: [], latest: {} })); }, []);
  useEffect(() => {
    setSupported(null);
    if (f.loader === 'vanilla' || f.loader === 'optifine') return;
    let alive = true;
    api.versions.supportedMc(f.loader).then((r) => alive && setSupported(r ? new Set(r) : null)).catch(() => {});
    return () => { alive = false; };
  }, [f.loader]);
  useEffect(() => {
    if (f.loader === 'vanilla' || f.loader === 'optifine' || !f.mc) { setLv([]); return; }
    setLvLoading(true);
    api.versions.loaderVersions(f.loader, f.mc).then(setLv).catch(() => setLv([])).finally(() => setLvLoading(false));
  }, [f.loader, f.mc]);

  const list = useMemo(() => (all ? all.versions : []).filter((v) => (type === 'old' ? v.type.startsWith('old') : v.type === type) && v.id.toLowerCase().includes(q.toLowerCase()) && (!only || !supported || supported.has(v.id))), [all, type, q, only, supported]);
  const save = async () => {
    if (!f.mc) return;
    const r = await run(() => profile ? api.profiles.update(profile.id, f) : api.profiles.create(f), profile ? 'Сборка обновлена' : 'Сборка создана');
    if (r) { onSaved(r); onClose(); }
  };
  const loaderBad = f.loader !== 'vanilla' && f.loader !== 'optifine' && !lvLoading && !lv.length;
  const pickOpti = async () => {
    setOfErr('');
    try {
      const r = await api.optifine.import();
      if (r && !r.canceled) setF((x) => ({ ...x, optifineJar: r.path, optifineName: r.file, mc: r.mc, loaderVersion: '' }));
    } catch (e) { setOfErr(e.message); }
  };
  const optiMismatch = isOpti(f.loader) && f.optifineName && !f.optifineName.includes('_' + f.mc + '_');
  const optiMissing = isOpti(f.loader) && !f.optifineJar;

  return (
    <Modal title={profile ? 'Настройки сборки' : 'Новая сборка'} onClose={onClose} wide>
      <div className="grid g2">
        <div className="col">
          <div className="field"><label>Название</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="field"><label>Загрузчик</label>
            <div className="row wrap">{LOADERS.map((l) => <button key={l} className={'chip' + (f.loader === l ? ' on' : '')} onClick={() => setF({ ...f, loader: l, loaderVersion: '' })}>{LOADER_NAMES[l]}</button>)}</div>
          </div>
          {isOpti(f.loader) && (
            <div className="field"><label>Установщик OptiFine</label>
              <div className="row"><button className="btn" onClick={pickOpti}><Icon name="folder" size={14} />Выбрать файл…</button><span className="small dim ellipsis">{f.optifineName || (f.optifineJar ? f.optifineJar.split(/[\\/]/).pop() : 'не выбран')}</span></div>
              <span className="small dim" style={{ lineHeight: 1.5 }}>Скачайте OptiFine_…jar с optifine.net/downloads (для вашей версии Minecraft) и выберите файл. {f.loader === 'forge-optifine' ? 'Лаунчер сам положит его в mods вместе с Forge.' : 'При первом запуске откроется официальный установщик: нажмите в нём Install.'}</span>
              {ofErr && <span className="badge bad" style={{ whiteSpace: 'normal' }}>{ofErr}</span>}
              {optiMismatch && <span className="badge warn" style={{ whiteSpace: 'normal' }}>Выбранный файл не для Minecraft {f.mc}: выберите версию игры справа или другой файл</span>}
            </div>
          )}
          {f.loader !== 'vanilla' && f.loader !== 'optifine' && (
            <div className="field"><label>Версия загрузчика</label>
              <select className="select" value={f.loaderVersion} onChange={(e) => setF({ ...f, loaderVersion: e.target.value })} disabled={lvLoading}>
                <option value="">Авто (последняя стабильная)</option>
                {lv.map((v) => <option key={v.id} value={v.id}>{v.id}{v.stable ? '' : ' (нестабильная)'}</option>)}
              </select>
              {loaderBad && <span className="badge bad">{LOADER_NAMES[f.loader]} недоступен для {f.mc}</span>}
            </div>
          )}
          <div className="field"><label>Память: {f.ram ? f.ram + ' МБ' : 'как в общих настройках'}</label>
            <input type="range" min="0" max="16384" step="512" value={f.ram || 0} style={{ '--p': ((f.ram || 0) / 16384) * 100 + '%' }} onChange={(e) => setF({ ...f, ram: Number(e.target.value) })} /></div>
          <div className="row between"><span>Оптимизированные JVM-флаги</span><Toggle on={f.optimized !== false} onChange={(v) => setF({ ...f, optimized: v })} /></div>
        </div>
        <div className="col">
          <div className="field"><label>Версия Minecraft: <b style={{ color: 'var(--fg)' }}>{f.mc}</b></label>
            <div className="row wrap">{TYPES.map(([id, l]) => <button key={id} className={'chip' + (type === id ? ' on' : '')} onClick={() => setType(id)}>{l}</button>)}</div>
            <input className="input" placeholder="Поиск версии…" value={q} onChange={(e) => setQ(e.target.value)} />
            {supported && <label className="row small dim" style={{ gap: 8 }}>Только версии с {LOADER_NAMES[f.loader]} <Toggle on={only} onChange={setOnly} /></label>}
          </div>
          <div className="vlist">
            {!all && <div className="empty"><span className="spinner" /></div>}
            {list.slice(0, 200).map((v) => (
              <button key={v.id} className={'vitem' + (f.mc === v.id ? ' on' : '')} onClick={() => setF({ ...f, mc: v.id, loaderVersion: '' })}>
                <b>{v.id}</b>{v.releaseTime && <span className="dim small">{v.releaseTime.slice(0, 10)}</span>}
                {all.latest && all.latest.release === v.id && <span className="badge good">новейшая</span>}
              </button>
            ))}
            {all && !list.length && <div className="empty small">Ничего не найдено</div>}
          </div>
        </div>
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
        <button className="btn" onClick={onClose}>Отмена</button>
        <button className="btn primary" onClick={save} disabled={!f.mc || loaderBad || optiMissing}>{profile ? 'Сохранить' : 'Создать'}</button>
      </div>
    </Modal>
  );
}

export default function Versions() {
  const { profiles, selected, select, refresh, cfg } = useApp();
  const run = useAsync();
  const toast = useToast();
  const [edit, setEdit] = useState(null); // null | 'new' | profile
  const [rename, setRename] = useState(null);
  const [del, setDel] = useState(null);

  return (
    <div className="page">
      <div className="row between">
        <div className="page-title"><h1>Версии и сборки</h1><p>{profiles.length} шт.</p></div>
        <div className="row">
          <button className="btn" onClick={async () => { const r = await run(() => api.profiles.import()); if (r && !r.canceled) { toast('Сборка импортирована', 'ok'); refresh(); } }}><Icon name="download" />Импорт сборки</button>
          <button className="btn primary" onClick={() => setEdit('new')}><Icon name="plus" />Создать сборку</button>
        </div>
      </div>
      <div className="grid g3">
        {profiles.map((p) => (
          <div key={p.id} className={'card hover profile-card' + (selected && selected.id === p.id ? ' sel' : '')} onClick={() => select(p.id)}>
            <div className="row">
              <div className="ico">{p.name[0].toUpperCase()}</div>
              <div className="grow">
                {rename === p.id
                  ? <input className="input" autoFocus defaultValue={p.name} onClick={(e) => e.stopPropagation()}
                      onBlur={async (e) => { setRename(null); if (e.target.value.trim() && e.target.value !== p.name) { await run(() => api.profiles.update(p.id, { name: e.target.value.trim() })); refresh(); } }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { e.target.value = p.name; e.target.blur(); } }} />
                  : <b className="ellipsis" style={{ display: 'block', fontSize: 16 }}>{p.name}</b>}
                <span className="dim small">Minecraft {p.mc}</span>
              </div>
            </div>
            <div className="row wrap">
              <span className="badge accent">{LOADER_NAMES[p.loader]}{p.loaderVersion ? ' ' + p.loaderVersion : ''}</span>
              <span className="badge">{p.ram || cfg.ram} МБ</span>
              <span className={'badge ' + (p.versionId ? 'good' : 'warn')}>{p.versionId ? 'установлена' : 'не установлена'}</span>
            </div>
            <div className="row wrap" onClick={(e) => e.stopPropagation()}>
              <button className="btn sm" title="Запустить официальный установщик OptiFine" onClick={async () => { const r = await run(() => api.optifine.install(p.id, 'standalone'), 'Установщик OptiFine запущен'); if (r && r.note) window.alert(r.note); }}>OptiFine</button>
              {p.loader === 'forge' && <button className="btn sm" title="Добавить OptiFine JAR в папку mods этой Forge-сборки" onClick={async () => { const r = await run(() => api.optifine.install(p.id, 'forge'), 'OptiFine добавлен в папку mods'); if (r && r.note) window.alert(r.note); }}>Forge + OptiFine</button>}
              <button className="btn sm icon" title="Настройки" onClick={() => setEdit(p)}><Icon name="settings" size={15} /></button>
              <button className="btn sm icon" title="Переименовать" onClick={() => setRename(p.id)}><Icon name="edit" size={15} /></button>
              <button className="btn sm icon" title="Копировать" onClick={async () => { await run(() => api.profiles.copy(p.id), 'Сборка скопирована'); refresh(); }}><Icon name="copy" size={15} /></button>
              <button className="btn sm icon" title="Открыть папку" onClick={() => api.openFolder(p.id)}><Icon name="folder" size={15} /></button>
              <button className="btn sm icon" title="Экспорт настроек сборки" onClick={async () => { const r = await run(() => api.profiles.export(p.id)); if (r && !r.canceled) toast('Настройки сборки сохранены', 'ok'); }}><Icon name="upload" size={15} /></button>
              <div className="grow" />
              <button className="btn sm icon danger" title="Удалить" disabled={profiles.length < 2} onClick={() => setDel(p)}><Icon name="trash" size={15} /></button>
            </div>
          </div>
        ))}
        <button className="card hover profile-card" style={{ alignItems: 'center', justifyContent: 'center', minHeight: 170, borderStyle: 'dashed', color: 'var(--fg-dim)' }} onClick={() => setEdit('new')}>
          <Icon name="plus" size={28} /><b>Новая сборка</b>
        </button>
      </div>

      {edit && <ProfileEditor profile={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={(p) => { refresh(); if (edit === 'new') select(p.id); }} />}
      {del && (
        <Modal title="Удалить сборку?" onClose={() => setDel(null)}>
          <p className="dim">«{del.name}» и все её файлы (моды, миры, настройки) будут удалены без возможности восстановления.</p>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
            <button className="btn" onClick={() => setDel(null)}>Отмена</button>
            <button className="btn danger" onClick={async () => { const id = del.id; setDel(null); await run(() => api.profiles.delete(id), 'Сборка удалена'); if (selected && selected.id === id) await select(null); refresh(); }}>Удалить</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

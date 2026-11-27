import { useEffect, useState } from 'react';
import { useApp } from '../main.jsx';
import { api, modLoader } from '../api.js';
import { Icon, Slider, Toggle, Spark, useAsync, usePoll, useToast } from '../ui.jsx';

const AIKAR = '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1';

function Meter({ label, icon, value, unit, data, max, sub, color }) {
  return (
    <div className="card meter">
      <div className="top"><span className="dim small row" style={{ gap: 6 }}><Icon name={icon} size={14} />{label}</span><b>{value == null ? '—' : value}<span className="dim small"> {value == null ? '' : unit}</span></b></div>
      <Spark data={data} max={max} color={color} />
      <span className="dim small">{sub}</span>
    </div>
  );
}

export default function Performance() {
  const { cfg, setCfg, selected, game } = useApp();
  const run = useAsync();
  const toast = useToast();
  const [sys, setSys] = useState({ totalMb: 8192, recommendedMb: 4096, maxMb: 7168 });
  const [javas, setJavas] = useState(null);
  const [ram, setRam] = useState(cfg.ram);
  const [jvm, setJvm] = useState(cfg.jvmArgs || '');
  const [hist, setHist] = useState({ cpu: [], ram: [], temp: [], game: [] });
  const [snap, setSnap] = useState(null);
  const [opt, setOpt] = useState([]);
  const [busy, setBusy] = useState({});
  const [installed, setInstalled] = useState([]);

  useEffect(() => { api.system.ram().then(setSys); api.content.optimizationMods().then(setOpt); scan(); }, []);
  const scan = async () => { setJavas(null); setJavas((await run(() => api.java.find())) || []); };
  const loadInstalled = async () => { if (selected) setInstalled((await run(() => api.content.installed(selected.id, 'mod'))) || []); };
  useEffect(() => { loadInstalled(); }, [selected && selected.id]);

  usePoll(async () => {
    const s = await api.system.snapshot().catch(() => null);
    if (!s) return;
    setSnap(s);
    const push = (a, v) => [...a.slice(-39), v == null ? 0 : v];
    setHist((h) => ({ cpu: push(h.cpu, s.cpu), ram: push(h.ram, Math.round((s.ramUsedMb / s.ramTotalMb) * 100)), temp: push(h.temp, s.temp), game: push(h.game, s.gameRssMb) }));
  }, 2000, []);

  const installOpt = async (m) => {
    if (!selected) return;
    setBusy((b) => ({ ...b, [m.slug]: true }));
    await run(() => api.content.install({ profileId: selected.id, kind: 'mod', projectId: m.slug, mc: selected.mc, loader: modLoader(selected.loader), title: m.title }), `${m.title} установлен`);
    setBusy((b) => ({ ...b, [m.slug]: false }));
    loadInstalled();
  };
  const has = (m) => installed.some((i) => i.name.toLowerCase().replace(/[^a-z]/g, '').includes(m.title.toLowerCase().replace(/[^a-z]/g, '')));
  const pct = ((ram - 1024) / Math.max(1, sys.maxMb - 1024)) * 100;
  const warn = ram > sys.maxMb * 0.8 ? 'Слишком много: системе и другим программам может не хватить памяти' : ram < 2048 ? 'Для современных версий и модов обычно нужно от 3–4 ГБ' : '';

  return (
    <div className="page">
      <div className="page-title"><h1>Оптимизация</h1><p>Память, Java, параметры запуска и мониторинг</p></div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <Meter label="CPU" icon="cpu" value={snap && snap.cpu} unit="%" data={hist.cpu} max={100} sub={snap ? `${snap.cores} потоков` : ''} />
        <Meter label="ОЗУ системы" icon="layers" value={snap && Math.round((snap.ramUsedMb / snap.ramTotalMb) * 100)} unit="%" data={hist.ram} max={100} sub={snap ? `${(snap.ramUsedMb / 1024).toFixed(1)} / ${(snap.ramTotalMb / 1024).toFixed(1)} ГБ` : ''} color="var(--good)" />
        <Meter label="Температура" icon="thermo" value={snap && snap.temp} unit="°C" data={hist.temp} max={100} sub={snap && snap.temp == null ? 'Недоступно в этой системе' : 'CPU (системные датчики)'} color="var(--warn)" />
        <Meter label="Игра: память / FPS" icon="zap" value={snap && snap.gameRssMb} unit="МБ" data={hist.game} max={Math.max(2048, ram)} sub={game.running ? 'FPS нужен мод-репортёр (в планах)' : 'Игра не запущена'} color="var(--accent-2)" />
      </div>

      <div className="grid g2">
        <section className="card col" style={{ gap: 16 }}>
          <h3>Память и потоки</h3>
          <div className="field"><div className="row between"><label>Оперативная память</label><b>{(ram / 1024).toFixed(1)} ГБ</b></div>
            <Slider value={ram} min={1024} max={sys.maxMb} step={256} onChange={setRam} onCommit={(v) => setCfg({ ram: v })} />
            <div className="row between small dim"><span>1 ГБ</span><button className="chip" onClick={() => { setRam(sys.recommendedMb); setCfg({ ram: sys.recommendedMb }); }}>Рекомендуется: {(sys.recommendedMb / 1024).toFixed(1)} ГБ</button><span>{(sys.maxMb / 1024).toFixed(0)} ГБ</span></div>
            {warn && <span className="badge warn" style={{ alignSelf: 'flex-start' }}>{warn}</span>}
          </div>
          <div className="field"><div className="row between"><label>Потоки процессора (GC)</label><b>{cfg.threads || 'авто'}</b></div>
            <Slider value={cfg.threads || 0} min={0} max={snap ? snap.cores : 8} onChange={(v) => setCfg({ threads: v })} />
            <span className="dim small">0 — решает Java. Ограничивает число потоков сборщика мусора и процессоров, видимых JVM.</span></div>
          <div className="row between"><div><b>Оптимизированные параметры запуска</b><div className="dim small">G1GC-профиль, меньше «фризов» из-за сборки мусора</div></div><Toggle on={cfg.optimized} onChange={(v) => setCfg({ optimized: v })} /></div>
        </section>

        <section className="card col" style={{ gap: 14 }}>
          <div className="row between"><h3 style={{ margin: 0 }}>Java</h3><button className="btn sm" onClick={scan}><Icon name="refresh" size={14} />Найти заново</button></div>
          {javas === null && <div className="skeleton" style={{ height: 90 }} />}
          {javas && !javas.length && <div className="empty small">Java не найдена. Установите JDK 21 (для 1.20.5+), 17 (1.18–1.20.4) или 8 (до 1.16) — например, Temurin с adoptium.net.</div>}
          <div className="col" style={{ gap: 6 }}>
            <button className={'vitem' + (!cfg.javaPath ? ' on' : '')} style={{ borderRadius: 10, border: '1px solid var(--line)' }} onClick={() => setCfg({ javaPath: '' })}><span><b>Автоматически</b><div className="dim small">Подобрать под версию Minecraft</div></span>{!cfg.javaPath && <Icon name="check" />}</button>
            {(javas || []).map((j) => (
              <button key={j.path} className={'vitem' + (cfg.javaPath === j.path ? ' on' : '')} style={{ borderRadius: 10, border: '1px solid var(--line)' }} onClick={() => setCfg({ javaPath: j.path })}>
                <span style={{ minWidth: 0 }}><b>Java {j.major}</b> <span className="dim small">({j.version})</span><div className="dim small mono ellipsis" style={{ maxWidth: 380 }}>{j.path}</div></span>{cfg.javaPath === j.path && <Icon name="check" />}
              </button>
            ))}
          </div>
          <div className="field"><label>Свои JVM-аргументы</label>
            <textarea className="input mono" placeholder="-XX:+UseZGC -Dfoo=bar" value={jvm} onChange={(e) => setJvm(e.target.value)} onBlur={() => jvm !== cfg.jvmArgs && setCfg({ jvmArgs: jvm })} /></div>
        </section>
      </div>

      <section className="card col">
        <h3>Моды для производительности {selected && <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· {selected.name} ({selected.mc}, {modLoader(selected.loader)})</span>}</h3>
        {selected && modLoader(selected.loader) === 'vanilla' && <span className="badge warn" style={{ alignSelf: 'flex-start' }}>Для установки модов смените загрузчик сборки на Fabric, Quilt, Forge или NeoForge</span>}
        <div className="grid g3">
          {opt.map((m) => {
            const ok = selected && m.loaders.includes(modLoader(selected.loader));
            const done = has(m);
            return (
              <div key={m.slug} className="card hover col" style={{ gap: 8, background: 'var(--glass-2)', boxShadow: 'none' }}>
                <div className="row between"><b>{m.title}</b>{done ? <span className="badge good">установлен</span> : !ok && <span className="badge">нет для {selected ? modLoader(selected.loader) : '—'}</span>}</div>
                <span className="dim small" style={{ flex: 1 }}>{m.desc}</span>
                <button className="btn sm" disabled={!ok || done || busy[m.slug]} onClick={() => installOpt(m)}>{busy[m.slug] ? <span className="spinner" /> : <Icon name={done ? 'check' : 'download'} size={14} />}{done ? 'Готово' : 'Установить'}</button>
              </div>
            );
          })}
        </div>
        <div className="row"><button className="btn primary" disabled={!selected || modLoader(selected.loader) === 'vanilla' || modLoader(selected.loader) === 'forge' && false} onClick={async () => { for (const m of opt.filter((x) => selected && x.loaders.includes(modLoader(selected.loader)) && !has(x) && x.slug !== 'iris')) await installOpt(m); }}><Icon name="zap" />Установить всё рекомендованное</button></div>
      </section>

      <section className="card col">
        <h3>Применяемые параметры запуска</h3>
        <div className="code">-Xms1024M -Xmx{ram}M {cfg.optimized ? AIKAR : '(оптимизация выключена)'} {cfg.threads ? `-XX:ActiveProcessorCount=${cfg.threads} -XX:ParallelGCThreads=${cfg.threads} ` : ''}{jvm}</div>
      </section>

      {game.logs.length > 0 && (
        <section className="card col"><div className="row between"><h3 style={{ margin: 0 }}>Лог игры</h3><button className="btn sm" onClick={() => navigator.clipboard.writeText(game.logs.join('')).catch(() => {})}><Icon name="copy" size={14} />Копировать лог</button></div><div className="code" style={{ maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{game.logs.join('')}</div></section>
      )}
    </div>
  );
}

import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';

const P = {
  play: 'M8 5v14l11-7z', home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5', user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  puzzle: 'M10 4a2 2 0 114 0v2h4v4h-2a2 2 0 100 4h2v4h-4v-2a2 2 0 10-4 0v2H6v-4h2a2 2 0 100-4H6V6h4V4z', sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9.5h.01', zap: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z', palette: 'M12 3a9 9 0 100 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a3 3 0 003-3c0-5-4-11-8-11zM7.5 11h.01M10 7h.01M15 7h.01',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5', download: 'M12 3v12M7 11l5 5 5-5M5 21h14', trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', copy: 'M9 9h11v11H9zM5 15V4h11',
  edit: 'M4 20h4L19 9l-4-4L4 16v4z', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', min: 'M5 12h14', max: 'M5 5h14v14H5z', folder: 'M3 6h6l2 2h10v11H3z',
  refresh: 'M20 11a8 8 0 10-2 6M20 4v7h-7', check: 'M5 12l5 5 9-10', cpu: 'M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4', clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  stop: 'M6 6h12v12H6z', upload: 'M12 16V4M7 8l5-5 5 5M5 20h14', globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-4-2 1-2-1V5h-4v2l-2 1-2-1-2 4 2 1v2l-2 1 2 4 2-1 2 1v2h4v-2l2-1 2 1 2-4-2-1z',
  power: 'M12 3v9M6.3 6.3a8 8 0 1011.4 0', thermo: 'M10 14V5a2 2 0 114 0v9a4 4 0 11-4 0z', moon: 'M20 14A8 8 0 0110 4a8 8 0 1010 10z', power2: '',
};

export function Icon({ name, size = 18, stroke = 2 }) {
  const fill = name === 'play' || name === 'stop';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] || ''} />
    </svg>
  );
}

export function Toggle({ on, onChange }) {
  return <button type="button" role="switch" aria-checked={on} className={'toggle' + (on ? ' on' : '')} onClick={() => onChange(!on)} />;
}

export function Slider({ value, min, max, step = 1, onChange, onCommit }) {
  const p = ((value - min) / (max - min)) * 100;
  return <input type="range" min={min} max={max} step={step} value={value} style={{ '--p': p + '%' }}
    onChange={(e) => onChange(Number(e.target.value))} onPointerUp={() => onCommit && onCommit(value)} onKeyUp={() => onCommit && onCommit(value)} />;
}

export function Modal({ title, onClose, children, wide, locked }) {
  useEffect(() => {
    if (locked) return undefined;
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose, locked]);
  return (
    <div className="overlay" onMouseDown={(e) => !locked && e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true">
        <div className="row between"><h2>{title}</h2>{!locked && <button className="btn icon" onClick={onClose} aria-label="Закрыть"><Icon name="x" /></button>}</div>
        {children}
      </div>
    </div>
  );
}

export function Spark({ data, max = 100, color = 'var(--accent)' }) {
  const w = 200, h = 54;
  const pts = data.length ? data : [0];
  const step = w / Math.max(1, 39);
  const y = (v) => h - 3 - (Math.min(v, max) / max) * (h - 8);
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${(i + (40 - pts.length)) * step},${y(v)}`).join(' ');
  const area = `${d} L${w},${h} L${(40 - pts.length) * step},${h} Z`;
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <path d={area} fill={color} opacity=".16" />
      <path d={d} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [list, setList] = useState([]);
  const push = useCallback((text, kind = '') => {
    const id = Math.random();
    setList((l) => [...l, { id, text, kind }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), kind === 'err' ? 7000 : 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">{list.map((t) => <div key={t.id} className={'toast ' + t.kind}>{t.text}</div>)}</div>
    </ToastCtx.Provider>
  );
}

// Хук для вызовов API с тостом ошибки
export function useAsync() {
  const toast = useToast();
  return useCallback(async (fn, okMsg) => {
    try { const r = await fn(); if (okMsg) toast(okMsg, 'ok'); return r; }
    catch (e) { toast(e.message || String(e), 'err'); return undefined; }
  }, [toast]);
}

export function useDebounced(value, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export function usePoll(fn, ms, deps = []) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let alive = true;
    const tick = () => alive && ref.current();
    tick();
    const t = setInterval(tick, ms);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

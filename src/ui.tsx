import { useEffect, useRef, type ReactNode } from 'react';
import type { Light } from './logic';

/** Blaue Futtertonne mit Füllstand und Zielmarke */
export function Drum({ level, target, size = 46 }: { level: number | null; target: number; size?: number }) {
  const top = 13, h = 62, y = (p: number) => top + h * (1 - p / 100);
  return (
    <svg className="drum" width={size} height={size * 1.6} viewBox="0 0 50 80" aria-hidden="true">
      <rect x="5" y="9" width="40" height="69" rx="6" className="d-body" />
      <rect x="9" y={top} width="32" height={h} rx="3" className="d-in" />
      {level !== null && level > 0 && <rect x="9" y={y(level)} width="32" height={h * level / 100} rx="2" className="d-feed" />}
      {level === null && <text x="25" y="53" textAnchor="middle" className="d-q">?</text>}
      {/* Bei 100 % läge die Zielmarke direkt unter dem Deckel */}
      {target < 100 && <path d={`M5 ${y(target)}h12M33 ${y(target)}h12`} className="d-mark" />}
      <rect x="2" y="2" width="46" height="9" rx="3" className="d-lid" />
    </svg>
  );
}
export const Status = ({ light, children }: { light: Light; children: ReactNode }) => <span className={'status ' + light}>{children}</span>;

export function Slider({ label, value, min = 0, onChange, liters, target, hint }: {
  label: string; value: number | null; min?: number; onChange: (n: number) => void; liters: number; target?: number; hint?: string;
}) {
  const presets = [0, 25, 50, 75].filter(p => p >= min);
  return (
    <fieldset className="slider">
      <legend>{label}</legend>
      <output className={value === null ? 'unset' : ''}>{value === null ? 'Bitte einstellen' : <>{value} % {liters > 0 && <small>{Math.round(liters * value / 100)} Liter</small>}</>}</output>
      <div className="track">
        <input type="range" min={0} max={100} step={5} value={value ?? 0} aria-label={label} aria-valuetext={value === null ? 'nicht eingestellt' : value + ' Prozent'}
          className={value === null ? 'unset' : ''} style={{ '--p': (value ?? 0) + '%' } as object}
          onChange={e => onChange(Math.max(min, +e.target.value))} />
        {target !== undefined && <i style={{ left: `calc(20px + (100% - 40px) * ${target / 100})` }} />}
      </div>
      <div className="presets">
        {presets.map(p => <button type="button" key={p} aria-pressed={value === p} onClick={() => onChange(p)}>{p === 0 ? 'Leer' : p + ' %'}</button>)}
        {target !== undefined && target >= min && !presets.includes(target) && <button type="button" aria-pressed={value === target} onClick={() => onChange(target)}>Ziel {target} %</button>}
      </div>
      {hint && <p className="hint">{hint}</p>}
    </fieldset>
  );
}

export function Sheet({ title, children, onClose, close = 'Abbrechen' }: { title: string; close?: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === ref.current) onClose(); }}>
      <div className="sheet"><h2>{title}</h2>{children}<button className="plain" onClick={onClose}>{close}</button></div>
    </dialog>
  );
}

export const Head = ({ title, back, children }: { title: string; back?: () => void; children?: ReactNode }) => (
  <header>{back && <button className="back" onClick={back}><svg width="12" height="20" viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" strokeWidth="3" /></svg>Zurück</button>}<h1>{title}</h1>{children}</header>);

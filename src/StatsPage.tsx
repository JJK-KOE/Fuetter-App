import { useMemo, useState } from 'react';
import type { Ctx } from './App';
import { stockDays } from './feed';
import { saveExcel, workbook } from './excel';
import { dayKey, num } from './logic';
import { lastMonths, stats } from './stats';
import { Head, Status } from './ui';

const kg = (n: number) => `${num(n >= 100 ? Math.round(n) : Math.round(n * 10) / 10)} kg`, days = (n: number) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
type Bar = { key: string; name: string; value: number; text: string; note?: string; low?: boolean };
const Bars = ({ rows, label }: { rows: Bar[]; label: string }) => {
  const max = Math.max(...rows.map(r => r.value), 0);
  return <ul className="bars" aria-label={label}>{rows.map(r => <li key={r.key}><span>{r.name}</span><strong>{r.text}</strong>
    <i aria-hidden="true"><b style={{ width: max ? `${r.value / max * 100}%` : 0 }} /></i>{r.note && <small>{r.note}</small>}{r.low && <span className="wide"><Status light="red">Nachbestellen</Status></span>}</li>)}</ul>;
};

export function StatsPage({ data, now, demo, back, toast }: Ctx) {
  const [n, setN] = useState(3), [one, setOne] = useState(''), [busy, setBusy] = useState(false);
  const { p, s } = useMemo(() => { const p = lastMonths(n, now); return { p, s: stats(data, p, now) }; }, [data, n, dayKey(now)]);
  const pick = s.barrels.find(x => x.b.id === one), months = pick ? pick.months : s.months;
  const empty = s.barrels.filter(x => x.emptyDays || x.found).sort((a, b) => b.emptyDays - a.emptyDays || b.found - a.found);
  const stock = useMemo(() => stockDays(data, now), [data, dayKey(now)]), comp = (id: string) => data.config.components.find(c => c.id === id)?.name ?? id;
  const german = (d: Date) => d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const ending = stock.filter(x => x.kg !== null && x.days !== null).sort((a, b) => a.days! - b.days!), first = ending[0], lasting = stock.filter(x => x.kg !== null && x.days === null), open = stock.filter(x => x.kg === null && x.needed);
  const save = () => {
    if (demo) return toast('In der Vorschau gibt es keinen Download.');
    setBusy(true);
    saveExcel(workbook(data, s, p, now), `Futtertonnen ${dayKey(p.from)} bis ${dayKey(now)}.xlsx`).catch(() => toast('Die Excel-Datei ließ sich nicht erstellen. Versuch es noch einmal.')).finally(() => setBusy(false));
  };
  return (<><Head title="Auswertung" back={back} /><main>
    <h2 className="top">So lange reicht das Lager</h2>
    {first ? <><section className="lead"><strong>{first.days ? german(first.endsOn!) : 'Heute'}</strong><p>{first.days ? `geht ${comp(first.id)} als Erstes zu Ende.` : `${comp(first.id)} ist rechnerisch aufgebraucht.`}</p></section>
      <Bars label="Tage, die der Vorrat reicht" rows={ending.map(x => ({ key: x.id, name: comp(x.id), value: x.days!, text: x.days ? german(x.endsOn!) : 'aufgebraucht', note: `${kg(x.kg!)}${x.days ? `, reicht noch etwa ${days(x.days)}` : ''}`, low: x.days! < data.config.stockLead }))} /></>
      : <p>{lasting.length ? 'Der erfasste Vorrat geht im nächsten Jahr nicht zu Ende.' : 'Noch kein Bestand erfasst.'}</p>}
    {first && !!lasting.length && <p>Reicht länger als ein Jahr oder wird nicht gebraucht: {lasting.map(x => comp(x.id)).join(', ')}.</p>}
    {!!open.length && <p>Noch nicht erfasst: {open.map(x => comp(x.id)).join(', ')}. Trag den Bestand unter „Futter“ ein.</p>}
    <p className="hint">Geschätzt aus dem Verbrauch aller Tonnen und dem Futterplan.{!data.config.baseFrom && ' Solange der Tag der Umstellung fehlt, rechnet die App weiter mit dem bisherigen Futter.'}</p>
    <h2>Rückblick</h2>
    <div className="seg" role="group" aria-label="Zeitraum">{[[1, 'Dieser Monat'], [3, '3 Monate'], [12, '12 Monate']].map(([v, t]) => <button key={v} aria-pressed={n === v} onClick={() => setN(v as number)}>{t}</button>)}</div>
    {!s.fills ? <p className="empty">In diesem Zeitraum gibt es noch keine Befüllungen.</p> : <>
      <section className="lead"><strong>{days(s.emptyDays)}</strong><p>{s.emptyDays || s.found ? `standen Tonnen leer, geschätzt. ${s.found === 1 ? 'Einmal wurde' : `${s.found}-mal wurde`} eine Tonne leer angetroffen.` : 'leer: In diesem Zeitraum wurde keine Tonne leer gemeldet.'}</p></section>
      {!!empty.length && <><h2>Leere Tonnen</h2><Bars label="Leere Tage je Tonne" rows={empty.map(x => ({ key: x.b.id, name: x.b.name, value: x.emptyDays, text: days(x.emptyDays), note: x.found ? `${x.found}-mal leer angetroffen` : undefined }))} />
        <p className="hint">Seit wann eine Tonne leer war, schätzt die App aus dem Verbrauch.</p></>}
      <h2>Eingefülltes Futter</h2>
      <p>{kg(s.kg)} in {s.fills} {s.fills === 1 ? 'Befüllung' : 'Befüllungen'}</p>
      {n > 1 && <><label>Je Monat<select value={pick ? one : ''} onChange={e => setOne(e.target.value)}><option value="">Alle Tonnen</option>{s.barrels.map(x => <option key={x.b.id} value={x.b.id}>{x.b.name}</option>)}</select></label>
        <Bars label="Futter je Monat" rows={p.months.map((m, i) => ({ key: String(+m), name: m.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }), value: months[i], text: kg(months[i]) }))} /></>}
      <h2>Je Tonne</h2>
      <Bars label="Futter je Tonne" rows={[...s.barrels].sort((a, b) => b.kg - a.kg).map(x => ({ key: x.b.id, name: x.b.name, value: x.kg, text: kg(x.kg), note: `${x.fills} ${x.fills === 1 ? 'Befüllung' : 'Befüllungen'}${x.b.active ? '' : ', stillgelegt'}` }))} />
      <h2>Je Jäger</h2>
      <Bars label="Befüllungen je Jäger" rows={[...s.hunters].sort((a, b) => b.fills - a.fills).map(h => ({ key: h.id, name: h.name, value: h.fills, text: `${h.fills} ${h.fills === 1 ? 'Befüllung' : 'Befüllungen'}`, note: [h.kg && kg(h.kg), h.levels && `${h.levels}-mal Füllstand gemeldet`].filter(Boolean).join(', ') || undefined }))} />
      <button className="main" disabled={busy} onClick={save}>{busy ? 'Einen Moment' : 'Als Excel-Datei speichern'}</button>
      <p className="hint">Enthält alle Einträge, Tonnen, Jäger, Lagerbewegungen und den Handlungsbedarf dieses Zeitraums.</p></>}
  </main></>);
}

import { useState } from 'react';
import { MONTHS, type Ctx } from './App';
import { barrelFeed, baseFeeds, density, feedName, feedOn, lastChange, nextChange, oldFeedOn, partsFor, stockDays } from './feed';
import { daysBetween, kgFor, num, parseNum, startOfDay } from './logic';
import { newId, type Config, type Feed, type Phase } from './types';
import { Head, Sheet, Status } from './ui';

const date = (d: Date) => d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const r1 = (n: number) => num(Math.round(n * 10) / 10);

export function FeedPage({ data, me, admin, now, rows, save }: Ctx) {
  const c = data.config, oldPct = 100 - c.transitionPct;
  const current = rows.map(r => ({ ...r, base: barrelFeed(r.b, data.entries, c) })), count = new Map<string, number>();
  current.forEach(r => { const f = feedOn(now, r.base, c); count.set(f, (count.get(f) ?? 0) + 1); });
  const inUse = [...count].sort((a, b) => b[1] - a[1]), bases = baseFeeds(c).filter(f => current.some(r => r.base === f.id || r.b.change?.feedId === f.id));
  // Geplante Umstellungen, zusammengefasst nach neuem Futter und Stichtag
  const swaps = [...current.filter(r => r.b.change).reduce((m, r) => { const k = r.b.change!.by + r.b.change!.feedId; m.set(k, [...(m.get(k) ?? []), r]); return m; }, new Map<string, typeof current>())].sort().map(([, l]) => l);
  const [feedId, setFeed] = useState(inUse[0]?.[0] ?? c.feeds[0].id), [mix, setMix] = useState(true), [text, setText] = useState('');
  const from = baseFeeds(c).find(f => feedOn(now, f.id, c) === feedId), old = from ? oldFeedOn(now, from.id, c) : null;
  const [sheet, setSheet] = useState<string | null>(null), [kind, setKind] = useState<'in' | 'count'>('in'), [amount, setAmount] = useState('');
  const comp = (id: string) => c.components.find(x => x.id === id)?.name ?? id;
  const oldId = mix ? old : null, kg = parseNum(text), parts = kg && kg > 0 ? Object.entries(partsFor(kg, feedId, oldId, oldPct, c)) : [];
  const due = current.filter(r => !r.b.change && r.f.light !== 'green' && r.f.levelNow !== null && feedOn(now, r.base, c) === feedId);
  const dueKg = due.reduce((n, { b, f }) => n + kgFor(b.liters, f.levelNow!, b.targetPct, density(feedId, oldId, oldPct, c)), 0);
  const stock = stockDays(data, now), moves = data.stock.filter(s => !s.voidedBy).sort((x, y) => +y.at - +x.at).slice(0, 8), val = parseNum(amount);
  const open = (id: string) => { setSheet(id); setKind(stock.find(s => s.id === id)?.kg === null ? 'count' : 'in'); setAmount(''); };
  return (<><Head title="Futter">{!!inUse.length && <p>{inUse.map(([f, n]) => `${n} ${n === 1 ? 'Tonne' : 'Tonnen'} ${feedName(f, c)}`).join(', ')}</p>}</Head><main>
    {bases.map(f => { const o = oldFeedOn(now, f.id, c), since = lastChange(now, f.id, c), next = nextChange(now, f.id, c);
      return o ? <aside key={f.id}><p><strong>Futterwechsel.</strong> Bis {date(new Date(since!.date.getFullYear(), since!.date.getMonth(), since!.date.getDate() + c.transitionDays - 1))} {num(oldPct)} % {feedName(o, c)} in {feedName(feedOn(now, f.id, c), c)} untermischen.</p></aside>
        : next && daysBetween(now, next.date) <= 30 ? <aside key={f.id}><p><strong>Ab {date(next.date)}</strong> gibt es {feedName(next.to, c)} statt {feedName(feedOn(now, f.id, c), c)}.</p></aside> : null; })}
    {swaps.map(l => { const ch = l[0].b.change!, day = startOfDay(ch.by), to = feedOn(day, ch.feedId, c), need = l.reduce((n, r) => n + kgFor(r.b.liters, 0, r.b.targetPct, density(to, null, 0, c)), 0);
      return <aside key={ch.by + ch.feedId}><p><strong>Umstellung bis {date(day)}:</strong> {l.map(r => r.b.name).join(', ')}. Dafür braucht ihr etwa {r1(need)} kg {feedName(to, c)}.</p></aside>; })}
    <h2>Mischrechner</h2>
    <label>Futter<select value={feedId} onChange={e => setFeed(e.target.value)}>{c.feeds.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    {old && <label className="check"><input type="checkbox" checked={mix} onChange={e => setMix(e.target.checked)} />{num(oldPct)} % {feedName(old, c)} untermischen</label>}
    <label>Gesamtmenge in kg<input inputMode="decimal" value={text} placeholder="zum Beispiel 50" onChange={e => setText(e.target.value)} /></label>
    {dueKg > 0 && <button className="second" onClick={() => setText(r1(dueKg))}>{due.length === 1 ? 'Für die fällige Tonne' : `Für ${due.length} fällige Tonnen`}: {r1(dueKg)} kg</button>}
    {!!parts.length && <ul className="mix" aria-live="polite">{parts.map(([k, v]) => <li key={k}><span>{comp(k)}</span><strong>{r1(v)} kg</strong></li>)}</ul>}
    <h2>Futterlager</h2>
    <ul className="log">{stock.map(s => <li key={s.id}><div><strong>{comp(s.id)}{s.kg !== null && `: ${r1(s.kg)} kg`}</strong>
      {s.kg === null ? <small>{s.soon ? 'Wird gerade gebraucht, aber noch nicht erfasst' : 'Noch nicht erfasst'}</small>
        : s.days !== null && s.days < c.stockLead ? <Status light="red">{s.days ? `Leer etwa am ${date(s.endsOn!)}` : 'Aufgebraucht'}</Status>
        : <small>{s.days !== null ? `Leer etwa am ${date(s.endsOn!)}, in ${s.days} Tagen` : s.needed ? 'Reicht länger als ein Jahr' : 'Wird im nächsten Jahr nicht gebraucht'}</small>}
      {s.since && daysBetween(s.since, now) > 380 && <small>Bitte neu zählen, die letzte Zählung ist über ein Jahr her.</small>}</div>
      <button className="plain" onClick={() => open(s.id)}>Eintragen</button></li>)}</ul>
    <p className="hint">Beim Befüllen wird der Bestand automatisch abgezogen.</p>
    {!!moves.length && <><h2>Letzte Lagerbewegungen</h2><ul className="log">{moves.map(s => <li key={s.id}><div><strong>{s.kind === 'in' ? `${r1(s.kg)} kg ${comp(s.componentId)} geliefert` : `${comp(s.componentId)} gezählt: ${r1(s.kg)} kg`}</strong><small>{date(s.at)}, {data.members.find(m => m.id === s.memberId)?.name ?? 'Unbekannt'}</small></div>
      {(admin || s.memberId === me.id) && <button className="plain" onClick={() => save([{ type: 'update', col: 'stock', id: s.id, data: { voidedBy: me.id } }], 'Eintrag gelöscht.')}>Löschen</button>}</li>)}</ul></>}
    {sheet && <Sheet title={comp(sheet)} onClose={() => setSheet(null)}>
      <div className="seg"><button aria-pressed={kind === 'in'} onClick={() => setKind('in')}>Lieferung</button><button aria-pressed={kind === 'count'} onClick={() => setKind('count')}>Gezählt</button></div>
      <label>{kind === 'in' ? 'So viel kam dazu, in kg' : 'So viel ist jetzt da, in kg'}<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <button className="main" disabled={val === null || val < 0 || val > 100_000 || (kind === 'in' && !val)} onClick={() => { save([{ type: 'set', col: 'stock', id: newId(), data: { componentId: sheet, memberId: me.id, at: new Date(), kind, kg: val, voidedBy: null } }], 'Bestand gespeichert.'); setSheet(null); }}>Bestand speichern</button></Sheet>}
  </main></>);
}

const DayPick = ({ label, v, set }: { label: string; v: string; set: (s: string) => void }) => {
  const [m, d] = v.split('-').map(Number), max = new Date(2028, m, 0).getDate(), out = (m: number, d: number) => set(`${String(m).padStart(2, '0')}-${String(Math.min(d, new Date(2028, m, 0).getDate())).padStart(2, '0')}`);
  return <div className="md"><label>{label}<select aria-label={label + ', Tag'} value={d} onChange={e => out(m, +e.target.value)}>{Array.from({ length: max }, (_, i) => <option key={i} value={i + 1}>{i + 1}.</option>)}</select></label>
    <label>Monat<select aria-label={label + ', Monat'} value={m} onChange={e => out(+e.target.value, d)}>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select></label></div>;
};

type Draft = { id: string; name: string; kg: string; mix: { ref: string; pct: string }[] };
export function FeedPlan({ data, back, save }: Ctx) {
  const c = data.config;
  const [phases, setPhases] = useState<Phase[]>(c.phases), [days, setDays] = useState(num(c.transitionDays)), [pct, setPct] = useState(num(c.transitionPct)), [lead, setLead] = useState(num(c.stockLead));
  const [comps, setComps] = useState(c.components), [feeds, setFeeds] = useState<Draft[]>(c.feeds.map(f => ({ id: f.id, name: f.name, kg: num(f.kgPerLiter), mix: (f.mix ?? []).map(p => ({ ref: p.ref, pct: num(p.pct) })) })));
  const edit = (i: number, x: Partial<Draft>) => setFeeds(feeds.map((f, j) => (j === i ? { ...f, ...x } : f)));
  const sum = (f: Draft) => f.mix.reduce((n, p) => n + (parseNum(p.pct) ?? 0), 0);
  const int = (s: string, a: number, b: number) => { const n = parseNum(s); return n !== null && n >= a && n <= b ? n : null; };
  const built: Feed[] = feeds.map(f => ({ id: f.id, name: f.name.trim(), kgPerLiter: int(f.kg, 0.05, 3) ?? 0, mix: f.mix.map(p => ({ ref: p.ref, pct: parseNum(p.pct) ?? 0 })) }));
  const d = int(days, 0, 60), p = int(pct, 1, 99), l = int(lead, 1, 90);
  const loop = (id: string, seen: string[] = []): boolean => seen.includes(id) || !!built.find(f => f.id === id)?.mix?.some(x => loop(x.ref, [...seen, id]));
  const problem = built.some(f => !f.name) || comps.some(x => !x.name.trim()) ? 'Jedes Futter braucht einen Namen.' : built.some(f => !f.kgPerLiter) ? 'Prüfe das Gewicht je Liter.'
    : feeds.some(f => Math.abs(sum(f) - 100) > 0.01) ? 'Die Anteile jeder Mischung müssen zusammen 100 % ergeben.' : built.some(f => loop(f.id)) ? 'Eine Mischung enthält sich selbst.'
    : phases.some(x => x.feedId === x.insteadOf) ? 'Ein Zeitraum ersetzt ein Futter durch sich selbst.' : d === null || p === null || l === null ? 'Prüfe die Angaben zu Übergang und Lager.' : '';
  const store = () => {
    const cfg: Partial<Config> = { phases, transitionDays: d!, transitionPct: p!, stockLead: l!, feeds: built, components: comps.map(x => ({ ...x, name: x.name.trim() })) };
    save([{ type: 'update', col: 'config', id: 'app', data: cfg }], 'Futterplan gespeichert.'); back();
  };
  return (<><Head title="Futterplan" back={back} /><main>
    <h2>Zeiten mit anderem Futter</h2><p>Zum Beispiel die Kükenzeit. Gilt nur für Tonnen mit dem Futter unter „Statt“.</p>
    {phases.map((x, i) => { const set = (y: Partial<Phase>) => setPhases(phases.map((q, j) => (j === i ? { ...q, ...y } : q))); return <div className="group" key={i}>
      <label>Statt<select value={x.insteadOf} onChange={e => set({ insteadOf: e.target.value })}>{feeds.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      <label>gibt es<select value={x.feedId} onChange={e => set({ feedId: e.target.value })}>{feeds.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      <DayPick label="Von" v={x.from} set={s => set({ from: s })} /><DayPick label="Bis" v={x.to} set={s => set({ to: s })} />
      <button className="plain" onClick={() => setPhases(phases.filter((_, j) => j !== i))}>Zeitraum entfernen</button></div>; })}
    <button className="second" onClick={() => setPhases([...phases, { from: '03-15', to: '05-14', feedId: c.feeds.at(-1)!.id, insteadOf: c.feeds[0].id }])}>Zeitraum hinzufügen</button>
    <h2>Übergang mischen</h2><p>Zu Beginn und Ende dieser Zeiten wird das alte Futter untergemischt. Eine Umstellung in der Tonne, etwa von Mais auf Weizenmischung, wird nie gemischt.</p>
    <div className="pair"><label>So viele Tage<input inputMode="numeric" value={days} onChange={e => setDays(e.target.value)} /></label><label>Neues Futter in %<input inputMode="numeric" value={pct} onChange={e => setPct(e.target.value)} /></label></div>
    <p>Alle bekommen 7 Tage vor jedem Wechsel eine Nachricht.</p>
    <h2>Mischungen</h2><p>Anteile nach Gewicht. Wiegt einen Liter ab und tragt das Gewicht ein, 0,75 kg ist nur eine Schätzung.</p>
    {feeds.map((f, i) => <div className="group" key={f.id}>
      <div className="feed"><label>Name<input value={f.name} maxLength={60} onChange={e => edit(i, { name: e.target.value })} /></label><label>kg je Liter<input inputMode="decimal" value={f.kg} onChange={e => edit(i, { kg: e.target.value })} /></label></div>
      {f.mix.map((x, k) => { const set = (y: Partial<typeof x>) => edit(i, { mix: f.mix.map((q, j) => (j === k ? { ...q, ...y } : q)) }); return <div className="part" key={k}>
        <label>Bestandteil<select value={x.ref} onChange={e => set({ ref: e.target.value })}>{comps.map(q => <option key={q.id} value={q.id}>{q.name}</option>)}{feeds.filter(q => q.id !== f.id).map(q => <option key={q.id} value={q.id}>{q.name} (Mischung)</option>)}</select></label>
        <label>Anteil %<input inputMode="decimal" value={x.pct} onChange={e => set({ pct: e.target.value })} /></label><button className="plain" aria-label="Bestandteil entfernen" onClick={() => edit(i, { mix: f.mix.filter((_, j) => j !== k) })}>✕</button></div>; })}
      <p className={Math.abs(sum(f) - 100) > 0.01 ? 'err' : 'hint'}>Zusammen {num(sum(f))} %</p>
      <button className="plain" onClick={() => edit(i, { mix: [...f.mix, { ref: comps[0].id, pct: '' }] })}>Bestandteil hinzufügen</button></div>)}
    <button className="second" onClick={() => setFeeds([...feeds, { id: newId(), name: '', kg: '0,75', mix: [{ ref: comps[0].id, pct: '100' }] }])}>Mischung hinzufügen</button>
    <h2>Einzelne Futtermittel</h2>
    {comps.map((x, i) => <label key={x.id}>Name<input value={x.name} maxLength={40} onChange={e => setComps(comps.map((q, j) => (j === i ? { ...q, name: e.target.value } : q)))} /></label>)}
    <button className="second" onClick={() => setComps([...comps, { id: 'k-' + newId(), name: '' }])}>Futtermittel hinzufügen</button>
    <h2>Futterlager</h2><label>Warnen, wenn der Vorrat unter so viele Tage fällt<input inputMode="numeric" value={lead} onChange={e => setLead(e.target.value)} /></label>
    <div className="dock">{problem && <p className="hint">{problem}</p>}<button className="main" disabled={!!problem} onClick={store}>Futterplan speichern</button></div>
  </main></>);
}

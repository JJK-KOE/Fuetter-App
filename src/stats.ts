import { entriesOf, forecast } from './logic';
import type { Barrel, Data, Entry } from './types';

const DAY = 86_400_000;
export type Period = { from: Date; to: Date; months: Date[] };
/** Ganze Kalendermonate bis heute, der laufende zählt mit */
export function lastMonths(n: number, now: Date): Period {
  const months = Array.from({ length: n }, (_, i) => new Date(now.getFullYear(), now.getMonth() - n + 1 + i, 1));
  return { from: months[0], to: now, months };
}
export const monthOf = (d: Date) => d.getFullYear() * 12 + d.getMonth();

/**
 * Leere Zeiten einer Tonne. Sicher ist nur, wann sie leer angetroffen wurde; seit wann, schätzt die App aus dem Verbrauch.
 * Tonnen, die nur rechnerisch leer sind, zählen nicht mit.
 */
export function emptySpans(b: Barrel, data: Data, now: Date): { spans: [number, number][]; found: Date[] } {
  const list = entriesOf(b.id, data.entries), spans: [number, number][] = [], found: Date[] = [], rate = forecast(b, data.entries, data.config, now).rate;
  list.forEach((e, i) => {
    const level = e.kind === 'fill' ? e.after! : e.before, next = list[i + 1], t = e.at.getTime(), end = next ? next.at.getTime() : now.getTime();
    if (level === 0) { if (next || b.active) spans.push([t, end]); return; }
    if (!next || next.before > 0 || next.emptied) return;
    found.push(next.at);
    // Mindestens so schnell muss sie leer geworden sein
    const days = Math.max((end - t) / DAY, 1e-6);
    spans.push([t + level / Math.max(rate, level / days) * DAY, end]);
  });
  return { spans, found };
}

export type BarrelStat = { b: Barrel; fills: number; kg: number; months: number[]; emptyDays: number; found: number };
export type HunterStat = { id: string; name: string; fills: number; kg: number; levels: number };
export type Stats = { barrels: BarrelStat[]; hunters: HunterStat[]; months: number[]; kg: number; fills: number; emptyDays: number; found: number; parts: Record<string, number> };

export function stats(data: Data, p: Period, now: Date): Stats {
  const inside = (d: Date) => d >= p.from && d <= p.to, sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
  const known = new Set(data.barrels.map(b => b.id)), used = data.entries.filter(e => !e.voidedBy && inside(e.at) && known.has(e.barrelId)), fills = used.filter(e => e.kind === 'fill');
  const kg = (l: Entry[]) => sum(l.map(e => e.kg ?? 0)), perMonth = (l: Entry[]) => p.months.map(m => kg(l.filter(e => monthOf(e.at) === monthOf(m))));
  const barrels = data.barrels.map(b => {
    const mine = fills.filter(e => e.barrelId === b.id), { spans, found } = emptySpans(b, data, now);
    const ms = sum(spans.map(([a, z]) => Math.max(0, Math.min(z, p.to.getTime()) - Math.max(a, p.from.getTime()))));
    return { b, fills: mine.length, kg: kg(mine), months: perMonth(mine), emptyDays: Math.round(ms / DAY), found: found.filter(inside).length };
  }).filter(s => s.b.active || s.fills || s.emptyDays);
  const hunters = data.members.map(m => {
    const mine = fills.filter(e => e.memberId === m.id);
    return { id: m.id, name: m.name, fills: mine.length, kg: kg(mine), levels: used.filter(e => e.kind === 'level' && e.memberId === m.id).length, active: m.active };
  }).filter(h => h.active || h.fills || h.levels).map(({ active: _, ...h }) => h);
  const parts: Record<string, number> = {};
  fills.forEach(e => Object.entries(e.parts ?? {}).forEach(([k, v]) => { parts[k] = (parts[k] ?? 0) + v; }));
  return { barrels, hunters, months: perMonth(fills), kg: kg(fills), fills: fills.length, emptyDays: sum(barrels.map(x => x.emptyDays)), found: sum(barrels.map(x => x.found)), parts };
}

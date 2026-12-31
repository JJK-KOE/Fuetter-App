import { daysBetween, entriesOf, forecast, pad } from './logic';
import { defaultConfig, type Config, type Data, type Entry, type Feed, type StockItem } from './types';

/** Ergänzt Einstellungen aus älteren App-Versionen */
export function fullConfig(raw: Partial<Config>): Config {
  const c = { ...defaultConfig, ...raw };
  return { ...c, feeds: c.feeds.map(f => ({ ...f, mix: f.mix ?? defaultConfig.feeds.find(d => d.id === f.id)?.mix ?? [] })) };
}
export type Parts = Record<string, number>;
/** Löst eine Mischung bis auf die Komponenten auf, als Anteile mit Summe 1 */
export function flat(feedId: string, c: Config, depth = 0): Parts {
  const out: Parts = {};
  for (const p of c.feeds.find(f => f.id === feedId)?.mix ?? []) {
    const nested = depth < 4 && c.feeds.some(f => f.id === p.ref) ? flat(p.ref, c, depth + 1) : { [p.ref]: 1 };
    for (const [k, v] of Object.entries(nested)) out[k] = (out[k] ?? 0) + v * p.pct / 100;
  }
  return out;
}
/** kg je Komponente; oldPct ist der Anteil des alten Futters bei einer Umstellung */
export function partsFor(kg: number, feedId: string, oldId: string | null, oldPct: number, c: Config): Parts {
  const out: Parts = {}, add = (id: string, share: number) => { for (const [k, v] of Object.entries(flat(id, c))) out[k] = Math.round(((out[k] ?? 0) + v * kg * share) * 1000) / 1000; };
  add(feedId, oldId ? 1 - oldPct / 100 : 1);
  if (oldId) add(oldId, oldPct / 100);
  return out;
}
export const feedName = (id: string | null, c: Config) => c.feeds.find(f => f.id === id)?.name ?? 'Futter';
export const density = (feedId: string, oldId: string | null, oldPct: number, c: Config) => {
  const d = (id: string) => c.feeds.find((f: Feed) => f.id === id)?.kgPerLiter ?? 0.75;
  return oldId ? 1 / ((1 - oldPct / 100) / d(feedId) + oldPct / 100 / d(oldId)) : d(feedId);
};

const key = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Welches Futter ist an diesem Tag dran? */
export function feedOn(d: Date, c: Config): string {
  if (!c.baseFrom || key(d) < c.baseFrom) return c.startFeedId;
  const md = key(d).slice(5);
  return c.phases.find(p => (p.from <= p.to ? md >= p.from && md <= p.to : md >= p.from || md <= p.to))?.feedId ?? c.baseFeedId;
}
const shift = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export function lastChange(now: Date, c: Config): { date: Date; from: string } | null {
  const cur = feedOn(now, c);
  for (let i = 1; i <= 400; i++) { const f = feedOn(shift(now, -i), c); if (f !== cur) return { date: shift(now, 1 - i), from: f }; }
  return null;
}
export function nextChange(now: Date, c: Config): { date: Date; to: string } | null {
  const cur = feedOn(now, c);
  for (let i = 1; i <= 400; i++) { const d = shift(now, i), f = feedOn(d, c); if (f !== cur) return { date: d, to: f }; }
  return null;
}
/** In den ersten Tagen einer neuen Phase wird altes Futter untergemischt */
export const oldFeedOn = (d: Date, c: Config) => { const ch = lastChange(d, c); return ch && daysBetween(ch.date, d) < c.transitionDays ? ch.from : null; };
/** Vorschlag für eine Tonne. Nach der Übergangszeit wird nur noch die erste Befüllung gemischt. */
export function suggest(barrelId: string, entries: Entry[], c: Config, now: Date): { feedId: string; oldId: string | null } {
  const feedId = feedOn(now, c), ch = lastChange(now, c), last = entriesOf(barrelId, entries).filter(e => e.kind === 'fill').at(-1);
  if (!ch) return { feedId, oldId: null };
  return { feedId, oldId: daysBetween(ch.date, now) < c.transitionDays || (last && last.at < ch.date) ? ch.from : null };
}

/** Bestand ab der letzten Zählung, sonst ab der ersten Lieferung. null = noch nicht erfasst */
export function stockLevel(id: string, stock: StockItem[], entries: Entry[]): { kg: number; since: Date } | null {
  const l = stock.filter(s => s.componentId === id && !s.voidedBy).sort((a, b) => +a.at - +b.at);
  if (!l.length) return null;
  const count = l.filter(s => s.kind === 'count').at(-1), since = count?.at ?? l[0].at;
  const inKg = l.filter(s => s.kind === 'in' && (count ? s.at > since : true)).reduce((n, s) => n + s.kg, 0);
  const used = entries.filter(e => !e.voidedBy && e.kind === 'fill' && e.at > since).reduce((n, e) => n + (e.parts?.[id] ?? 0), 0);
  return { kg: Math.max(0, (count?.kg ?? 0) + inKg - used), since };
}
const HORIZON = 365;
export type StockForecast = { id: string; kg: number | null; since: Date | null; days: number | null; endsOn: Date | null; soon: boolean; needed: boolean };
/** Wie lange der Bestand voraussichtlich reicht, kommende Futterphasen eingerechnet. days = null: länger als ein Jahr, nicht gebraucht oder nicht erfasst */
export function stockDays(data: Data, now: Date): StockForecast[] {
  const c = data.config, liters = data.barrels.filter(b => b.active).reduce((n, b) => n + forecast(b, data.entries, c, now).rate * b.liters / 100, 0);
  const ids = c.components.map(x => x.id).filter(id => c.feeds.some(f => id in flat(f.id, c)));
  const level = Object.fromEntries(ids.map(id => [id, stockLevel(id, data.stock, data.entries)]));
  const back = Math.ceil(c.transitionDays), plan = Array.from({ length: HORIZON + back }, (_, i) => feedOn(shift(now, i - back), c)), p = 100 - c.transitionPct;
  const cache = new Map<string, Parts>(), used: Parts = {}, out: Record<string, number> = {}, soon = new Set<string>();
  for (let i = 0; i < HORIZON; i++) {
    const f = plan[i + back];
    let old: string | null = null;
    for (let k = 1; k <= back; k++) if (plan[i + back - k] !== f) { old = plan[i + back - k]; break; }
    const mix = f + '|' + old;
    if (!cache.has(mix)) cache.set(mix, partsFor(liters * density(f, old, p, c) * 1000, f, old, p, c));
    for (const [k, v] of Object.entries(cache.get(mix)!)) {
      if (!v) continue;
      used[k] = (used[k] ?? 0) + v / 1000;
      if (i < c.stockLead) soon.add(k);
      const have = level[k];
      if (have && used[k] > have.kg && !(k in out)) out[k] = i;
    }
  }
  return ids.map(id => ({ id, kg: level[id]?.kg ?? null, since: level[id]?.since ?? null, days: out[id] ?? null, endsOn: id in out ? shift(now, out[id]) : null, soon: soon.has(id), needed: id in used }));
}

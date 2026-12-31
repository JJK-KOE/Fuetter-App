import { daysBetween, entriesOf, forecast, pad, startOfDay } from './logic';
import { defaultConfig, type Barrel, type Config, type Data, type Entry, type Feed, type StockItem } from './types';

/** Ergänzt Einstellungen aus älteren App-Versionen */
export function fullConfig(raw: Partial<Config>): Config {
  const c = { ...defaultConfig, ...raw };
  return { ...c, phases: c.phases.map(p => ({ ...p, insteadOf: p.insteadOf ?? 'weizen' })), feeds: c.feeds.map(f => ({ ...f, mix: f.mix ?? defaultConfig.feeds.find(d => d.id === f.id)?.mix ?? [] })) };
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
/** Sorten, die man einer Tonne zuordnet. Futter aus Zeiträumen (Kükenzeit) kommt von selbst dazu. */
export const baseFeeds = (c: Config) => c.feeds.filter(f => !c.phases.some(p => p.feedId === f.id));
export const feedsOf = (b: Pick<Barrel, 'feedIds'>, c: Config) => baseFeeds(c).filter(f => !b.feedIds?.length || b.feedIds.includes(f.id));
/** Aktuelles Futter der Tonne; ältere Tonnen ohne Angabe: das zuletzt eingefüllte */
export const barrelFeed = (b: Barrel, entries: Entry[], c: Config): string => {
  if (b.feedId && c.feeds.some(f => f.id === b.feedId)) return b.feedId;
  const last = entriesOf(b.id, entries).filter(e => e.kind === 'fill').at(-1)?.feedId;
  return c.phases.find(p => p.feedId === last)?.insteadOf ?? c.feeds.find(f => f.id === last)?.id ?? c.feeds[0].id;
};
/** Was gibt es an diesem Tag statt des Grundfutters? */
export function feedOn(d: Date, base: string, c: Config): string {
  const md = key(d).slice(5);
  return c.phases.find(p => p.insteadOf === base && (p.from <= p.to ? md >= p.from && md <= p.to : md >= p.from || md <= p.to))?.feedId ?? base;
}
const shift = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export function lastChange(now: Date, base: string, c: Config): { date: Date; from: string } | null {
  const cur = feedOn(now, base, c);
  for (let i = 1; i <= 366; i++) { const f = feedOn(shift(now, -i), base, c); if (f !== cur) return { date: shift(now, 1 - i), from: f }; }
  return null;
}
export function nextChange(now: Date, base: string, c: Config): { date: Date; to: string } | null {
  const cur = feedOn(now, base, c);
  for (let i = 1; i <= 366; i++) { const d = shift(now, i), f = feedOn(d, base, c); if (f !== cur) return { date: d, to: f }; }
  return null;
}
/** In den ersten Tagen eines Zeitraums wird das vorherige Futter untergemischt */
export const oldFeedOn = (d: Date, base: string, c: Config) => { const ch = lastChange(d, base, c); return ch && daysBetween(ch.date, d) < c.transitionDays ? ch.from : null; };
/** Futter für die nächste Befüllung. Gemischt wird nur, wenn das vorherige Futter auch in dieser Tonne war. */
export function suggest(b: Barrel, entries: Entry[], base: string, c: Config, now: Date): { feedId: string; oldId: string | null } {
  const ch = lastChange(now, base, c), last = entriesOf(b.id, entries).filter(e => e.kind === 'fill').at(-1);
  const had = !!ch && !!last && (last.feedId === ch.from || (last.oldFeedId === ch.from && daysBetween(ch.date, now) < c.transitionDays));
  return { feedId: feedOn(now, base, c), oldId: had ? ch!.from : null };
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
  const c = data.config, ids = c.components.map(x => x.id).filter(id => c.feeds.some(f => id in flat(f.id, c)));
  const level = Object.fromEntries(ids.map(id => [id, stockLevel(id, data.stock, data.entries)]));
  const used: Parts = {}, out: Record<string, number> = {}, soon = new Set<string>(), p = 100 - c.transitionPct;
  // Liter pro Tag je Grundfutter. Tonnen vor einer Umstellung brauchen erst am Stichtag wieder etwas, dann eine ganze Füllung.
  const daily = new Map<string, number>(), swaps: { day: number; base: string; perDay: number; first: number }[] = [];
  for (const b of data.barrels.filter(x => x.active)) {
    const perDay = forecast(b, data.entries, c, now).rate * b.liters / 100;
    if (b.change) swaps.push({ day: Math.max(0, daysBetween(now, startOfDay(b.change.by))), base: b.change.feedId, perDay, first: b.liters * b.targetPct / 100 });
    else { const f = barrelFeed(b, data.entries, c); daily.set(f, (daily.get(f) ?? 0) + perDay); }
  }
  const back = Math.ceil(c.transitionDays), plans = new Map<string, string[]>(), cache = new Map<string, Parts>();
  const plan = (base: string) => { if (!plans.has(base)) plans.set(base, Array.from({ length: HORIZON + back }, (_, i) => feedOn(shift(now, i - back), base, c))); return plans.get(base)!; };
  for (let i = 0; i < HORIZON; i++) {
    const add = (base: string, liters: number, mixing: boolean) => {
      const days = plan(base), f = days[i + back];
      let old: string | null = null;
      for (let k = 1; mixing && k <= back; k++) if (days[i + back - k] !== f) { old = days[i + back - k]; break; }
      const mix = f + '|' + old;
      if (!cache.has(mix)) cache.set(mix, partsFor(density(f, old, p, c) * 1000, f, old, p, c));
      for (const [k, v] of Object.entries(cache.get(mix)!)) { if (v && liters) { used[k] = (used[k] ?? 0) + v * liters / 1000; if (i < c.stockLead) soon.add(k); } }
    };
    for (const s of swaps) if (s.day === i) { add(s.base, s.first, false); daily.set(s.base, (daily.get(s.base) ?? 0) + s.perDay); }
    daily.forEach((liters, base) => add(base, liters, true));
    for (const k of Object.keys(used)) { const have = level[k]; if (have && used[k] > have.kg && !(k in out)) out[k] = i; }
  }
  return ids.map(id => ({ id, kg: level[id]?.kg ?? null, since: level[id]?.since ?? null, days: out[id] ?? null, endsOn: id in out ? shift(now, out[id]) : null, soon: soon.has(id), needed: id in used }));
}

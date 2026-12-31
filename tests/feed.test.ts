import { describe, expect, it } from 'vitest';
import { barrelFeed, baseFeeds, feedOn, feedsOf, flat, fullConfig, nextChange, partsFor, stockDays, stockLevel, suggest } from '../src/feed';
import { forecast, measurements } from '../src/logic';
import { dailyDue, isQuiet, planDay, planNotices } from '../src/notify';
import { stats, lastMonths } from '../src/stats';
import { defaultConfig as c, type Barrel, type Data, type Entry, type StockItem } from '../src/types';

const D = (s: string) => new Date(s + 'T10:00');
const fill = (at: string, x: Partial<Entry> = {}): Entry => ({ id: at, barrelId: 'b', memberId: 'o', at: D(at), kind: 'fill', before: 0, after: 80, feedId: 'mais', kg: 10, note: '', voidedBy: null, ...x });
const st = (at: string, kind: 'in' | 'count', kg: number, componentId = 'k-weizen'): StockItem => ({ id: at + kind + componentId, componentId, memberId: 'o', at: D(at), kind, kg, voidedBy: null });
// 100 l, Ziel 80 %, angenommen 0,5 l am Tag
const B = (x: Partial<Barrel> = {}): Barrel => ({ id: 'b', name: 'B', liters: 100, targetPct: 80, ownerId: 'o', active: true, feedId: 'weizen', location: null, createdBy: 'o', createdAt: D('2027-01-01'), ...x });
const data = (stock: StockItem[], b = B(), entries = [fill('2027-03-01', { feedId: b.feedId })]): Data => ({ members: [{ id: 'o', name: 'o', role: 'admin', active: true, absence: null }, { id: 'x', name: 'x', role: 'jaeger', active: true, absence: null }],
  barrels: [b], entries, claims: [], moves: [], issues: [], config: c, stock });
const none = { day: '', change: '', low: [] };

describe('Futter je Tonne', () => {
  it('kennt Kükenzeit nur für Tonnen mit Weizenmischung', () => {
    expect(['2027-05-14', '2027-05-15', '2027-08-15', '2027-08-16'].map(s => feedOn(D(s), 'weizen', c))).toEqual(['weizen', 'kueken', 'kueken', 'weizen']);
    expect(feedOn(D('2027-06-01'), 'mais', c)).toBe('mais');
  });
  it('nimmt bei älteren Tonnen das zuletzt eingefüllte Futter', () => {
    expect(barrelFeed(B({ feedId: undefined }), [], c)).toBe('mais');
    expect(barrelFeed(B({ feedId: undefined }), [fill('2027-06-01', { feedId: 'kueken' })], c)).toBe('weizen');
  });
  it('bietet nur geeignete Sorten an', () => {
    expect(baseFeeds(c).map(f => f.id)).toEqual(['mais', 'weizen']);
    expect(feedsOf({ feedIds: ['mais'] }, c).map(f => f.id)).toEqual(['mais']); expect(feedsOf({ feedIds: null }, c)).toHaveLength(2);
  });
  it('löst Mischungen auf 100 % auf', () => {
    const k = flat('kueken', c);
    expect(k['k-weizen']).toBeCloseTo(.64); expect(k['k-puten']).toBeCloseTo(.2);
    expect(partsFor(50, 'weizen', null, 0, c)).toEqual({ 'k-weizen': 40, 'k-soja': 7.5, 'k-muschel': 2.5 });
    expect(partsFor(100, 'kueken', 'weizen', 50, c)['k-puten']).toBe(10);
  });
  it('mischt nur beim Wechsel zur Kükenzeit und zurück, nie von Mais auf Weizen', () => {
    const w = (at: string) => [fill(at, { feedId: 'weizen' })];
    expect(suggest(B(), w('2027-05-10'), 'weizen', c, D('2027-05-20'))).toEqual({ feedId: 'kueken', oldId: 'weizen' });
    expect(suggest(B(), w('2027-05-10'), 'weizen', c, D('2027-06-20')).oldId).toBe('weizen');
    expect(suggest(B(), [fill('2027-06-01', { feedId: 'kueken', oldFeedId: 'weizen' })], 'weizen', c, D('2027-06-20')).oldId).toBe(null);
    // frisch von Mais umgestellt, kurz nach der Kükenzeit
    expect(suggest(B({ feedId: 'mais' }), [fill('2027-08-01')], 'weizen', c, D('2027-08-20'))).toEqual({ feedId: 'weizen', oldId: null });
  });
  it('ergänzt alte Einstellungen', () => {
    const x = fullConfig({ feeds: [{ id: 'mais', name: 'Mais neu', kgPerLiter: .7 }], phases: [{ from: '05-15', to: '08-15', feedId: 'kueken' } as never] });
    expect(x.feeds[0].mix).toEqual([{ ref: 'k-mais', pct: 100 }]); expect(x.phases[0].insteadOf).toBe('weizen');
  });
});
describe('Umstellung einer Tonne', () => {
  const b = B({ feedId: 'mais', change: { feedId: 'weizen', by: '2027-03-05' } }), d = (at: string) => data([], b, [fill(at)]);
  it('fordert vorher nicht zum Nachfüllen auf und erinnert am Stichtag', () => {
    const e = [fill('2026-11-01')]; // ohne Umstellung längst gelb: 80 l, 0,5 l am Tag, fällig nach 120 Tagen am 1.3.
    expect(forecast(B({ feedId: 'mais' }), e, c, D('2027-02-26')).light).toBe('yellow');
    expect(forecast(b, e, c, D('2027-02-26'))).toMatchObject({ light: 'green', text: 'Läuft leer bis 05.03.' });
    expect(forecast(b, e, c, D('2027-03-05'))).toMatchObject({ light: 'red', text: 'Futter jetzt umstellen' });
    expect(planDay(data([], b, e), [], D('2027-03-04')).messages).toEqual([]);
    const m = planDay(data([], b, e), [], D('2027-03-05')).messages;
    expect(m.map(x => x.memberId)).toEqual(['o']); expect(m[0].title).toBe('B: Futter umstellen'); expect(m[0].body).toContain('Weizenmischung');
  });
  it('meldet sich, wenn die Tonne schon früher leer ist', () => {
    expect(forecast(b, [fill('2027-01-01', { after: 10 })], c, D('2027-02-01'))).toMatchObject({ light: 'red', text: 'Vermutlich leer' });
  });
  it('rechnet entnommene Reste nicht als Verbrauch oder leere Tonne', () => {
    const l = [fill('2027-02-01'), { ...fill('2027-02-21'), id: 'l', kind: 'level' as const, before: 60, after: null }, fill('2027-02-22', { feedId: 'weizen', emptied: true })];
    expect(measurements(l).map(m => m.rate)).toEqual([1]);
    expect(stats(data([], B(), l), lastMonths(1, D('2027-02-25')), D('2027-02-25'))).toMatchObject({ emptyDays: 0, found: 0 });
  });
  it('plant im Lager bis zum Stichtag nichts und dann eine ganze Füllung ein', () => {
    // 80 l × 0,75 kg = 60 kg Weizenmischung, davon 48 kg Weizen
    const at = (kg: number) => stockDays({ ...d('2027-02-20'), stock: [st('2027-02-20', 'count', kg), st('2027-02-20', 'count', 5, 'k-mais')] }, D('2027-02-23'));
    expect(at(47).find(s => s.id === 'k-weizen')!.days).toBe(10); expect(at(50).find(s => s.id === 'k-weizen')!.days).toBe(16);
    expect(at(47).find(s => s.id === 'k-mais')).toMatchObject({ days: null, needed: false });
  });
});
describe('Futterlager', () => {
  it('rechnet ab der letzten Zählung und ignoriert Storniertes', () => {
    const e = [fill('2027-02-02', { parts: { 'k-weizen': 5 } }), fill('2027-02-06', { parts: { 'k-weizen': 8 } }), fill('2027-02-07', { parts: { 'k-weizen': 9 }, voidedBy: 'o' })];
    expect(stockLevel('k-weizen', [st('2027-02-01', 'in', 100)], e)!.kg).toBe(87);
    expect(stockLevel('k-weizen', [st('2027-02-01', 'in', 100), st('2027-02-05', 'count', 50), st('2027-02-08', 'in', 25)], e)!.kg).toBe(67);
    expect(stockLevel('k-soja', [], e)).toBe(null);
  });
  it('schätzt die Reichweite über die Kükenzeit hinweg und warnt nur den Admin, einmal', () => {
    // 0,5 l am Tag × 0,75 kg × 80 % Weizen = 0,3 kg am Tag
    const now = D('2027-03-03'), w = (kg: number, id = 'k-weizen') => data([st('2027-03-02', 'count', kg, id)]), at = (kg: number, id?: string) => stockDays(w(kg, id), now).find(s => s.id === (id ?? 'k-weizen'))!;
    expect(at(6).days).toBe(20); expect(at(1, 'k-puten').endsOn!.toDateString()).toBe(new Date(2027, 5, 4).toDateString());
    expect(at(500)).toMatchObject({ days: null, needed: true });
    expect(planNotices(w(6), none, now).messages).toEqual([]);
    const r = planNotices(w(3), none, now);
    expect(r.messages.map(m => m.memberId)).toEqual(['o']); expect(r.messages[0].body).toBe('Weizen: reicht noch etwa 10 Tage');
    expect(planNotices(w(3), r.state, now).messages).toEqual([]);
  });
  it('kündigt die Kükenzeit 7 Tage vorher einmal an, aber nur mit Weizentonnen', () => {
    const d = data([]); expect(nextChange(D('2027-05-07'), 'weizen', c)).toMatchObject({ to: 'kueken' });
    expect(planNotices(d, none, D('2027-05-07')).messages).toEqual([]);
    const r = planNotices(d, none, D('2027-05-08')); expect(r.messages).toHaveLength(2);
    expect(planNotices(d, r.state, D('2027-05-09')).messages).toEqual([]);
    expect(planNotices(data([], B({ feedId: 'mais' })), none, D('2027-05-08')).messages).toEqual([]);
  });
});
it('hält eingestellte Zeiten ein', () => {
  const t = (h: number, m = 0) => new Date(2027, 4, 1, h, m), q = { quietFrom: 22, quietTo: 6 };
  expect([21, 22, 5, 6].map(h => isQuiet(t(h), q))).toEqual([false, true, true, false]);
  expect(isQuiet(t(3), { quietFrom: 0, quietTo: 0 })).toBe(false);
  expect([t(17, 30), t(18), t(20, 30), t(21)].map(d => dailyDue(d, '18:00', '2027-04-30'))).toEqual([false, true, true, false]);
  expect(dailyDue(t(18, 30), '18:00', '2027-05-01')).toBe(false);
});

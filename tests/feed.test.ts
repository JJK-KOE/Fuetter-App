import { describe, expect, it } from 'vitest';
import { feedOn, flat, fullConfig, nextChange, partsFor, stockDays, stockLevel, suggest } from '../src/feed';
import { dailyDue, isQuiet, planNotices } from '../src/notify';
import { defaultConfig, type Data, type Entry, type StockItem } from '../src/types';

const c = { ...defaultConfig, baseFrom: '2027-02-01' }, D = (s: string) => new Date(s + 'T10:00');
const fill = (at: string, x: Partial<Entry> = {}): Entry => ({ id: at, barrelId: 'b', memberId: 'o', at: D(at), kind: 'fill', before: 0, after: 80, feedId: 'mais', kg: 10, note: '', voidedBy: null, ...x });
const st = (at: string, kind: 'in' | 'count', kg: number, componentId = 'k-weizen'): StockItem => ({ id: at + kind, componentId, memberId: 'o', at: D(at), kind, kg, voidedBy: null });

describe('Futterplan', () => {
  it('kennt für jeden Tag das richtige Futter', () => {
    expect(['2027-01-31', '2027-02-01', '2027-05-14', '2027-05-15', '2027-08-15', '2027-08-16', '2028-05-15'].map(s => feedOn(D(s), c))).toEqual(['mais', 'weizen', 'weizen', 'kueken', 'kueken', 'weizen', 'kueken']);
    expect(feedOn(D('2027-06-01'), defaultConfig)).toBe('mais');
  });
  it('löst Mischungen auf 100 % auf', () => {
    const k = flat('kueken', c);
    expect(k['k-weizen']).toBeCloseTo(.64); expect(k['k-soja']).toBeCloseTo(.12); expect(k['k-muschel']).toBeCloseTo(.04); expect(k['k-puten']).toBeCloseTo(.2);
    expect(partsFor(50, 'weizen', null, 0, c)).toEqual({ 'k-weizen': 40, 'k-soja': 7.5, 'k-muschel': 2.5 });
    expect(partsFor(100, 'weizen', 'mais', 50, c)).toEqual({ 'k-weizen': 40, 'k-soja': 7.5, 'k-muschel': 2.5, 'k-mais': 50 });
  });
  it('mischt 14 Tage lang und danach nur die erste Befüllung', () => {
    expect(suggest('b', [fill('2027-02-10')], c, D('2027-02-14')).oldId).toBe('mais');
    expect(suggest('b', [fill('2027-02-10')], c, D('2027-02-15')).oldId).toBe(null);
    expect(suggest('b', [fill('2027-01-20')], c, D('2027-03-15')).oldId).toBe('mais');
    expect(suggest('b', [], c, D('2027-08-20'))).toEqual({ feedId: 'weizen', oldId: 'kueken' });
  });
  it('ergänzt alte Einstellungen ohne Rezepte', () => {
    const x = fullConfig({ litersPerDay: 1, feeds: [{ id: 'mais', name: 'Mais neu', kgPerLiter: .7 }] });
    expect(x.feeds[0]).toEqual({ id: 'mais', name: 'Mais neu', kgPerLiter: .7, mix: [{ ref: 'k-mais', pct: 100 }] }); expect(x.dailyAt).toBe('07:30');
  });
});
describe('Futterlager', () => {
  it('rechnet ab der letzten Zählung und ignoriert Storniertes', () => {
    const e = [fill('2027-02-02', { parts: { 'k-weizen': 5 } }), fill('2027-02-06', { parts: { 'k-weizen': 8 } }), fill('2027-02-07', { parts: { 'k-weizen': 9 }, voidedBy: 'o' })];
    expect(stockLevel('k-weizen', [st('2027-02-01', 'in', 100)], e)!.kg).toBe(87);
    expect(stockLevel('k-weizen', [st('2027-02-01', 'in', 100), st('2027-02-05', 'count', 50), st('2027-02-08', 'in', 25)], e)!.kg).toBe(67);
    expect(stockLevel('k-soja', [], e)).toBe(null);
  });
  const data = (kg: number): Data => ({ members: [{ id: 'o', name: 'o', role: 'admin', active: true, absence: null }, { id: 'x', name: 'x', role: 'jaeger', active: true, absence: null }],
    barrels: [{ id: 'b', name: 'B', liters: 100, targetPct: 80, ownerId: 'o', active: true, location: null, createdBy: 'o', createdAt: D('2027-01-01') }],
    entries: [fill('2027-03-01', { feedId: 'weizen' })], claims: [], moves: [], issues: [], config: c, stock: [st('2027-03-02', 'count', kg)] });
  it('schätzt die Reichweite und warnt nur den Admin, einmal', () => {
    // 0,5 l am Tag × 0,75 kg × 80 % Weizen = 0,3 kg am Tag
    const now = D('2027-03-03');
    expect(stockDays(data(6), now).find(s => s.id === 'k-weizen')!.days).toBe(20);
    expect(planNotices(data(6), { day: '', change: '', low: [] }, now).messages).toEqual([]);
    const r = planNotices(data(3), { day: '', change: '', low: [] }, now);
    expect(r.messages.map(m => m.memberId)).toEqual(['o']); expect(r.messages[0].body).toBe('Weizen: reicht noch etwa 10 Tage');
    expect(planNotices(data(3), r.state, now).messages).toEqual([]);
  });
  it('nennt das Ende des Vorrats über Futterwechsel hinweg', () => {
    const now = D('2027-03-03'), at = (kg: number, id: string) => { const d = data(0); d.stock = [st('2027-03-02', 'count', kg, id)]; return stockDays(d, now).find(s => s.id === id)!; };
    expect(at(6, 'k-weizen').endsOn!.toDateString()).toBe(new Date(2027, 2, 23).toDateString());
    // Putenstarter: ab 15.05. 14 Tage je 0,0375 kg, danach 0,075 kg am Tag; 1 kg reicht 14 + 6 Tage
    expect(at(1, 'k-puten').endsOn!.toDateString()).toBe(new Date(2027, 5, 4).toDateString());
    expect(at(500, 'k-weizen')).toMatchObject({ days: null, needed: true }); expect(at(5, 'k-mais')).toMatchObject({ days: null, needed: false });
  });
  it('kündigt den Futterwechsel 7 Tage vorher einmal an alle an', () => {
    const d = data(500), s = { day: '', change: '', low: [] };
    expect(nextChange(D('2027-05-07'), c)).toMatchObject({ to: 'kueken' });
    expect(planNotices(d, s, D('2027-05-07')).messages).toEqual([]);
    const r = planNotices(d, s, D('2027-05-08')); expect(r.messages).toHaveLength(2);
    expect(planNotices(d, r.state, D('2027-05-09')).messages).toEqual([]);
  });
});
it('hält eingestellte Zeiten ein', () => {
  const t = (h: number, m = 0) => new Date(2027, 4, 1, h, m), q = { quietFrom: 22, quietTo: 6 };
  expect([21, 22, 5, 6].map(h => isQuiet(t(h), q))).toEqual([false, true, true, false]);
  expect(isQuiet(t(3), { quietFrom: 0, quietTo: 0 })).toBe(false);
  expect([t(17, 30), t(18), t(20, 30), t(21)].map(d => dailyDue(d, '18:00', '2027-04-30'))).toEqual([false, true, true, false]);
  expect(dailyDue(t(18, 30), '18:00', '2027-05-01')).toBe(false);
});

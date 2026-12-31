import { expect, it } from 'vitest';
import { isQuiet, planDay, type Alert } from '../src/notify';
import { defaultConfig, type Data, type Entry } from '../src/types';

// 30 l, Ziel 80 %: nach 31 Tagen gelb, nach 36 Tagen rot
const day = (n: number, h = 8) => new Date(2027, 4, 1 + n, h);
const fill = (id: string, barrelId: string, n: number): Entry => ({ id, barrelId, memberId: 'o', at: day(n, 7), kind: 'fill', before: 0, after: 80, feedId: null, kg: null, note: '', voidedBy: null });
const base = (): Data => ({
  members: ['o', 'x', 'y'].map(id => ({ id, name: id, role: 'jaeger', active: true, absence: null })),
  barrels: [{ id: 'b', name: 'Remise', liters: 30, targetPct: 80, ownerId: 'o', active: true, location: null, createdBy: 'o', createdAt: day(0) }],
  entries: [fill('e', 'b', 0)], claims: [], moves: [], issues: [], stock: [], config: defaultConfig,
});
/** Spielt mehrere Tage durch und gibt je Tag die Empfänger zurück */
const run = (d: Data, from: number, to: number) => {
  let alerts: Alert[] = []; const out: Record<number, string> = {};
  for (let n = from; n <= to; n++) { const r = planDay(d, alerts, day(n)); alerts = r.alerts; out[n] = r.messages.map(m => m.memberId).join(''); }
  return out;
};
it('fragt bei Gelb einmal alle, dann den Stammjäger, bei Rot täglich, ab Tag 3 alle', () => {
  expect(run(base(), 30, 39)).toEqual({ 30: '', 31: 'oxy', 32: 'o', 33: '', 34: '', 35: '', 36: 'o', 37: 'o', 38: 'oxy', 39: 'oxy' });
});
it('lässt bei Übernahme Ruhe und erinnert am zugesagten Tag nur den Fahrer', () => {
  const d = base(); d.claims = [{ id: 'b', memberId: 'x', createdAt: day(31, 9), until: day(33, 23), replacesEntry: null }];
  let r = planDay(d, [], day(32)); expect(r.messages).toEqual([]);
  r = planDay(d, r.alerts, day(33)); expect(r.messages.map(m => m.memberId)).toEqual(['x']);
});
it('beginnt nach einer Befüllung von vorn', () => {
  const d = base(), a = planDay(d, [], day(31)).alerts; d.entries.push(fill('f', 'b', 31));
  expect(planDay(d, a, day(32))).toEqual({ messages: [], alerts: [] });
});
it('fasst mehrere Tonnen in einer Nachricht zusammen', () => {
  const d = base(); d.barrels.push({ ...d.barrels[0], id: 'c', name: 'Hohlweg' }); d.entries.push(fill('g', 'c', 0));
  const m = planDay(d, [], day(36)).messages;
  expect(m).toHaveLength(1); expect(m[0].body).toContain('Remise und Hohlweg');
});
it('ist nachts still', () => { expect([6, 7, 20, 21].map(h => isQuiet(day(0, h), defaultConfig))).toEqual([true, false, false, true]); });

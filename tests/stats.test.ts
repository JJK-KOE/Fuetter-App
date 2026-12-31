import { describe, expect, it } from 'vitest';
import { workbook } from '../src/excel';
import { emptySpans, lastMonths, stats } from '../src/stats';
import { defaultConfig, type Data, type Entry } from '../src/types';

const D = (m: number, d: number) => new Date(2027, m - 1, d, 10);
let n = 0;
const e = (at: Date, before: number, after: number | null, x: Partial<Entry> = {}): Entry => ({ id: 'e' + n++, barrelId: 'b', memberId: 'o', at, kind: after === null ? 'level' : 'fill', before, after, feedId: after === null ? null : 'mais', kg: after === null ? null : (after - before) / 10, note: '', voidedBy: null, ...x });
// 100 l: angenommener Verbrauch 0,5 % am Tag
const data = (entries: Entry[], active = true): Data => ({ entries, config: defaultConfig, claims: [], moves: [], issues: [], stock: [],
  members: [{ id: 'o', name: 'Otto', role: 'admin', active: true, absence: null }, { id: 'x', name: 'Xaver', role: 'jaeger', active: true, absence: null }],
  barrels: [{ id: 'b', name: 'Remise', liters: 100, targetPct: 80, ownerId: 'o', active, location: null, createdBy: 'o', createdAt: D(1, 1) }] });

describe('Leere Tage', () => {
  it('zählt gemeldete Leere bis zur nächsten Befüllung', () => {
    const d = data([e(D(3, 1), 0, 80), e(D(3, 5), 0, null), e(D(3, 9), 0, 80), e(D(3, 20), 50, null)]);
    // zweite Messung zeigt 30 % in 11 Tagen; die erste Füllung war spätestens am 5.3. leer
    const s = stats(d, lastMonths(1, D(3, 25)), D(3, 25));
    expect(s.emptyDays).toBeGreaterThanOrEqual(4); expect(s.emptyDays).toBeLessThanOrEqual(5); expect(s.found).toBe(1);
  });
  it('schätzt den Beginn aus dem Verbrauch, ohne vor die letzte Füllung zu geraten', () => {
    const d = data([e(D(1, 1), 0, 20), e(D(3, 1), 0, 80)]), { spans, found } = emptySpans(d.barrels[0], d, D(3, 2));
    expect(found).toHaveLength(1); expect(spans[0][0]).toBeGreaterThan(+D(1, 1)); expect(spans[0][1]).toBe(+D(3, 1));
  });
  it('zählt nur rechnerisch leere und stillgelegte Tonnen nicht mit', () => {
    expect(stats(data([e(D(1, 1), 0, 5)]), lastMonths(3, D(3, 25)), D(3, 25)).emptyDays).toBe(0);
    expect(stats(data([e(D(3, 1), 0, null)], false), lastMonths(1, D(3, 25)), D(3, 25)).emptyDays).toBe(0);
    expect(stats(data([e(D(3, 1), 0, null)]), lastMonths(1, D(3, 25)), D(3, 25)).emptyDays).toBe(24);
  });
});
it('summiert nach Monat, Tonne und Jäger und lässt Storniertes und Gelöschtes weg', () => {
  const d = data([e(D(1, 31), 0, 80), e(D(2, 10), 30, 80, { memberId: 'x' }), e(D(3, 3), 40, 80), e(D(3, 4), 0, 80, { voidedBy: 'o' }), e(D(3, 5), 0, 80, { barrelId: 'weg' }), e(D(3, 6), 70, null, { memberId: 'x' })]);
  const s = stats(d, lastMonths(2, D(3, 25)), D(3, 25));
  expect(s.months).toEqual([5, 4]); expect(s.kg).toBe(9); expect(s.barrels[0]).toMatchObject({ fills: 2, kg: 9, months: [5, 4] });
  expect(s.hunters).toEqual([{ id: 'o', name: 'Otto', fills: 1, kg: 4, levels: 0 }, { id: 'x', name: 'Xaver', fills: 1, kg: 5, levels: 1 }]);
  const w = workbook(d, s, lastMonths(2, D(3, 25)), D(3, 25));
  expect(w.map(x => x.sheet)).toEqual(['Tonnen', 'Jäger', 'Einträge', 'Lager', 'Vorrat', 'Handlungsbedarf']);
  expect(w[2].data).toHaveLength(4); w.forEach(x => x.data.forEach(r => expect(r).toHaveLength(x.columns.length)));
});

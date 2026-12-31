import { describe, expect, it } from 'vitest';
import { duty, forecast, kgFor, measurements } from '../src/logic';
import { defaultConfig as c, type Barrel, type Claim, type Entry, type Member } from '../src/types';

const day = (n: number, m = 4) => new Date(2027, m, 1 + n, 10);
const b = (liters = 30, targetPct = 80): Barrel => ({ id: 'b', name: 'B', liters, targetPct, ownerId: 'o', active: true, location: null, createdBy: 'o', createdAt: day(0) });
let n = 0;
const e = (at: Date, before: number, after: number | null, x: Partial<Entry> = {}): Entry => ({ id: 'e' + n++, barrelId: 'b', memberId: 'o', at, kind: after === null ? 'level' : 'fill', before, after, feedId: null, kg: null, note: '', voidedBy: null, ...x });
const m = (id: string, x: Partial<Member> = {}): Member => ({ id, name: id, role: 'jaeger', active: true, absence: null, ...x });

describe('Ampel', () => {
  it('nimmt ohne Messungen 1 Liter in 2 Tagen an, auch im Winter', () => {
    // 30 l, Ziel 80 %: 24 l drin, fällig bei 6 l, also 18 l / 0,5 = 36 Tage
    expect(forecast(b(), [e(day(0), 0, 80)], c, day(0)).dueIn).toBe(36);
    expect(forecast(b(), [e(day(0, 11), 0, 80)], c, day(0, 11)).dueIn).toBe(36);
    // 120 l, Ziel 40 %: 48 l drin, fällig bei 12 l, also 36 l / 0,5 = 72 Tage
    expect(forecast(b(120, 40), [e(day(0), 0, 40)], c, day(0)).dueIn).toBe(72);
  });
  it('wechselt von grün über gelb zu rot', () => {
    const l = [e(day(0), 0, 80)];
    expect([30, 31, 35, 36, 38].map(d => forecast(b(), l, c, day(d)).light)).toEqual(['green', 'yellow', 'yellow', 'red', 'red']);
    expect(forecast(b(), l, c, day(38)).text).toBe('Seit 2 Tagen überfällig');
  });
  it('lernt aus dem Median der letzten drei Messungen', () => {
    // 60, 60 und 40 Prozentpunkte in je 20 Tagen: Median 3 pro Tag, fällig nach 60/3 = 20 Tagen
    const l = [e(day(0), 0, 80), e(day(20), 20, 80), e(day(40), 20, 80), e(day(60), 40, 80)];
    expect(forecast(b(), l, c, day(60)).dueIn).toBe(20);
  });
  it('verkürzt das Intervall, wenn die Tonne leer war', () => {
    expect(measurements([e(day(0), 0, 80), e(day(20), 0, 80)])[0].rate).toBeCloseTo(5);
  });
  it('zählt je Füllung nur eine Messung und ignoriert stornierte Einträge', () => {
    const l = [e(day(0), 0, 80), e(day(5), 60, null), e(day(10), 40, null), e(day(12), 5, null, { voidedBy: 'o' })];
    expect(forecast(b(), l, c, day(10)).learned).toBe(1);
  });
  it('meldet leer und fehlenden Füllstand rot', () => {
    expect(forecast(b(), [e(day(0), 0, null)], c, day(0))).toMatchObject({ light: 'red', text: 'Leer' });
    expect(forecast(b(), [], c, day(0))).toMatchObject({ light: 'red', text: 'Füllstand fehlt' });
  });
});
describe('Zuständigkeit', () => {
  const claim: Claim = { id: 'b', memberId: 'x', createdAt: day(1), until: day(3), replacesEntry: null };
  const all = [m('o'), m('x'), m('v')];
  it('Übernahme gilt bis zum Fristende oder bis zur Befüllung', () => {
    expect(duty(b(), all, [claim], [], day(2)).member?.id).toBe('x');
    expect(duty(b(), all, [claim], [], day(4)).member?.id).toBe('o');
    expect(duty(b(), all, [claim], [e(day(2), 0, 80)], day(2)).member?.id).toBe('o');
  });
  it('Vertretung gilt nur im Zeitraum', () => {
    const l = [m('o', { absence: { from: '2027-05-02', until: '2027-05-04', substituteId: 'v' } }), m('v')];
    expect([0, 1, 3, 4].map(d => duty(b(), l, [], [], day(d)).member?.id)).toEqual(['o', 'v', 'v', 'o']);
  });
  it('hat auch bei gesperrtem Stammjäger einen Zuständigen', () => {
    expect(duty(b(), [m('o', { active: false }), m('a', { role: 'admin' })], [], [], day(0)).member?.id).toBe('a');
  });
});
it('berechnet kg für kleine und große Tonnen', () => {
  expect(kgFor(30, 15, 75, .75)).toBe(13.5);
  expect(kgFor(120, 10, 40, .75)).toBe(27);
});

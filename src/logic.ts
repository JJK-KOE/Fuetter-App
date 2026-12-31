import type { Barrel, Claim, Config, Entry, Member } from './types';

const DAY = 86_400_000;
export const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const startOfDay = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
export const endOfDay = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59, 999); };
/** Kalendertage von a nach b, unabhängig von Uhrzeit und Zeitumstellung */
export const daysBetween = (a: Date, b: Date) =>
  Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY);

export const isWinter = (d: Date, c: Config) => {
  const m = d.getMonth() + 1;
  return c.winterFrom <= c.winterTo ? m >= c.winterFrom && m <= c.winterTo : m >= c.winterFrom || m <= c.winterTo;
};

export type Light = 'red' | 'yellow' | 'green';
export type Forecast = {
  light: Light; text: string;
  /** Kalendertage bis fällig; negativ = überfällig; null = kein Füllstand bekannt */
  dueIn: number | null; emptyAt: Date | null; levelNow: number | null; learned: number;
  /** Verbrauch in Prozentpunkten pro Tag */ rate: number;
};

const levelAfter = (e: Entry) => (e.kind === 'fill' ? e.after! : e.before);
export const entriesOf = (barrelId: string, entries: Entry[]) =>
  entries.filter(e => e.barrelId === barrelId && !e.voidedBy).sort((a, b) => a.at.getTime() - b.at.getTime());

/**
 * Verbrauch in Prozentpunkten pro Tag, eine Messung je Füllzyklus.
 * War die Tonne leer, ist der wahre Verbrauch höher: Aufschlag statt exakter Messung.
 */
export function measurements(list: Entry[]) {
  const out: { rate: number; at: Date }[] = [];
  list.forEach((fill, i) => {
    if (fill.kind !== 'fill') return;
    let pick: Entry | null = null;
    for (const e of list.slice(i + 1)) {
      if (e.emptied) break;
      if ((e.at.getTime() - fill.at.getTime()) / DAY >= 2) {
        pick = e;
        if (e.before === 0) break;
      }
      if (e.kind === 'fill') break;
    }
    if (!pick) return;
    const drop = fill.after! - pick.before;
    if (drop < 0) return;
    const rate = drop / ((pick.at.getTime() - fill.at.getTime()) / DAY);
    out.push({ rate: pick.before === 0 ? rate * 1.25 : rate, at: pick.at });
  });
  return out;
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function forecast(b: Barrel, entries: Entry[], c: Config, now: Date): Forecast {
  const list = entriesOf(b.id, entries), last = list.at(-1);
  const m = measurements(list).slice(-3);
  if (!last) return { light: 'red', text: 'Füllstand fehlt', dueIn: null, emptyAt: null, levelNow: null, learned: 0, rate: c.litersPerDay / b.liters * 100 };

  const winter = isWinter(now, c), due = b.targetPct / 4;
  const startRate = c.litersPerDay / b.liters * 100;
  let rate = startRate;
  if (m.length) {
    const med = median(m.map(x => x.rate));
    // Wenig Daten oder andere Jahreszeit: vorsichtig den höheren Verbrauch annehmen
    rate = m.length < 2 || !m.some(x => isWinter(x.at, c) === winter) ? Math.max(med, startRate) : med;
  }
  rate = Math.max(rate, b.targetPct / 365);

  const level = levelAfter(last), t = last.at.getTime();
  const swap = b.change ? startOfDay(b.change.by) : null;
  const at = (goal: number) => new Date(t + (Math.max(0, level - goal) / rate) * DAY);
  // Vor einer Umstellung soll die Tonne leer laufen: erst leer oder am Stichtag ist etwas zu tun
  const dueAt = swap ? new Date(Math.min(+at(0), +swap)) : at(due), dueIn = dueAt <= now ? Math.min(0, daysBetween(now, dueAt)) : daysBetween(now, dueAt);
  const levelNow = Math.max(0, level - rate * Math.max(0, (now.getTime() - t) / DAY));
  const light: Light = dueIn <= 0 ? 'red' : !swap && dueIn <= c.yellowDays ? 'yellow' : 'green';
  const text = level === 0 ? 'Leer'
    : swap && now >= swap ? 'Futter jetzt umstellen' : swap && dueIn <= 0 ? 'Vermutlich leer'
    : swap ? `Läuft leer bis ${swap.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}`
    : dueIn < 0 ? `Seit ${-dueIn} ${dueIn === -1 ? 'Tag' : 'Tagen'} überfällig`
    : dueIn === 0 ? 'Heute fällig' : dueIn === 1 ? 'Morgen fällig' : `Fällig in ${dueIn} Tagen`;
  return { light, text, dueIn: level === 0 ? Math.min(dueIn, -1) : dueIn, emptyAt: at(0), levelNow, learned: m.length, rate };
}

export const activeClaim = (b: Barrel, claims: Claim[], entries: Entry[], now: Date) => {
  const c = claims.find(x => x.id === b.id);
  if (!c || c.until < now || fillSince(b.id, entries, c.createdAt)) return null;
  return c;
};
export const fillSince = (barrelId: string, entries: Entry[], since: Date) =>
  entries.find(e => e.barrelId === barrelId && !e.voidedBy && e.kind === 'fill' && e.at >= since) ?? null;

export type Duty = { member: Member | null; why: 'claim' | 'owner' | 'substitute'; claim: Claim | null };
/** Genau ein Zuständiger: Übernahme, sonst Vertretung, sonst Stammjäger */
export function duty(b: Barrel, members: Member[], claims: Claim[], entries: Entry[], now: Date): Duty {
  const by = (id?: string) => members.find(m => m.id === id && m.active) ?? null;
  const claim = activeClaim(b, claims, entries, now);
  if (claim && by(claim.memberId)) return { member: by(claim.memberId), why: 'claim', claim };
  const owner = by(b.ownerId), a = owner?.absence, today = dayKey(now);
  if (a && a.from <= today && a.until >= today && by(a.substituteId)) return { member: by(a.substituteId), why: 'substitute', claim: null };
  return { member: owner ?? members.find(m => m.active && m.role === 'admin') ?? null, why: 'owner', claim: null };
}

export const kgFor = (liters: number, before: number, after: number, kgPerLiter: number) =>
  Math.round(Math.max(0, after - before) / 100 * liters * kgPerLiter * 10) / 10;
export const num = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });
export const parseNum = (s: string) => { const n = Number(s.trim().replace(',', '.')); return s.trim() && Number.isFinite(n) ? n : null; };

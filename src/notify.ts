import { barrelFeed, feedName, nextChange, stockDays } from './feed';
import { activeClaim, dayKey, daysBetween, duty, entriesOf, forecast } from './logic';
import type { Config, Data } from './types';

/** Merkt sich je Tonne, wer im laufenden Füllzyklus schon benachrichtigt wurde */
export type Alert = { id: string; cycle: string; askedAt: Date | null; ownerAt: Date | null; redAt: Date | null };
export type Message = { memberId: string; title: string; body: string; barrelId: string | null };

const names = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} und ${l.at(-1)}`);

/** Tägliche Prüfung: höchstens eine Nachricht je Jäger, mit allen Tonnen darin */
export function planDay(data: Data, alerts: Alert[], now: Date): { messages: Message[]; alerts: Alert[] } {
  const active = data.members.filter(m => m.active), next: Alert[] = [];
  type Box = Record<'late' | 'swap' | 'mine' | 'ask' | 'missing', { id: string; name: string }[]>;
  const boxes = new Map<string, Box>(active.map(m => [m.id, { late: [], swap: [], mine: [], ask: [], missing: [] }]));
  const put = (who: string | undefined, k: keyof Box, b: { id: string; name: string }) => { if (who) boxes.get(who)?.[k].push(b); };

  for (const b of data.barrels.filter(x => x.active)) {
    const f = forecast(b, data.entries, data.config, now), responsible = duty(b, data.members, data.claims, data.entries, now).member?.id;
    if (f.light === 'green') continue;
    if (f.dueIn === null) { put(responsible, 'missing', b); continue; }
    const cycle = entriesOf(b.id, data.entries).filter(e => e.kind === 'fill').at(-1)?.id ?? '-';
    const old = alerts.find(a => a.id === b.id && a.cycle === cycle);
    const a: Alert = old ? { ...old } : { id: b.id, cycle, askedAt: null, ownerAt: null, redAt: null };
    const claim = activeClaim(b, data.claims, data.entries, now), claimIn = claim ? daysBetween(now, claim.until) : null;
    if (f.light === 'red') {
      const box = b.change ? 'swap' : 'late';
      a.redAt ??= now;
      // Wer für heute zugesagt hat, wird erinnert. Bei einer Zusage für die nächsten zwei Tage ist Ruhe.
      if (!(claimIn !== null && claimIn > 0 && claimIn <= 2)) {
        if (daysBetween(a.redAt, now) >= 2 && claimIn !== 0) active.forEach(m => put(m.id, box, b));
        else put(responsible, box, b);
      }
    } else if (claimIn === 0) put(responsible, 'mine', b);
    else if (!claim) {
      if (!a.askedAt) { a.askedAt = now; active.forEach(m => put(m.id, 'ask', b)); }
      else if (!a.ownerAt && daysBetween(a.askedAt, now) >= 1) { a.ownerAt = now; put(responsible, 'mine', b); }
    }
    next.push(a);
  }

  const messages: Message[] = [];
  for (const [memberId, x] of boxes) {
    const all = [...x.late, ...x.swap, ...x.mine, ...x.ask, ...x.missing];
    if (!all.length) continue;
    const n = (l: { name: string }[]) => names(l.map(b => b.name));
    const lines = [
      x.late.length && `Braucht Futter: ${n(x.late)}.`,
      x.swap.length && `Futter umstellen: ${n(x.swap)}.`,
      x.mine.length && `Du bist zuständig: ${n(x.mine)}.`,
      x.ask.length && `Bald fällig, wer übernimmt? ${n(x.ask)}.`,
      x.missing.length && `Füllstand fehlt: ${n(x.missing)}.`,
    ].filter(Boolean);
    const one = all.length === 1 ? all[0] : null;
    const title = one
      ? x.late.length ? `${one.name} braucht Futter` : x.swap.length ? `${one.name}: Futter umstellen` : x.mine.length ? `Du bist für ${one.name} zuständig` : x.ask.length ? `${one.name} ist bald fällig` : `${one.name}: Füllstand fehlt`
      : `${all.length} Tonnen brauchen Aufmerksamkeit`;
    const body = one ? x.late.length ? 'Bitte bald befüllen oder jemanden finden, der hinfährt.' : x.swap.length ? `Neues Futter: ${feedName(data.barrels.find(b => b.id === one.id)?.change?.feedId ?? null, data.config)}. Umstellen oder noch einmal befüllen?` : x.mine.length ? 'Bitte in den nächsten Tagen befüllen.' : x.ask.length ? 'Wer übernimmt?' : 'Bitte einmal nachsehen und melden.' : lines.join('\n');
    messages.push({ memberId, title, body, barrelId: one?.id ?? null });
  }
  return { messages, alerts: next };
}

/** Merkt sich, welche Hinweise zu Futterwechsel und Lager schon verschickt sind */
export type NoticeState = { day: string; change: string; low: string[] };
export function planNotices(data: Data, old: NoticeState, now: Date): { messages: Message[]; state: NoticeState } {
  const c = data.config, active = data.members.filter(m => m.active), messages: Message[] = [];
  const state: NoticeState = { day: dayKey(now), change: old.change, low: [] };
  const bases = [...new Set(data.barrels.filter(b => b.active).map(b => b.change?.feedId ?? barrelFeed(b, data.entries, c)))];
  const next = bases.map(base => ({ base, ...nextChange(now, base, c) })).filter(x => x.date).sort((a, b) => +a.date! - +b.date!)[0] as { base: string; date: Date; to: string } | undefined;
  if (next && daysBetween(now, next.date) <= 7 && old.change !== dayKey(next.date)) {
    state.change = dayKey(next.date);
    const on = next.date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
    active.forEach(m => messages.push({ memberId: m.id, barrelId: null, title: `Futterwechsel am ${on}`, body: `Für Tonnen mit ${feedName(next.base, c)} gibt es dann ${feedName(next.to, c)}. In den ersten ${c.transitionDays} Tagen mit dem alten Futter mischen.` }));
  }
  const short = stockDays(data, now).filter(s => s.kg !== null && s.days !== null && s.days < c.stockLead);
  state.low = short.map(s => s.id);
  const fresh = short.filter(s => !old.low.includes(s.id));
  if (fresh.length) {
    const body = fresh.map(s => `${c.components.find(x => x.id === s.id)?.name}: ${s.days ? `reicht noch etwa ${s.days} ${s.days === 1 ? 'Tag' : 'Tage'}` : 'aufgebraucht'}`).join('\n');
    active.filter(m => m.role === 'admin').forEach(m => messages.push({ memberId: m.id, barrelId: null, title: 'Futter nachbestellen', body }));
  }
  return { messages, state };
}

/** Nachtruhe; gleiche Stunden bedeuten: keine */
export const isQuiet = (d: Date, c: Pick<Config, 'quietFrom' | 'quietTo'>) => {
  const h = d.getHours();
  return c.quietFrom <= c.quietTo ? h >= c.quietFrom && h < c.quietTo : h >= c.quietFrom || h < c.quietTo;
};
/** Ist die tägliche Prüfung jetzt dran? Verpasste Läufe werden bis zu drei Stunden nachgeholt. */
export const dailyDue = (now: Date, dailyAt: string, lastDay: string) => {
  const [h, m] = dailyAt.split(':').map(Number), late = now.getHours() * 60 + now.getMinutes() - h * 60 - m;
  return lastDay !== dayKey(now) && late >= 0 && late < 180;
};

import { activeClaim, daysBetween, duty, entriesOf, forecast } from './logic';
import type { Data } from './types';

/** Merkt sich je Tonne, wer im laufenden Füllzyklus schon benachrichtigt wurde */
export type Alert = { id: string; cycle: string; askedAt: Date | null; ownerAt: Date | null; redAt: Date | null };
export type Message = { memberId: string; title: string; body: string; barrelId: string | null };

const names = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} und ${l.at(-1)}`);

/** Tägliche Prüfung: höchstens eine Nachricht je Jäger, mit allen Tonnen darin */
export function planDay(data: Data, alerts: Alert[], now: Date): { messages: Message[]; alerts: Alert[] } {
  const active = data.members.filter(m => m.active), next: Alert[] = [];
  type Box = Record<'late' | 'mine' | 'ask' | 'missing', { id: string; name: string }[]>;
  const boxes = new Map<string, Box>(active.map(m => [m.id, { late: [], mine: [], ask: [], missing: [] }]));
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
      a.redAt ??= now;
      // Wer für heute zugesagt hat, wird erinnert. Bei einer Zusage für die nächsten zwei Tage ist Ruhe.
      if (!(claimIn !== null && claimIn > 0 && claimIn <= 2)) {
        if (daysBetween(a.redAt, now) >= 2 && claimIn !== 0) active.forEach(m => put(m.id, 'late', b));
        else put(responsible, 'late', b);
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
    const all = [...x.late, ...x.mine, ...x.ask, ...x.missing];
    if (!all.length) continue;
    const n = (l: { name: string }[]) => names(l.map(b => b.name));
    const lines = [
      x.late.length && `Braucht Futter: ${n(x.late)}.`,
      x.mine.length && `Du bist zuständig: ${n(x.mine)}.`,
      x.ask.length && `Bald fällig, wer übernimmt? ${n(x.ask)}.`,
      x.missing.length && `Füllstand fehlt: ${n(x.missing)}.`,
    ].filter(Boolean);
    const one = all.length === 1 ? all[0] : null;
    const title = one
      ? x.late.length ? `${one.name} braucht Futter` : x.mine.length ? `Du bist für ${one.name} zuständig` : x.ask.length ? `${one.name} ist bald fällig` : `${one.name}: Füllstand fehlt`
      : `${all.length} Tonnen brauchen Aufmerksamkeit`;
    const body = one ? x.late.length ? 'Bitte bald befüllen oder jemanden finden, der hinfährt.' : x.mine.length ? 'Bitte in den nächsten Tagen befüllen.' : x.ask.length ? 'Wer übernimmt?' : 'Bitte einmal nachsehen und melden.' : lines.join('\n');
    messages.push({ memberId, title, body, barrelId: one?.id ?? null });
  }
  return { messages, alerts: next };
}

/** Nachtruhe von 21 bis 7 Uhr */
export const isQuiet = (d: Date) => d.getHours() >= 21 || d.getHours() < 7;

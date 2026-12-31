import { dayKey } from './logic';
import { defaultConfig, type Backend, type Data, type Entry, type PushState } from './types';

/** Beispieldaten im Arbeitsspeicher, für die Vorschau ohne Firebase */
export function demoBackend(): Backend {
  const ago = (d: number) => new Date(Date.now() - d * 86_400_000);
  const names = ['Max', 'Hannes', 'Karl', 'Friedrich', 'Georg'];
  const members = names.map((name, i) => ({ id: 'm' + i, name, role: i ? 'jaeger' as const : 'admin' as const, active: true, absence: null }));
  const b = (i: number, name: string, liters: number, targetPct: number, owner: number) =>
    ({ id: 'b' + i, name, liters, targetPct, ownerId: 'm' + owner, active: true, feedId: i > 5 ? 'weizen' : 'mais', feedIds: i === 2 ? ['mais'] : null, change: i === 3 ? { feedId: 'weizen', by: dayKey(ago(-40)) } : null, location: { lat: 51.73 + ((i * 37) % 11) / 700, lng: 7.645 + i / 220, accuracy: 6 }, createdBy: 'm0', createdAt: ago(90) });
  const barrels = [b(1, 'Alte Eiche', 30, 75, 0), b(2, 'Feldrand Nord', 120, 40, 1), b(3, 'Am Graben', 60, 60, 2), b(4, 'Remise', 30, 75, 3),
    b(5, 'Schilfkante', 120, 35, 4), b(6, 'Hohlweg', 60, 60, 0), b(7, 'Kiefernschonung', 30, 75, 1)];
  let push: PushState = 'off', n = 0;
  const fill = (i: number, d: number, before: number, after: number, m: number, note = ''): Entry => ({ id: 'e' + n++, barrelId: 'b' + i, memberId: 'm' + m, at: ago(d), kind: 'fill', before, after,
    feedId: 'mais', parts: { 'k-mais': Math.round((after - before) * barrels[i - 1].liters * .075) / 10 }, kg: Math.round((after - before) * barrels[i - 1].liters * .075) / 10, note, voidedBy: null });
  const data: Data = {
    config: structuredClone(defaultConfig), members, barrels, moves: [],
    stock: ([['k-mais', 290], ['k-weizen', 400], ['k-soja', 40], ['k-muschel', 25]] as const).map(([componentId, kg], i) => ({ id: 's' + i, componentId, memberId: 'm0', at: ago(20), kind: 'count' as const, kg, voidedBy: null })),
    issues: [{ id: 'i1', barrelId: 'b3', memberId: 'm0', at: ago(1), text: 'Deckel klemmt, geht nur mit Werkzeug auf', takenBy: null, doneBy: null, doneAt: null }],
    claims: [{ id: 'b2', memberId: 'm2', until: new Date(new Date().setHours(23, 59, 59, 0) + 86_400_000), createdAt: ago(.1), replacesEntry: null }],
    entries: [fill(1, 24, 10, 75, 0), fill(1, 16, 20, 75, 0), fill(1, 8.5, 15, 75, 3), fill(2, 22, 5, 40, 1), fill(2, 13, 10, 40, 1), fill(2, 5, 10, 40, 1),
      fill(3, 21, 10, 60, 2), fill(3, 11, 15, 60, 2), fill(3, 1, 15, 60, 0), fill(4, 38, 0, 75, 3), fill(5, 18, 5, 35, 4), fill(5, 3, 10, 35, 4), fill(6, 4, 20, 60, 0)],
  };
  let emit = () => {};
  return {
    start(on) { emit = () => on({ phase: 'ready', meId: 'm0', data: { ...data } }); emit(); },
    commit(ops) {
      for (const o of ops) {
        if (o.col === 'config') { data.config = { ...data.config, ...(o as { data: object }).data }; continue; }
        if (!(o.col in data)) continue;
        const d = data as unknown as Record<string, { id: string }[]>, old = d[o.col].find(x => x.id === o.id);
        const rest = d[o.col].filter(x => x.id !== o.id);
        d[o.col] = o.type === 'delete' ? rest : [...rest, { ...(o.type === 'update' ? old : {}), ...o.data, id: o.id }];
      }
      emit();
    },
    async setup() {}, async register() {}, async redeem() {}, async login() {}, async resetPassword() {}, async logout() {},
    async deleteBarrel(id) {
      data.barrels = data.barrels.filter(b => b.id !== id); data.claims = data.claims.filter(c => c.id !== id);
      data.entries = data.entries.filter(e => e.barrelId !== id); data.issues = data.issues.filter(i => i.barrelId !== id); data.moves = data.moves.filter(m => m.barrelId !== id);
      emit();
    },
    async pushState() { return push; }, async pushOn() { push = 'on'; }, async pushOff() { push = 'off'; }, async pushTest() {},
  };
}

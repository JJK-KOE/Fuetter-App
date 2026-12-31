import { barrelFeed, feedName, stockDays } from './feed';
import type { Period, Stats } from './stats';
import type { Data } from './types';

type Val = string | number | Date | null | undefined;
type Cell = { value: string | number | Date; type: typeof String | typeof Number | typeof Date; format?: string; fontWeight?: 'bold' } | null;
export type SheetDef = { sheet: string; data: Cell[][]; columns: { width: number }[]; stickyRowsCount: number };

/** Excel kennt keine Zeitzonen: die Ortszeit so ablegen, wie sie auf der Uhr stand */
const wall = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()));
const cell = (v: Val): Cell => v === null || v === undefined || v === '' ? null
  : v instanceof Date ? { value: wall(v), type: Date, format: 'dd.mm.yyyy hh:mm' }
  : typeof v === 'number' ? { value: Math.round(v * 100) / 100, type: Number } : { value: v, type: String };
const table = (sheet: string, head: [string, number][], rows: Val[][]): SheetDef => ({
  sheet, stickyRowsCount: 1, columns: head.map(h => ({ width: h[1] })),
  data: [head.map(h => ({ value: h[0], type: String, fontWeight: 'bold' as const })), ...rows.map(r => r.map(cell))],
});

export function workbook(data: Data, s: Stats, p: Period, now: Date): SheetDef[] {
  const c = data.config, inside = (d: Date | null) => !!d && d >= p.from && d <= p.to;
  const who = (id: string | null) => (id ? data.members.find(m => m.id === id)?.name ?? 'Unbekannt' : ''), tonne = (id: string) => data.barrels.find(b => b.id === id)?.name;
  const entries = data.entries.filter(e => !e.voidedBy && inside(e.at) && tonne(e.barrelId)).sort((a, b) => +a.at - +b.at);
  const comps = c.components.filter(x => entries.some(e => e.parts?.[x.id])), comp = (id: string) => c.components.find(x => x.id === id)?.name ?? id;
  const month = (d: Date) => d.toLocaleDateString('de-DE', { month: '2-digit', year: 'numeric' }) + ' kg';
  return [
    table('Tonnen', [['Tonne', 24], ['Liter', 9], ['Ziel %', 9], ['Stammjäger', 16], ['Futter', 22], ['Status', 14], ['Befüllungen', 13], ['Futter kg', 12], ['Leere Tage (geschätzt)', 24], ['Leer angetroffen', 18], ...p.months.map(m => [month(m), 13] as [string, number])],
      s.barrels.map(x => [x.b.name, x.b.liters, x.b.targetPct, who(x.b.ownerId), feedName(barrelFeed(x.b, data.entries, c), c), x.b.active ? 'in Betrieb' : 'stillgelegt', x.fills, x.kg, x.emptyDays, x.found, ...x.months])),
    table('Jäger', [['Jäger', 20], ['Befüllungen', 13], ['Futter kg', 12], ['Füllstände gemeldet', 21]], s.hunters.map(h => [h.name, h.fills, h.kg, h.levels])),
    table('Einträge', [['Zeitpunkt', 18], ['Tonne', 24], ['Art', 12], ['Jäger', 16], ['Vorher %', 11], ['Nachher %', 11], ['Futter', 30], ['Gemischt mit', 30], ['Menge kg', 11], ...comps.map(x => [x.name + ' kg', 18] as [string, number]), ['Notiz', 40]],
      entries.map(e => [e.at, tonne(e.barrelId), e.kind === 'fill' ? 'Befüllung' : 'Füllstand', who(e.memberId), e.before, e.after, e.feedId && feedName(e.feedId, c), e.oldFeedId && feedName(e.oldFeedId, c), e.kg, ...comps.map(x => e.parts?.[x.id]), e.note])),
    table('Lager', [['Zeitpunkt', 18], ['Futtermittel', 20], ['Art', 12], ['Menge kg', 11], ['Jäger', 16]],
      data.stock.filter(x => !x.voidedBy && inside(x.at)).sort((a, b) => +a.at - +b.at).map(x => [x.at, comp(x.componentId), x.kind === 'in' ? 'Lieferung' : 'Zählung', x.kg, who(x.memberId)])),
    table('Vorrat', [['Futtermittel', 20], ['Bestand kg', 12], ['Leer etwa am', 18], ['Reicht noch Tage', 18], ['Hinweis', 40]],
      stockDays(data, now).map(x => [comp(x.id), x.kg, x.endsOn, x.days, x.kg === null ? 'Bestand nicht erfasst' : x.days !== null ? '' : x.needed ? 'Reicht länger als ein Jahr' : 'Wird im nächsten Jahr nicht gebraucht'])),
    table('Handlungsbedarf', [['Gemeldet am', 18], ['Tonne', 24], ['Was', 40], ['Gemeldet von', 16], ['Übernommen von', 18], ['Erledigt von', 16], ['Erledigt am', 18]],
      data.issues.filter(i => tonne(i.barrelId) && (inside(i.at) || !i.doneBy)).sort((a, b) => +a.at - +b.at).map(i => [i.at, tonne(i.barrelId), i.text, who(i.memberId), who(i.takenBy), who(i.doneBy), i.doneAt])),
  ];
}

export async function saveExcel(sheets: SheetDef[], name: string) {
  const { default: write } = await import('write-excel-file/browser');
  const blob: Blob = await write(sheets as never).toBlob(), file = new File([blob], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  // In der installierten iPhone-App gehen Downloads nur über das Teilen-Menü
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch(e => { if ((e as Error).name !== 'AbortError') throw e; });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

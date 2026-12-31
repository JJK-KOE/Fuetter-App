export type Absence = { from: string; until: string; substituteId: string };
export type Member = { id: string; name: string; role: 'admin' | 'jaeger'; active: boolean; absence: Absence | null };
export type Loc = { lat: number; lng: number; accuracy: number | null };
export type Barrel = { id: string; name: string; liters: number; targetPct: number; ownerId: string; active: boolean;
  /** Futter, das gerade verfüttert wird (ohne Kükenzeit); fehlt bei älteren Tonnen */ feedId?: string;
  /** Sorten, die durch die Löcher passen; leer = alle */ feedIds?: string[] | null;
  /** Geplante Umstellung: spätestens an diesem Tag (JJJJ-MM-TT) leer */ change?: { feedId: string; by: string } | null;
  location: Loc | null; createdBy: string; createdAt: Date };
export type Entry = {
  id: string; barrelId: string; memberId: string; at: Date; kind: 'fill' | 'level';
  before: number; after: number | null; feedId: string | null; kg: number | null; note: string;
  /** Bei einer Umstellung: altes Futter und sein Anteil in Prozent */ oldFeedId?: string | null; oldPct?: number | null;
  /** kg je Komponente, zum Zeitpunkt der Befüllung festgehalten */ parts?: Record<string, number>;
  /** Reste wurden vor der Umstellung entnommen, die Tonne war nicht leer gefressen */ emptied?: boolean;
  voidedBy: string | null; pending?: boolean;
};
export type Claim = { id: string; memberId: string; until: Date; createdAt: Date; replacesEntry: string | null };
export type Move = { id: string; barrelId: string; memberId: string; at: Date; from: Loc | null; to: Loc };
/** Handlungsbedarf an einer Tonne; offen, solange doneBy leer ist */
export type Issue = { id: string; barrelId: string; memberId: string; at: Date; text: string; takenBy: string | null; doneBy: string | null; doneAt: Date | null; pending?: boolean };
/** Anteil nach Gewicht; ref ist eine Komponente oder eine andere Mischung */
export type Part = { ref: string; pct: number };
export type Feed = { id: string; name: string; kgPerLiter: number; mix?: Part[] };
/** Zeitraum im Jahr, Tage als MM-TT, beide eingeschlossen: statt insteadOf gibt es feedId */
export type Phase = { from: string; to: string; feedId: string; insteadOf: string };
export type StockItem = { id: string; componentId: string; memberId: string; at: Date; kind: 'in' | 'count'; kg: number; voidedBy: string | null; pending?: boolean };
export type Config = { /** Angenommener Verbrauch je Tonne, bis genug Messungen da sind */ litersPerDay: number; winterFrom: number; winterTo: number; yellowDays: number; feeds: Feed[];
  components: { id: string; name: string }[];
  phases: Phase[];
  /** Übergangszeit in Tagen und Anteil des neuen Futters in Prozent */ transitionDays: number; transitionPct: number;
  stockLead: number;
  /** Uhrzeit der täglichen Prüfung (HH:MM, halbe Stunden) und Nachtruhe in vollen Stunden */ dailyAt: string; quietFrom: number; quietTo: number };

export type Data = { members: Member[]; barrels: Barrel[]; entries: Entry[]; claims: Claim[]; moves: Move[]; issues: Issue[]; stock: StockItem[]; config: Config };
export type PushState = 'soon' | 'install' | 'unsupported' | 'denied' | 'off' | 'on';
export type State =
  | { phase: 'loading' } | { phase: 'offline' } | { phase: 'setup' } | { phase: 'login' } | { phase: 'code' }
  | { phase: 'blocked' } | { phase: 'error'; message: string }
  | { phase: 'ready'; meId: string; data: Data; /** Zugriffsregeln in Firebase sind älter als die App */ oldRules?: boolean };

export type Op =
  | { type: 'set' | 'update'; col: string; id: string; data: Record<string, unknown> }
  | { type: 'delete'; col: string; id: string };

export interface Backend {
  start(onState: (s: State) => void): void;
  /** Schreibt lokal sofort; onError meldet eine spätere Ablehnung durch den Server. */
  commit(ops: Op[], onError: (denied: boolean) => void): void;
  /** Alle folgenden werfen einen Error mit einer verständlichen Meldung. */
  setup(name: string, email: string, password: string): Promise<void>;
  register(code: string, email: string, password: string): Promise<void>;
  /** Verknüpft ein schon angemeldetes Konto mit einem Code */
  redeem(code: string): Promise<void>;
  login(email: string, password: string): Promise<void>;
  resetPassword(email: string): Promise<void>;
  logout(): Promise<void>;
  /** Löscht eine stillgelegte Tonne mit allen Einträgen, auch ältere als geladen. Braucht Netz. */
  deleteBarrel(id: string): Promise<void>;
  pushState(): Promise<PushState>;
  pushOn(): Promise<void>;
  pushOff(): Promise<void>;
  pushTest(): Promise<void>;
}
export const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 20);
export const defaultConfig: Config = {
  litersPerDay: 0.5, winterFrom: 11, winterTo: 2, yellowDays: 5,
  feeds: [
    { id: 'mais', name: 'Mais', kgPerLiter: 0.75, mix: [{ ref: 'k-mais', pct: 100 }] },
    { id: 'weizen', name: 'Weizenmischung', kgPerLiter: 0.75, mix: [{ ref: 'k-weizen', pct: 80 }, { ref: 'k-soja', pct: 15 }, { ref: 'k-muschel', pct: 5 }] },
    { id: 'kueken', name: 'Weizenmischung mit Putenstarter 1', kgPerLiter: 0.75, mix: [{ ref: 'weizen', pct: 80 }, { ref: 'k-puten', pct: 20 }] },
  ],
  components: [{ id: 'k-mais', name: 'Mais' }, { id: 'k-weizen', name: 'Weizen' }, { id: 'k-soja', name: 'Soja 447' }, { id: 'k-muschel', name: 'Muschelschrot' }, { id: 'k-puten', name: 'Putenstarter 1' }],
  phases: [{ from: '05-15', to: '08-15', feedId: 'kueken', insteadOf: 'weizen' }],
  transitionDays: 14, transitionPct: 50, stockLead: 14, dailyAt: '07:30', quietFrom: 21, quietTo: 7,
};

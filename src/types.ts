export type Absence = { from: string; until: string; substituteId: string };
export type Member = { id: string; name: string; role: 'admin' | 'jaeger'; active: boolean; absence: Absence | null };
export type Loc = { lat: number; lng: number; accuracy: number | null };
export type Barrel = { id: string; name: string; liters: number; targetPct: number; ownerId: string; active: boolean; location: Loc | null; createdBy: string; createdAt: Date };
export type Entry = {
  id: string; barrelId: string; memberId: string; at: Date; kind: 'fill' | 'level';
  before: number; after: number | null; feedId: string | null; kg: number | null; note: string;
  voidedBy: string | null; pending?: boolean;
};
export type Claim = { id: string; memberId: string; until: Date; createdAt: Date; replacesEntry: string | null };
export type Move = { id: string; barrelId: string; memberId: string; at: Date; from: Loc | null; to: Loc };
/** Handlungsbedarf an einer Tonne; offen, solange doneBy leer ist */
export type Issue = { id: string; barrelId: string; memberId: string; at: Date; text: string; takenBy: string | null; doneBy: string | null; doneAt: Date | null; pending?: boolean };
export type Feed = { id: string; name: string; kgPerLiter: number };
export type Config = { /** Angenommener Verbrauch je Tonne, bis genug Messungen da sind */ litersPerDay: number; winterFrom: number; winterTo: number; yellowDays: number; feeds: Feed[] };

export type Data = { members: Member[]; barrels: Barrel[]; entries: Entry[]; claims: Claim[]; moves: Move[]; issues: Issue[]; config: Config };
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
  pushState(): Promise<PushState>;
  pushOn(): Promise<void>;
  pushOff(): Promise<void>;
  pushTest(): Promise<void>;
}
export const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 20);
export const defaultConfig: Config = {
  litersPerDay: 0.5, winterFrom: 11, winterTo: 2, yellowDays: 5,
  feeds: [
    { id: 'mais', name: 'Mais', kgPerLiter: 0.75 },
    { id: 'weizen', name: 'Weizenmischung', kgPerLiter: 0.75 },
    { id: 'kueken', name: 'Weizenmischung mit Putenstarter 1', kgPerLiter: 0.75 },
  ],
};

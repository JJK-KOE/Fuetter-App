import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { activeClaim, dayKey, daysBetween, duty, endOfDay, entriesOf, fillSince, forecast, kgFor, num, parseNum, startOfDay, type Duty, type Forecast } from './logic';
import { newId, type Backend, type Barrel, type Config, type Data, type Entry, type Issue, type Loc, type Member, type Op, type PushState, type State } from './types';
import { isQuiet } from './notify';
import { barrelFeed, baseFeeds, density, feedName, feedOn, feedsOf, partsFor, suggest } from './feed';
import { FeedPage, FeedPlan } from './FeedPage';
import { StatsPage } from './StatsPage';
import { RevierMap, type Pin } from './map';
import { Head, Drum, Sheet, Slider, Status } from './ui';

export type Page = { p: 'list' } | { p: 'map' } | { p: 'feed' } | { p: 'plan' } | { p: 'stats' } | { p: 'more' } | { p: 'barrel' | 'fill' | 'level' | 'edit' | 'issue'; id: string } | { p: 'new' } | { p: 'hunters' } | { p: 'settings' };
export type Row = { b: Barrel; f: Forecast; d: Duty };
export type Ctx = { data: Data; me: Member; admin: boolean; now: Date; rows: Row[]; go: (p: Page) => void; back: () => void; save: (ops: Op[], msg: string) => void; toast: (s: string) => void; logout: () => void; backend: Backend; oldRules: boolean; demo: boolean; push: PushState; setPush: (p: PushState) => void };

const short = (d: Date) => d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
const long = (d: Date) => d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }) + ', ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

export function App({ backend, demo }: { backend: Backend; demo: boolean }) {
  const [s, setS] = useState<State>({ phase: 'loading' });
  useEffect(() => { backend.start(setS); }, [backend]);
  if (s.phase === 'ready') return <Main backend={backend} demo={demo} data={s.data} meId={s.meId} oldRules={!!s.oldRules} />;
  if (s.phase === 'setup' || s.phase === 'login' || s.phase === 'code') return <Welcome key={s.phase} backend={backend} phase={s.phase} />;
  const text = {
    loading: ['Einen Moment', 'Die Tonnen werden geladen.'],
    offline: ['Kein Netz', 'Für den ersten Start auf diesem Handy brauchst du einmal Empfang. Danach läuft die App auch ohne Netz.'],
    blocked: ['Kein Zugang', 'Dein Zugang ist gesperrt. Wende dich an den Admin.'],
    error: ['Das hat nicht geklappt', s.phase === 'error' ? s.message : ''],
  }[s.phase];
  return <main className="gate"><Drum level={40} target={75} size={90} /><h1>{text[0]}</h1><p>{text[1]}</p>
    {s.phase !== 'loading' && <button className="main" onClick={() => location.reload()}>Neu laden</button>}</main>;
}

type Mode = 'setup' | 'login' | 'register' | 'code' | 'reset';
const WELCOME: Record<Mode, [title: string, text: string, button: string]> = {
  setup: ['Futtertonnen einrichten', 'Du bist der Erste und wirst Admin. Danach kannst du die anderen Jäger einladen.', 'Einrichten'],
  login: ['Anmelden', '', 'Anmelden'],
  register: ['Willkommen im Revier', 'Gib deinen Einladungscode ein und lege dein Passwort fest. Den Code brauchst du nur dieses eine Mal.', 'Konto anlegen'],
  code: ['Einladungscode fehlt noch', 'Dein Konto ist angelegt, aber noch keinem Jäger zugeordnet. Gib dafür deinen Einladungscode ein.', 'Code einlösen'],
  reset: ['Passwort vergessen', 'Du bekommst eine E-Mail mit einem Link, über den du ein neues Passwort festlegst.', 'E-Mail anfordern'],
};
function Welcome({ backend, phase }: { backend: Backend; phase: 'setup' | 'login' | 'code' }) {
  const [mode, setMode] = useState<Mode>(phase), [name, setName] = useState(''), [code, setCode] = useState(''), [email, setEmail] = useState(''), [pw, setPw] = useState('');
  const [show, setShow] = useState(false), [err, setErr] = useState(''), [info, setInfo] = useState(''), [busy, setBusy] = useState(false), [skip, setSkip] = useState(false);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  // Auf dem iPhone teilen sich Safari und die installierte App keine Anmeldung
  if (ios && !installed && !skip) return (
    <main className="gate"><Drum level={75} target={75} size={90} /><h1>Zuerst zum Startbildschirm</h1>
      <p>Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Öffne danach die neue App „Futtertonnen“ und melde dich dort an.</p>
      <button className="plain" onClick={() => setSkip(true)}>Trotzdem im Browser anmelden</button></main>);
  const [title, text, button] = WELCOME[mode], fresh = mode === 'setup' || mode === 'register';
  const swap = (m: Mode) => { setMode(m); setErr(''); setInfo(''); };
  const submit = async () => {
    const c = code.toUpperCase().replace(/[^A-Z0-9]/g, ''), m = email.trim();
    setErr(''); setInfo('');
    if (fresh && pw.length < 8) return setErr('Das Passwort braucht mindestens 8 Zeichen.');
    setBusy(true);
    try {
      if (mode === 'setup') await backend.setup(name.trim(), m, pw);
      else if (mode === 'register') await backend.register(c, m, pw);
      else if (mode === 'code') await backend.redeem(c);
      else if (mode === 'login') await backend.login(m, pw);
      else { await backend.resetPassword(m); setInfo('Wenn es zu dieser Adresse ein Konto gibt, ist die E-Mail unterwegs. Schau auch im Spam-Ordner nach.'); setBusy(false); }
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <main className="gate"><Drum level={75} target={75} size={72} /><h1>{title}</h1>{text && <p>{text}</p>}
      <form onSubmit={e => { e.preventDefault(); submit(); }}>
        {mode === 'setup' && <label>Dein Name<input required value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="given-name" /></label>}
        {(mode === 'register' || mode === 'code') && <label>Einladungscode<input required value={code} onChange={e => setCode(e.target.value)} maxLength={14} autoCapitalize="characters" autoComplete="off" className="code" /></label>}
        {mode !== 'code' && <label>E-Mail<input required type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" /></label>}
        {mode !== 'code' && mode !== 'reset' && <><label>{fresh ? 'Neues Passwort' : 'Passwort'}<input required type={show ? 'text' : 'password'} value={pw} onChange={e => setPw(e.target.value)} autoCapitalize="none" autoComplete={fresh ? 'new-password' : 'current-password'} />
          {fresh && <small>Mindestens 8 Zeichen</small>}</label>
          <label className="check"><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} />Passwort anzeigen</label></>}
        {err && <p className="err" role="alert">{err}</p>}{info && <p role="status">{info}</p>}
        <button className="main" disabled={busy}>{busy ? 'Einen Moment' : button}</button>
      </form>
      {mode === 'login' && <><button className="second" onClick={() => swap('register')}>Ich habe einen Einladungscode</button><button className="plain" onClick={() => swap('reset')}>Passwort vergessen</button></>}
      {(mode === 'register' || mode === 'reset') && <button className="plain" onClick={() => swap('login')}>Zurück zur Anmeldung</button>}
      {mode === 'code' && <button className="plain" onClick={() => backend.logout()}>Mit anderem Konto anmelden</button>}
    </main>);
}

function Main({ backend, demo, data, meId, oldRules }: { backend: Backend; demo: boolean; data: Data; meId: string; oldRules: boolean }) {
  const [stack, setStack] = useState<Page[]>([{ p: 'list' }]);
  const [now, setNow] = useState(new Date()), [msg, setMsg] = useState(''), [online, setOnline] = useState(navigator.onLine);
  const timer = useRef(0), [push, setPush] = useState<PushState>('soon');
  useEffect(() => { backend.pushState().then(setPush); }, [backend]);
  useEffect(() => {
    const tick = () => { setNow(new Date()); setOnline(navigator.onLine); };
    const i = setInterval(tick, 60_000), pop = () => setStack(s => (s.length > 1 ? s.slice(0, -1) : s));
    addEventListener('online', tick); addEventListener('offline', tick); document.addEventListener('visibilitychange', tick);
    if (!demo) addEventListener('popstate', pop);
    return () => { clearInterval(i); removeEventListener('online', tick); removeEventListener('offline', tick); document.removeEventListener('visibilitychange', tick); removeEventListener('popstate', pop); };
  }, [demo]);
  const page = stack.at(-1)!;
  useEffect(() => { scrollTo(0, 0); }, [page]);
  const go = (p: Page) => { if (!demo) history.pushState(null, ''); setStack(s => [...s, p]); };
  const back = () => { if (demo) setStack(s => (s.length > 1 ? s.slice(0, -1) : s)); else history.back(); };
  // Antippen einer Push-Nachricht öffnet die Tonne
  const known = useRef<(id: string) => void>(() => {});
  known.current = id => { if (data.barrels.some(b => b.id === id)) go({ p: 'barrel', id }); };
  useEffect(() => {
    if (demo) return;
    const m = location.hash.match(/^#tonne-(\w+)$/);
    if (m) { history.replaceState(null, '', location.pathname); known.current(m[1]); }
    const on = (e: MessageEvent) => { if (typeof e.data?.openBarrel === 'string') known.current(e.data.openBarrel); };
    navigator.serviceWorker?.addEventListener('message', on);
    return () => navigator.serviceWorker?.removeEventListener('message', on);
  }, [demo]);
  const tab = (p: Page) => { if (!demo && stack.length > 1) history.go(1 - stack.length); setStack([p]); };
  const toast = useCallback((t: string) => { setMsg(t); clearTimeout(timer.current); timer.current = window.setTimeout(() => setMsg(''), 4500); }, []);
  const save = (ops: Op[], ok: string) => {
    setNow(new Date());
    backend.commit(ops, denied => toast(denied ? 'Nicht gespeichert: Jemand war schneller oder dir fehlt das Recht dazu.' : 'Nicht gespeichert. Bitte versuch es noch einmal.'));
    toast(ok);
  };
  const me = data.members.find(m => m.id === meId);
  const rows = useMemo(() => data.barrels.filter(b => b.active).map(b => ({ b, f: forecast(b, data.entries, data.config, now), d: duty(b, data.members, data.claims, data.entries, now) }))
    .sort((x, y) => (x.f.dueIn ?? -999) - (y.f.dueIn ?? -999) || x.b.name.localeCompare(y.b.name, 'de')), [data, now]);
  if (!me) return <main className="gate"><h1>Einen Moment</h1></main>;
  const barrel = 'id' in page ? data.barrels.find(b => b.id === page.id) : undefined;
  const waiting = data.entries.some(e => e.pending) || data.issues.some(i => i.pending) || data.stock.some(i => i.pending) || data.barrels.some(b => (b as { pending?: boolean }).pending);
  const logout = () => {
    if (waiting) return toast('Es gibt noch Einträge, die nicht übertragen sind. Melde dich ab, sobald du wieder Netz hast.');
    if (demo) return toast('In der Vorschau gibt es keine Anmeldung.');
    backend.logout().catch(() => toast('Abmelden hat nicht geklappt. Versuch es noch einmal.'));
  };
  const ctx: Ctx = { data, me, admin: me.role === 'admin', now, rows, go, back, save, toast, logout, backend, oldRules, demo, push, setPush };
  const tabs = [['list', 'Tonnen'], ['map', 'Karte'], ['feed', 'Futter'], ['more', 'Mehr']] as const, top = tabs.some(t => t[0] === page.p);
  return (
    <div className="app">
      {(!online || waiting) && <p className="net" role="status">{!online ? 'Kein Netz. Einträge werden später übertragen.' : 'Einträge werden noch übertragen.'}</p>}
      {demo && <p className="net">Vorschau mit Beispieldaten. Nach dem Neuladen beginnt sie von vorn.</p>}
      {page.p === 'list' && <List {...ctx} />}
      {page.p === 'map' && <MapPage {...ctx} />}
      {page.p === 'feed' && <FeedPage {...ctx} />}
      {page.p === 'plan' && ctx.admin && <FeedPlan {...ctx} />}
      {page.p === 'stats' && <StatsPage {...ctx} />}
      {'id' in page && !barrel && <><Head title="Tonne gelöscht" /><main><p className="empty">Diese Tonne gibt es nicht mehr.</p><button className="main" onClick={() => tab({ p: 'list' })}>Zu allen Tonnen</button></main></>}
      {page.p === 'more' && <More {...ctx} />}
      {page.p === 'barrel' && barrel && <Detail {...ctx} b={barrel} />}
      {page.p === 'fill' && barrel && <Fill key={barrel.id} {...ctx} b={barrel} />}
      {page.p === 'level' && barrel && <Level {...ctx} b={barrel} />}
      {page.p === 'issue' && barrel && <Report {...ctx} b={barrel} />}
      {page.p === 'edit' && barrel && <Edit {...ctx} b={barrel} />}
      {page.p === 'new' && <Edit {...ctx} />}
      {page.p === 'hunters' && ctx.admin && <Hunters {...ctx} />}
      {page.p === 'settings' && ctx.admin && <Settings {...ctx} />}
      {msg && <p className="toast" role="status">{msg}</p>}
      {top && <nav aria-label="Bereiche">{tabs.map(([p, t]) => <button key={p} aria-current={page.p === p} onClick={() => tab({ p })}>{t}</button>)}</nav>}
    </div>);
}

const who = (d: Duty, me: Member) => {
  const n = d.member ? (d.member.id === me.id ? 'Du' : d.member.name) : 'Niemand';
  if (d.why === 'claim') return `${n} ${n === 'Du' ? 'fährst' : 'fährt'} am ${short(d.claim!.until)} hin`;
  return `${n}${d.why === 'substitute' ? ' als Vertretung' : ''} ${n === 'Du' ? 'bist' : 'ist'} zuständig`;
};

const isOpen = (i: Issue) => !i.doneBy;
function List({ rows, me, go, data, push }: Ctx) {
  const [filter, setFilter] = useState<'all' | 'mine' | 'due' | 'todo'>('all');
  const [later, setLater] = useState(() => { try { return localStorage.getItem('fuetter-push-later') === '1'; } catch { return false; } });
  const issues = (id: string) => data.issues.filter(i => i.barrelId === id && isOpen(i)), todo = rows.filter(r => issues(r.b.id).length);
  const due = rows.filter(r => r.f.light === 'red').length, soon = rows.filter(r => r.f.light === 'yellow').length;
  const mine = rows.filter(r => r.d.member?.id === me.id);
  const shown = filter === 'mine' ? mine : filter === 'due' ? rows.filter(r => r.f.light === 'red') : filter === 'todo' ? todo : rows;
  return (<>
    <Head title={!rows.length ? 'Noch keine Tonnen' : due ? `${due} ${due === 1 ? 'Tonne braucht' : 'Tonnen brauchen'} Futter` : 'Alle Tonnen versorgt'}>
      {!!rows.length && <p>{soon ? `${soon} ${soon === 1 ? 'weitere ist' : 'weitere sind'} bald fällig` : 'In den nächsten Tagen ist sonst nichts fällig'}</p>}
    </Head>
    <main>
      {(push === 'off' || push === 'install') && !later && <aside><p><strong>Verpasse keine fällige Tonne.</strong> Schalte Push-Nachrichten auf diesem Handy ein.</p>
        <button className="main" onClick={() => go({ p: 'more' })}>Push einrichten</button><button className="plain" onClick={() => { setLater(true); try { localStorage.setItem('fuetter-push-later', '1'); } catch { /* egal */ } }}>Später</button></aside>}
      {!!rows.length && <div className="seg" role="group" aria-label="Filter">
        <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Alle {rows.length}</button>
        <button aria-pressed={filter === 'mine'} onClick={() => setFilter('mine')}>Meine {mine.length}</button>
        <button aria-pressed={filter === 'due'} onClick={() => setFilter('due')}>Fällig {due}</button>
        <button aria-pressed={filter === 'todo'} onClick={() => setFilter('todo')}>Zu tun {todo.length}</button></div>}
      <ul className="rows">{shown.map(({ b, f, d }) => {
        const last = entriesOf(b.id, data.entries).filter(e => e.kind === 'fill').at(-1);
        return <li key={b.id}><button onClick={() => go({ p: 'barrel', id: b.id })}>
          <Drum level={f.levelNow} target={b.targetPct} />
          <span className="info"><strong>{b.name}</strong><Status light={f.light}>{f.text}</Status>
            {issues(b.id).map(i => <span className="flag" key={i.id}>{i.text}</span>)}
            <span className={d.member?.id === me.id ? 'me' : ''}>{who(d, me)}</span>
            <small>{last ? `Zuletzt befüllt am ${short(last.at)}` : 'Noch nicht befüllt'}{f.emptyAt && f.light !== 'red' ? `, leer etwa am ${short(f.emptyAt)}` : ''}</small></span>
        </button></li>; })}</ul>
      {!shown.length && !!rows.length && <p className="empty">{filter === 'mine' ? 'Dir ist gerade keine Tonne zugeordnet.' : filter === 'todo' ? 'An keiner Tonne gibt es Handlungsbedarf.' : 'Keine Tonne ist fällig.'}</p>}
      {!rows.length && <p className="empty">Lege die erste Tonne an, am besten direkt vor Ort. Dann übernimmt die App den Standort.</p>}
      <button className={rows.length ? 'second' : 'main'} onClick={() => go({ p: 'new' })}>Tonne anlegen</button>
    </main></>);
}

const pinsOf = (rows: Row[]): Pin[] => rows.filter(r => r.b.location).map(({ b, f }) => ({ id: b.id, name: b.name, loc: b.location!, light: f.light, sign: f.dueIn === null ? '?' : f.light === 'red' ? '!' : String(f.dueIn) }));
function MapPage({ rows, go }: Ctx) {
  const none = rows.filter(r => !r.b.location);
  return (<><Head title="Karte"><p>Die Zahl zeigt, in wie vielen Tagen die Tonne fällig ist.</p></Head>
    <RevierMap pins={pinsOf(rows)} onOpen={id => go({ p: 'barrel', id })} />
    {!!none.length && <main><h2>Noch ohne Standort</h2><ul className="log">{none.map(({ b }) => <li key={b.id}><strong>{b.name}</strong><button className="plain" onClick={() => go({ p: 'edit', id: b.id })}>Standort setzen</button></li>)}</ul></main>}</>);
}

function Detail({ b, data, me, admin, now, go, back, save }: Ctx & { b: Barrel }) {
  const [sheet, setSheet] = useState<'claim' | 'feed' | Entry | null>(null), [drop, setDrop] = useState<Issue | null>(null);
  const f = forecast(b, data.entries, data.config, now), d = duty(b, data.members, data.claims, data.entries, now);
  const claim = activeClaim(b, data.claims, data.entries, now), mine = claim?.memberId === me.id;
  const name = (id: string) => data.members.find(m => m.id === id)?.name ?? 'Unbekannt';
  const list = entriesOf(b.id, data.entries).reverse(), moves = data.moves.filter(m => m.barrelId === b.id).sort((x, y) => +y.at - +x.at);
  const mineIssues = data.issues.filter(i => i.barrelId === b.id).sort((x, y) => +y.at - +x.at), open = mineIssues.filter(isOpen), done = mineIssues.filter(i => i.doneBy);
  const issue = (i: Issue, x: Record<string, unknown>, ok: string) => save([{ type: 'update', col: 'issues', id: i.id, data: x }], ok);
  const c = data.config, base = barrelFeed(b, data.entries, c), today = feedOn(now, base, c), others = feedsOf(b, c).filter(x => x.id !== base);
  const plan = (change: Barrel['change'], ok: string) => { save([{ type: 'update', col: 'barrels', id: b.id, data: { change } }], ok); setSheet(null); };
  const take = (key: string) => {
    const old = data.claims.find(c => c.id === b.id), filled = old && fillSince(b.id, data.entries, old.createdAt);
    save([{ type: 'set', col: 'claims', id: b.id, data: { memberId: me.id, until: endOfDay(key), createdAt: new Date(), replacesEntry: filled?.id ?? null } }], 'Eingetragen. Alle sehen, dass du hinfährst.');
    setSheet(null);
  };
  const day = (n: number) => { const x = new Date(now); x.setDate(x.getDate() + n); return x; };
  return (<>
    <Head title={b.name} back={back} />
    <main>
      <section className="now"><Drum level={f.levelNow} target={b.targetPct} size={104} />
        <div><Status light={f.light}>{f.text}</Status>
          <p className="big">{f.levelNow === null ? 'Noch kein Füllstand' : f.levelNow < 1 ? 'Wahrscheinlich leer' : `Etwa ${Math.round(f.levelNow)} % voll`}</p>
          <p>{feedName(today, c)}, {b.liters} Liter, Ziel {b.targetPct} %</p>
          {f.levelNow !== null && <p>{f.learned >= 2 ? `Geschätzt aus ${f.learned} Messungen` : 'Noch wenig Daten, vorsichtig geschätzt'}</p>}</div></section>
      {b.change && <section className="issue"><h2>Umstellung auf {feedName(b.change.feedId, c)}</h2><p>Bis {short(startOfDay(b.change.by))} leer laufen lassen. Beim nächsten Befüllen wählst du, ob du umstellst oder noch einmal {feedName(today, c)} einfüllst.</p>
        <button className="plain" onClick={() => plan(null, 'Umstellung abgebrochen.')}>Umstellung abbrechen</button></section>}
      {open.map(i => <section className="issue" key={i.id}><h2>{i.text}</h2>
        <small>Gemeldet von {name(i.memberId)}, {long(i.at)}{i.pending ? ', wird noch übertragen' : ''}</small>
        <p>{i.takenBy ? i.takenBy === me.id ? 'Du kümmerst dich darum' : `${name(i.takenBy)} kümmert sich darum` : 'Noch kümmert sich niemand'}</p>
        <div className="pair">{i.takenBy === me.id ? <button className="second" onClick={() => issue(i, { takenBy: null }, 'Wieder freigegeben.')}>Doch nicht</button>
          : <button className="second" disabled={!!i.takenBy} onClick={() => issue(i, { takenBy: me.id }, 'Eingetragen. Alle sehen, dass du dich kümmerst.')}>Ich mache das</button>}
          <button className="second" onClick={() => issue(i, { doneBy: me.id, doneAt: new Date() }, 'Als erledigt markiert.')}>Erledigt</button></div>
        <button className="plain" onClick={() => setDrop(i)}>Löschen</button></section>)}
      <p className="duty">{who(d, me)}{d.why !== 'owner' && <small>Stammjäger ist {name(b.ownerId)}</small>}</p>
      <button className="main" onClick={() => go({ p: 'fill', id: b.id })}>Befüllen</button>
      <div className="pair">
        {mine ? <button className="second" onClick={() => save([{ type: 'delete', col: 'claims', id: b.id }], 'Ausgetragen. Der Stammjäger ist wieder zuständig.')}>Doch nicht</button>
          : <button className="second" disabled={!!claim} onClick={() => setSheet('claim')}>Ich fahre hin</button>}
        <button className="second" onClick={() => go({ p: 'level', id: b.id })}>Füllstand melden</button></div>
      <button className="second" onClick={() => go({ p: 'issue', id: b.id })}>Handlungsbedarf melden</button>
      {!b.change && !!others.length && <button className="second" onClick={() => setSheet('feed')}>Futter umstellen</button>}
      <h2>Verlauf</h2>
      <ul className="log">{list.map(e => <li key={e.id}><div><strong>{e.kind === 'fill' ? e.emptied ? `Futter umgestellt, auf ${e.after} % befüllt` : `Befüllt von ${e.before} auf ${e.after} %` : `Füllstand ${e.before} %`}</strong>
        <small>{long(e.at)}, {name(e.memberId)}{e.kg !== null ? `, ${num(e.kg)} kg ${feedName(e.feedId, data.config)}${e.oldFeedId ? `, gemischt mit ${feedName(e.oldFeedId, data.config)}` : ''}` : ''}{e.pending ? ', wird noch übertragen' : ''}</small>
        {e.note && <p>{e.note}</p>}</div>
        {(e.memberId === me.id || admin) && <button className="plain" onClick={() => setSheet(e)}>Löschen</button>}</li>)}
        {!list.length && <li>Noch keine Einträge.</li>}</ul>
      {!!done.length && <><h2>Erledigter Handlungsbedarf</h2><ul className="log">{done.map(i => <li key={i.id}><div><strong>{i.text}</strong>
        <small>Erledigt von {name(i.doneBy!)}{i.doneAt && `, ${long(i.doneAt)}`}</small></div><div className="stack"><button className="plain" onClick={() => issue(i, { doneBy: null, doneAt: null }, 'Wieder offen.')}>Wieder öffnen</button><button className="plain" onClick={() => setDrop(i)}>Löschen</button></div></li>)}</ul></>}
      <h2>Standort</h2>
      <p>{b.location ? `${b.location.lat.toFixed(5)}, ${b.location.lng.toFixed(5)}` : 'Noch nicht gesetzt.'}</p>
      {moves.map(m => <p key={m.id}><small>Versetzt am {long(m.at)} von {name(m.memberId)}{m.from && `, vorher ${m.from.lat.toFixed(5)}, ${m.from.lng.toFixed(5)}`}</small></p>)}
      <button className="second" onClick={() => go({ p: 'edit', id: b.id })}>Tonne bearbeiten oder versetzen</button>
    </main>
    {drop && <Sheet title="Handlungsbedarf löschen?" onClose={() => setDrop(null)}>
      <p>„{drop.text}“ verschwindet bei allen Jägern und lässt sich nicht wiederherstellen.</p>
      <button className="main" onClick={() => { save([{ type: 'delete', col: 'issues', id: drop.id }], 'Handlungsbedarf gelöscht.'); setDrop(null); }}>Endgültig löschen</button></Sheet>}
    {sheet === 'claim' && <Sheet title="Wann fährst du hin?" onClose={() => setSheet(null)}>
      <button className="main" onClick={() => take(dayKey(now))}>Heute</button>
      <button className="second" onClick={() => take(dayKey(day(1)))}>Morgen</button>
      <button className="second" onClick={() => take(dayKey(day(2)))}>{day(2).toLocaleDateString('de-DE', { weekday: 'long' })}</button>
      <label>Anderer Tag<input type="date" min={dayKey(now)} max={dayKey(day(21))} onChange={e => { const k = e.target.value; if (k >= dayKey(now) && k <= dayKey(day(21))) take(k); }} /></label></Sheet>}
    {sheet === 'feed' && <ChangeSheet feeds={others} from={feedName(base, c)} today={dayKey(now)} onClose={() => setSheet(null)} onSave={x => plan(x, 'Umstellung geplant.')} />}
    {sheet && typeof sheet === 'object' && <Sheet title="Eintrag löschen?" onClose={() => setSheet(null)}>
      <p>Die App rechnet dann ohne diesen Eintrag vom {long(sheet.at)}.</p>
      <button className="main" onClick={() => { save([{ type: 'update', col: 'entries', id: sheet.id, data: { voidedBy: me.id } }], 'Eintrag gelöscht.'); setSheet(null); }}>Eintrag löschen</button></Sheet>}
  </>);
}

const issueOp = (barrelId: string, memberId: string, text: string): Op => ({ type: 'set', col: 'issues', id: newId(), data: { barrelId, memberId, at: new Date(), text, takenBy: null, doneBy: null, doneAt: null } });
const NoteField = ({ note, setNote, todo, setTodo }: { note: string; setNote: (s: string) => void; todo: boolean; setTodo: (b: boolean) => void }) => <>
  <label>Notiz (freiwillig)<textarea rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
  {note.trim() && <label className="check"><input type="checkbox" checked={todo} onChange={e => setTodo(e.target.checked)} />Handlungsbedarf, alle informieren</label>}</>;

function Report({ b, me, back, save }: Ctx & { b: Barrel }) {
  const [text, setText] = useState('');
  return (<><Head title={`Handlungsbedarf ${b.name}`} back={back} /><main>
    <p>Alle Jäger werden informiert. Der Punkt bleibt offen, bis ihn jemand erledigt.</p>
    <div className="chips">{['Tonne defekt', 'Futter verdorben'].map(t => <button key={t} aria-pressed={text === t} onClick={() => setText(t)}>{t}</button>)}</div>
    <label>Was ist zu tun?<textarea rows={3} maxLength={500} value={text} onChange={e => setText(e.target.value)} /></label>
    <button className="main" disabled={!text.trim()} onClick={() => { save([issueOp(b.id, me.id, text.trim())], 'Handlungsbedarf gemeldet.'); back(); }}>Handlungsbedarf melden</button></main></>);
}

function ChangeSheet({ feeds, from, today, onClose, onSave }: { feeds: Config['feeds']; from: string; today: string; onClose: () => void; onSave: (x: { feedId: string; by: string }) => void }) {
  const [feedId, setFeed] = useState(feeds[0].id), [by, setBy] = useState('');
  return <Sheet title="Futter umstellen" onClose={onClose}>
    <label>Neues Futter<select value={feedId} onChange={e => setFeed(e.target.value)}>{feeds.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    <label>Tonne soll spätestens leer sein am<input type="date" min={today} value={by} onChange={e => setBy(e.target.value)} /></label>
    <p>Bis dahin fordert die App nicht mehr zum Nachfüllen auf. {from} kann aufgebraucht werden.</p>
    <button className="main" disabled={!by || by < today} onClick={() => onSave({ feedId, by })}>Umstellung planen</button></Sheet>;
}

function Fill({ b, data, me, now, back, save }: Ctx & { b: Barrel }) {
  const c = data.config, cur = barrelFeed(b, data.entries, c), change = b.change ?? null, choices = feedsOf(b, c), list = choices.some(f => f.id === cur) ? choices : [...c.feeds.filter(f => f.id === cur), ...choices];
  // Bei geplanter Umstellung: umstellen, noch einmal befüllen oder noch nicht entschieden
  const [way, setWay] = useState<'swap' | 'again' | null>(null), [picked, setPicked] = useState(cur), base = change ? (way === 'swap' ? change.feedId : cur) : picked, swap = base !== cur;
  const tip = suggest(b, data.entries, base, c, now), feedId = tip.feedId, name = (id: string) => feedName(feedOn(now, id, c), c);
  const rest = change ? Math.min(b.targetPct, Math.max(5, Math.ceil(forecast(b, data.entries, c, now).rate * daysBetween(now, startOfDay(change.by)) / 5) * 5)) : b.targetPct;
  const [before, setBefore] = useState<number | null>(null), [after, setAfter] = useState(b.targetPct);
  const [mixOld, setMixOld] = useState(true), [kgText, setKg] = useState<string | null>(null), [note, setNote] = useState(''), [todo, setTodo] = useState(false);
  const canMix = !!tip.oldId && !swap, oldId = canMix && mixOld ? tip.oldId : null, oldPct = 100 - c.transitionPct;
  // Bei einer Umstellung kommt das alte Futter heraus, es zählt also die ganze Füllung
  const start = swap ? 0 : before ?? 0, auto = kgFor(b.liters, start, after, density(feedId, oldId, oldPct, c));
  const kg = kgText === null ? auto : parseNum(kgText);
  const problem = change && !way ? 'Wähle zuerst, wie es weitergeht.' : before === null ? 'Stelle zuerst ein, wie voll die Tonne war.' : after <= start ? 'Nach dem Befüllen muss mehr drin sein als vorher.' : kg === null || kg <= 0 || kg > 5000 ? 'Prüfe die Menge in kg.' : '';
  const submit = () => {
    if (problem) return;
    const at = new Date(), leftover = swap && before! > 0, ops: Op[] = [];
    if (leftover) ops.push({ type: 'set', col: 'entries', id: newId(), data: { barrelId: b.id, memberId: me.id, at: new Date(+at - 1000), kind: 'level', before, after: null, feedId: null, kg: null, note: '', voidedBy: null } });
    ops.push({ type: 'set', col: 'entries', id: newId(), data: { barrelId: b.id, memberId: me.id, at, kind: 'fill', before: leftover ? 0 : before, after, feedId, oldFeedId: oldId, oldPct: oldId ? oldPct : null, kg, parts: partsFor(kg!, feedId, oldId, oldPct, c), emptied: leftover, note: note.trim(), voidedBy: null } });
    if (swap || b.feedId !== base) ops.push({ type: 'update', col: 'barrels', id: b.id, data: swap ? { feedId: base, change: null } : { feedId: base } });
    if (todo && note.trim()) ops.push(issueOp(b.id, me.id, note.trim()));
    save(ops, swap ? `${b.name}: auf ${name(base)} umgestellt.` : `${b.name}: Befüllung gespeichert.`);
    back();
  };
  return (<><Head title={`${b.name} befüllen`} back={back} /><main>
    {change && <fieldset className="ways"><legend>Wie geht es weiter?</legend>
      <label className="check"><input type="radio" name="way" checked={way === 'swap'} onChange={() => { setWay('swap'); setAfter(b.targetPct); }} />Jetzt auf {name(change.feedId)} umstellen</label>
      <label className="check"><input type="radio" name="way" checked={way === 'again'} onChange={() => { setWay('again'); setAfter(rest); }} />Noch einmal mit {name(cur)} befüllen</label>
      {way === 'again' && change.by > dayKey(now) && <p className="hint">Bis zur Umstellung am {short(startOfDay(change.by))} reichen etwa {rest} %.</p>}</fieldset>}
    <Slider label="So voll war sie vorher" value={before} onChange={setBefore} liters={b.liters} />
    {swap && <p className="notice">{before ? `Nimm zuerst den Rest ${name(cur)} heraus. Die Tonne muss für ${name(base)} leer sein.` : `Die Tonne muss für ${name(base)} ganz leer sein.`}</p>}
    <Slider label="So voll ist sie jetzt" value={after} onChange={setAfter} liters={b.liters} target={b.targetPct} />
    <div className="pair">{change || list.length < 2 ? <div className="fixed"><span>Futter</span><strong>{feedName(feedId, c)}</strong></div> : <label>Futter<select value={picked} onChange={e => setPicked(e.target.value)}>{list.map(f => <option key={f.id} value={f.id}>{name(f.id)}</option>)}</select></label>}
      <label>Menge in kg<input inputMode="decimal" value={kgText ?? (before === null ? '' : num(auto))} placeholder="wird berechnet" onChange={e => setKg(e.target.value || null)} /></label></div>
    {canMix && <label className="check"><input type="checkbox" checked={mixOld} onChange={e => setMixOld(e.target.checked)} />Futterwechsel: {num(oldPct)} % {feedName(tip.oldId, c)} untermischen</label>}
    {!problem && <p className="hint">{Object.entries(partsFor(kg!, feedId, oldId, oldPct, c)).map(([k, v]) => `${num(Math.round(v * 10) / 10)} kg ${c.components.find(x => x.id === k)?.name ?? k}`).join(', ')}</p>}
    <NoteField {...{ note, setNote, todo, setTodo }} />
    <div className="dock">{problem && <p className="hint">{problem}</p>}<button className="main" disabled={!!problem} onClick={submit}>{swap ? 'Umstellung speichern' : 'Befüllung speichern'}</button></div>
  </main></>);
}

function Level({ b, me, back, save }: Ctx & { b: Barrel }) {
  const [v, setV] = useState<number | null>(null), [note, setNote] = useState(''), [todo, setTodo] = useState(false);
  return (<><Head title={`Füllstand ${b.name}`} back={back} /><main>
    <Slider label="So voll ist sie gerade" value={v} onChange={setV} liters={b.liters} hint="Jede Meldung hilft der App, besser zu schätzen, wie lange eine Füllung reicht." />
    <NoteField {...{ note, setNote, todo, setTodo }} />
    <button className="main" disabled={v === null} onClick={() => {
      save([{ type: 'set', col: 'entries', id: newId(), data: { barrelId: b.id, memberId: me.id, at: new Date(), kind: 'level', before: v, after: null, feedId: null, kg: null, note: note.trim(), voidedBy: null } }, ...(todo && note.trim() ? [issueOp(b.id, me.id, note.trim())] : [])], `${b.name}: Füllstand gespeichert.`);
      back();
    }}>Füllstand speichern</button></main></>);
}

function Edit({ b, data, me, admin, rows, back, save, backend, toast }: Ctx & { b?: Barrel }) {
  const [name, setName] = useState(b?.name ?? ''), [liters, setLiters] = useState(b ? num(b.liters) : ''), [target, setTarget] = useState(b?.targetPct ?? 75);
  const [owner, setOwner] = useState(b?.ownerId ?? me.id), [loc, setLoc] = useState<Loc | null>(b?.location ?? null), [gps, setGps] = useState(''), [ask, setAsk] = useState(false), [kill, setKill] = useState<string | null>(null), [busy, setBusy] = useState(false), [onMap, setOnMap] = useState(false);
  const all = baseFeeds(data.config), [feed, setFeed] = useState(b ? barrelFeed(b, data.entries, data.config) : all[0].id), [fits, setFits] = useState<string[]>(b?.feedIds?.length ? b.feedIds : all.map(f => f.id));
  const l = parseNum(liters), ok = name.trim() && l && l > 0 && l <= 5000;
  const locate = () => {
    if (!navigator.geolocation) return setGps('Dieses Gerät kann den Standort nicht bestimmen.');
    setGps('Standort wird bestimmt.');
    navigator.geolocation.getCurrentPosition(
      p => { setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }); setGps(`Standort übernommen, auf etwa ${Math.round(p.coords.accuracy)} m genau.`); },
      e => setGps(e.code === 1 ? 'Der Standort ist für diese App nicht freigegeben. Erlaube ihn in den Einstellungen des Handys.' : 'Der Standort wurde nicht gefunden. Versuch es unter freiem Himmel noch einmal.'),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
  };
  const submit = () => {
    const id = b?.id ?? newId(), moved = b && loc && (b.location?.lat !== loc.lat || b.location?.lng !== loc.lng), base = { name: name.trim(), liters: l, targetPct: target, ownerId: owner, location: loc, feedId: feed, feedIds: all.every(f => f.id === feed || fits.includes(f.id)) ? null : [...new Set([feed, ...fits])] };
    const ops: Op[] = [b ? { type: 'update', col: 'barrels', id, data: base } : { type: 'set', col: 'barrels', id, data: { ...base, active: true, createdBy: me.id, createdAt: new Date() } }];
    if (moved) ops.push({ type: 'set', col: 'moves', id: newId(), data: { barrelId: id, memberId: me.id, at: new Date(), from: b.location, to: loc } });
    save(ops, b ? 'Tonne gespeichert.' : 'Tonne angelegt. Melde jetzt noch den Füllstand.'); back();
  };
  return (<><Head title={b ? 'Tonne bearbeiten' : 'Tonne anlegen'} back={back} /><main>
    <label>Name<input value={name} maxLength={60} placeholder="zum Beispiel Alte Eiche" onChange={e => setName(e.target.value)} /></label>
    <label>Fassungsvermögen in Litern<input inputMode="decimal" value={liters} placeholder="zum Beispiel 30 oder 120" onChange={e => setLiters(e.target.value)} /></label>
    <Slider label="Bis hierhin wird sie gefüllt" value={target} min={5} onChange={setTarget} liters={l ?? 0} hint="Große Tonnen müssen nicht voll werden. Die Ampel richtet sich nach diesem Ziel." />
    <label>Stammjäger<select value={owner} disabled={!!b && !admin} onChange={e => setOwner(e.target.value)}>{data.members.filter(m => m.active || m.id === owner).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
      {b && !admin && <small>Den Stammjäger kann nur der Admin ändern.</small>}</label>
    <label>Aktuelles Futter<select value={feed} disabled={!!b?.change} onChange={e => setFeed(e.target.value)}>{all.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select>{b?.change && <small>Während einer geplanten Umstellung gesperrt.</small>}</label>
    <fieldset className="ways"><legend>Geeignet für</legend><p>Welche Sorten passen durch die Löcher, ohne herauszurieseln?</p>{all.map(f => <label className="check" key={f.id}><input type="checkbox" checked={f.id === feed || fits.includes(f.id)} disabled={f.id === feed || f.id === b?.change?.feedId} onChange={e => setFits(e.target.checked ? [...fits, f.id] : fits.filter(x => x !== f.id))} />{f.name}</label>)}</fieldset>
    <fieldset className="loc"><legend>Standort</legend><p role="status">{gps || (loc ? `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}` : 'Noch nicht gesetzt. Stell dich direkt neben die Tonne.')}</p>
      <button type="button" className="second" onClick={locate}>{loc ? 'Hierher versetzen' : 'Aktuellen Standort übernehmen'}</button>
      {onMap ? <><p>Tippe auf die Stelle oder ziehe die Markierung dorthin.</p><RevierMap pins={pinsOf(rows.filter(r => r.b.id !== b?.id))} pick={loc} onPick={x => { setLoc(x); setGps(''); }} /></>
        : <button type="button" className="second" onClick={() => setOnMap(true)}>Auf der Karte setzen</button>}</fieldset>
    <button className="main" disabled={!ok} onClick={submit}>{b ? 'Tonne speichern' : 'Tonne anlegen'}</button>
    {b && admin && <button className="plain" onClick={() => setAsk(true)}>{b.active ? 'Tonne stilllegen' : 'Tonne wieder in Betrieb nehmen'}</button>}
    {b && admin && !b.active && <button className="plain danger" onClick={() => setKill('')}>Tonne endgültig löschen</button>}
    {kill !== null && b && <Sheet title={`${b.name} endgültig löschen?`} onClose={() => { if (!busy) setKill(null); }}>
      <p>Die Tonne verschwindet mit allen Befüllungen, Füllständen, Standorten und Meldungen, auch aus Auswertung und Lagerberechnung. <strong>Das lässt sich nicht rückgängig machen.</strong></p>
      <label>Tippe zur Bestätigung den Namen der Tonne ein<input value={kill} autoComplete="off" placeholder={b.name} onChange={e => setKill(e.target.value)} /></label>
      <button className="main dangerous" disabled={busy || kill.trim().toLowerCase() !== b.name.trim().toLowerCase()} onClick={() => { setBusy(true); backend.deleteBarrel(b.id).then(() => toast(`${b.name} wurde endgültig gelöscht.`), e => { toast((e as Error).message); setKill(null); setBusy(false); }); }}>{busy ? 'Wird gelöscht' : 'Endgültig löschen'}</button></Sheet>}
    {ask && b && <Sheet title={b.active ? `${b.name} stilllegen?` : `${b.name} wieder nutzen?`} onClose={() => setAsk(false)}>
      <p>{b.active ? 'Sie verschwindet aus Liste und Karte. Alle Einträge bleiben erhalten. Danach kannst du sie auch endgültig löschen.' : 'Sie erscheint wieder in der Liste.'}</p>
      <button className="main" onClick={() => { save([{ type: 'update', col: 'barrels', id: b.id, data: { active: !b.active } }], b.active ? 'Tonne stillgelegt.' : 'Tonne ist wieder in Betrieb.'); setAsk(false); back(); }}>{b.active ? 'Stilllegen' : 'Wieder nutzen'}</button></Sheet>}
  </main></>);
}

function PushBox({ backend, push, setPush, toast, admin, oldRules }: Pick<Ctx, 'backend' | 'push' | 'setPush' | 'toast' | 'admin' | 'oldRules'>) {
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<void>, ok: string) => { setBusy(true); work().then(() => toast(ok), e => toast((e as Error).message)).finally(() => { setBusy(false); backend.pushState().then(setPush); }); };
  const text: Record<PushState, string> = {
    soon: 'Push-Nachrichten werden gerade eingerichtet und kommen in Kürze.',
    install: 'Auf dem iPhone geht Push nur in der installierten App. Tippe in Safari auf „Teilen“, dann auf „Zum Home-Bildschirm“, und öffne die App von dort.',
    unsupported: 'Dieser Browser kann keine Push-Nachrichten empfangen.',
    denied: 'Mitteilungen sind für diese App gesperrt. Erlaube sie in den Einstellungen des Handys und öffne die App neu.',
    off: 'Du bekommst eine Nachricht, wenn Tonnen fällig sind oder jemand Handlungsbedarf meldet. Nachts bleibt es ruhig.',
    on: 'Auf diesem Handy eingeschaltet. Fällige Tonnen kommen einmal am Tag, Handlungsbedarf sofort, nachts bleibt es ruhig.',
  };
  return <><h2>Push-Nachrichten</h2>
    {admin && oldRules && <p className="err">Die Zugriffsregeln in Firebase sind veraltet. Neue Funktionen wie das Futterlager gehen erst, wenn du sie aktualisiert hast.</p>}
    <p>{text[push]}</p>
    {push === 'off' && <button className="main" disabled={busy} onClick={() => run(() => backend.pushOn(), 'Eingeschaltet. Gleich kommt eine Testnachricht.')}>{busy ? 'Einen Moment' : 'Push einschalten'}</button>}
    {push === 'on' && <div className="pair"><button className="second" disabled={busy} onClick={() => run(() => backend.pushTest(), 'Testnachricht ist unterwegs.')}>Testnachricht</button><button className="second" disabled={busy} onClick={() => run(() => backend.pushOff(), 'Push ausgeschaltet.')}>Ausschalten</button></div>}</>;
}

function More({ data, me, admin, now, go, save, toast, logout, backend, push, setPush, oldRules }: Ctx) {
  const today = dayKey(now), a = me.absence && me.absence.until >= today ? me.absence : null, others = data.members.filter(m => m.active && m.id !== me.id);
  const [from, setFrom] = useState(a?.from ?? today), [until, setUntil] = useState(a?.until ?? ''), [sub, setSub] = useState(a?.substituteId ?? ''), [ask, setAsk] = useState(false);
  const retired = data.barrels.filter(b => !b.active);
  const set = (absence: Member['absence'], t: string) => save([{ type: 'update', col: 'members', id: me.id, data: { absence } }], t);
  const german = (k: string) => k.split('-').reverse().join('.');
  return (<><Head title={me.name}><p>{admin ? 'Admin' : 'Jäger'}</p></Head><main>
    <button className="second" onClick={() => go({ p: 'stats' })}>Auswertung</button>
    <PushBox {...{ backend, push, setPush, toast, admin, oldRules }} />
    <h2>Abwesenheit</h2>
    {a ? <><p>Vom {german(a.from)} bis {german(a.until)} vertritt dich {data.members.find(m => m.id === a.substituteId)?.name}.</p>
      <button className="second" onClick={() => set(null, 'Abwesenheit beendet.')}>Abwesenheit beenden</button></>
      : !others.length ? <p>Sobald weitere Jäger dabei sind, kannst du hier eine Vertretung eintragen.</p> : <>
      <p>Trag eine Vertretung ein, die sich um deine Tonnen kümmert, solange du weg bist.</p>
      <div className="pair"><label>Von<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label><label>Bis<input type="date" min={from} value={until} onChange={e => setUntil(e.target.value)} /></label></div>
      <label>Vertretung<select value={sub} onChange={e => setSub(e.target.value)}><option value="">Bitte wählen</option>{others.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <button className="second" disabled={!from || !until || !sub} onClick={() => until < from || until < today ? toast('Das Ende liegt vor dem Beginn oder in der Vergangenheit.') : set({ from, until, substituteId: sub }, 'Vertretung eingetragen.')}>Vertretung eintragen</button></>}
    {admin && <><h2>Verwaltung</h2><button className="second" onClick={() => go({ p: 'hunters' })}>Jäger und Einladungen</button><button className="second" onClick={() => go({ p: 'plan' })}>Futterplan und Mischungen</button><button className="second" onClick={() => go({ p: 'settings' })}>Benachrichtigungen und Verbrauch</button></>}
    {!!retired.length && <><h2>Stillgelegte Tonnen</h2><ul className="log">{retired.map(b => <li key={b.id}><strong>{b.name}</strong><button className="plain" onClick={() => go({ p: 'edit', id: b.id })}>Ansehen</button></li>)}</ul></>}
    <h2>Konto</h2><button className="second" onClick={() => setAsk(true)}>Abmelden</button>
    {ask && <Sheet title="Abmelden?" onClose={() => setAsk(false)}><p>Zum Anmelden brauchst du wieder deine E-Mail und dein Passwort.</p><button className="main" onClick={() => { setAsk(false); logout(); }}>Abmelden</button></Sheet>}
  </main></>);
}

function Hunters({ data, me, back, save, toast }: Ctx) {
  const [name, setName] = useState(''), [inv, setInv] = useState<{ name: string; code: string } | null>(null);
  const invite = (id: string, n: string, extra: Op[] = []) => {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', code = [...crypto.getRandomValues(new Uint8Array(10))].map(x => abc[x % 32]).join('');
    save([...extra, { type: 'set', col: 'invites', id: code, data: { memberId: id, usedBy: null, expiresAt: new Date(Date.now() + 14 * 86_400_000) } }], 'Einladung erstellt.');
    setInv({ name: n, code });
  };
  const add = () => { const id = newId(); invite(id, name.trim(), [{ type: 'set', col: 'members', id, data: { name: name.trim(), role: 'jaeger', active: true, absence: null } }]); setName(''); };
  const nice = inv ? inv.code.slice(0, 5) + '-' + inv.code.slice(5) : '';
  const text = inv ? `Hallo ${inv.name}, hier ist dein Zugang zur App „Futtertonnen“:\n\n1. Öffne ${import.meta.env.MODE === 'demo' ? 'https://eure-app.web.app' : location.origin + location.pathname}\n2. Füge die Seite zum Startbildschirm hinzu und öffne sie von dort.\n3. Tippe auf „Ich habe einen Einladungscode“ und gib diesen Code ein: ${nice}\n4. Lege dein Passwort fest. Danach meldest du dich mit E-Mail und Passwort an.\n\nDer Code gilt 14 Tage und nur einmal.` : '';
  const toggle = (m: Member) => {
    const n = data.barrels.filter(b => b.active && b.ownerId === m.id).length;
    if (m.active && n) return toast(`${m.name} ist noch Stammjäger von ${n} ${n === 1 ? 'Tonne' : 'Tonnen'}. Gib sie zuerst an jemand anderen ab.`);
    save([{ type: 'update', col: 'members', id: m.id, data: { active: !m.active } }], m.active ? `${m.name} hat keinen Zugang mehr.` : `${m.name} hat wieder Zugang.`);
  };
  return (<><Head title="Jäger" back={back} /><main>
    <ul className="log">{[...data.members].sort((x, y) => x.name.localeCompare(y.name, 'de')).map(m => <li key={m.id}><div><strong>{m.name}</strong><small>{!m.active ? 'Gesperrt' : m.role === 'admin' ? 'Admin' : 'Jäger'}</small>
      <div className="acts">{m.active && <button className="plain" onClick={() => invite(m.id, m.name)}>Neuen Code erstellen</button>}
        {m.id !== me.id && <><button className="plain" onClick={() => save([{ type: 'update', col: 'members', id: m.id, data: { role: m.role === 'admin' ? 'jaeger' : 'admin' } }], 'Rolle geändert.')}>{m.role === 'admin' ? 'Admin-Rechte entziehen' : 'Zum Admin machen'}</button>
          <button className="plain" onClick={() => toggle(m)}>{m.active ? 'Sperren' : 'Wieder freigeben'}</button></>}</div></div></li>)}</ul>
    <h2>Jäger einladen</h2>
    <label>Name<input value={name} maxLength={40} onChange={e => setName(e.target.value)} /></label>
    <button className="main" disabled={!name.trim()} onClick={add}>Einladung erstellen</button>
    {inv && <Sheet title={`Einladung für ${inv.name}`} close="Fertig" onClose={() => setInv(null)}><p className="code">{nice}</p><p>Schick den Text an {inv.name}. Der Code wird später nicht noch einmal angezeigt.</p><textarea readOnly rows={6} value={text} />
      <button className="main" onClick={() => navigator.share ? navigator.share({ text }).catch(() => {}) : navigator.clipboard.writeText(text).then(() => toast('Text kopiert.'), () => toast('Kopieren ging nicht. Markiere den Text von Hand.'))}>{'share' in navigator ? 'Einladung teilen' : 'Text kopieren'}</button></Sheet>}
  </main></>);
}

export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const HOURS = Array.from({ length: 24 }, (_, i) => i), HALVES = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
function Settings({ data, back, save }: Ctx) {
  const c = data.config, [v, setV] = useState({ l: num(1 / c.litersPerDay), y: num(c.yellowDays), f: c.winterFrom, t: c.winterTo, at: c.dailyAt, qf: c.quietFrom, qt: c.quietTo });
  const day = (s: string, min: number) => { const n = parseNum(s); return n !== null && n >= min && n <= 90 ? n : null; };
  const l = day(v.l, 0.05), y = day(v.y, 0), clash = isQuiet(new Date(2026, 0, 1, ...(v.at.split(':').map(Number) as [number, number])), { quietFrom: v.qf, quietTo: v.qt });
  const month = (k: 'f' | 't', label: string) => <label>{label}<select value={v[k]} onChange={e => setV({ ...v, [k]: +e.target.value })}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>;
  const hour = (k: 'qf' | 'qt', label: string) => <label>{label}<select value={v[k]} onChange={e => setV({ ...v, [k]: +e.target.value })}>{HOURS.map(h => <option key={h} value={h}>{h} Uhr</option>)}</select></label>;
  return (<><Head title="Benachrichtigungen und Verbrauch" back={back} /><main>
    <h2>Push-Nachrichten</h2>
    <label>Tägliche Prüfung der Tonnen<select value={v.at} onChange={e => setV({ ...v, at: e.target.value })}>{HALVES.map(h => <option key={h} value={h}>{h} Uhr</option>)}</select></label>
    <div className="pair">{hour('qf', 'Nachtruhe ab')}{hour('qt', 'Nachtruhe bis')}</div>
    {clash ? <p className="err">Die tägliche Prüfung liegt in der Nachtruhe. Wähle eine andere Uhrzeit.</p> : <p>{v.qf === v.qt ? 'Keine Nachtruhe: Handlungsbedarf kommt rund um die Uhr sofort.' : 'Handlungsbedarf kommt sofort, während der Nachtruhe erst danach.'} Die Zeiten gelten für alle Jäger.</p>}
    <label>Gelb ab so vielen Tagen vor dem Fälligwerden<input inputMode="numeric" value={v.y} onChange={e => setV({ ...v, y: e.target.value })} /></label>
    <h2>Futterverbrauch</h2><p>Diese Annahme gilt für jede Tonne, bis die App dort genug Messungen hat.</p>
    <label>1 Liter reicht für so viele Tage<input inputMode="decimal" value={v.l} onChange={e => setV({ ...v, l: e.target.value })} /></label>
    <p>Beginnt oder endet der Winter, schätzt die App vorsichtiger, bis neue Messungen da sind.</p>
    <div className="pair">{month('f', 'Winter ab')}{month('t', 'Winter bis Ende')}</div>
    <button className="main" disabled={!l || y === null || clash} onClick={() => { const cfg: Partial<Config> = { litersPerDay: 1 / l!, yellowDays: y!, winterFrom: v.f, winterTo: v.t, dailyAt: v.at, quietFrom: v.qf, quietTo: v.qt };
      save([{ type: 'update', col: 'config', id: 'app', data: cfg }], 'Einstellungen gespeichert.'); back(); }}>Einstellungen speichern</button>
  </main></>);
}

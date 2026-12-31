import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword, getAuth, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, type Auth,
} from 'firebase/auth';
import {
  clearIndexedDbPersistence, collection, doc, getDocFromServer, getDocsFromServer, initializeFirestore, onSnapshot, persistentLocalCache, persistentMultipleTabManager,
  query, terminate, Timestamp, where, writeBatch, type Firestore,
} from 'firebase/firestore';
import { firebaseConfig } from './firebase-config';
import { dropToken, fetchToken, pushState, savedToken } from './push';
import { fullConfig } from './feed';
import { defaultConfig, newId, type Backend, type Data, type Op, type State } from './types';

const plain = (v: unknown): unknown =>
  v instanceof Timestamp ? v.toDate()
    : Array.isArray(v) ? v.map(plain)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;

const authText = (code?: string) => ({
  'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht.',
  'auth/wrong-password': 'E-Mail oder Passwort stimmt nicht.',
  'auth/user-not-found': 'E-Mail oder Passwort stimmt nicht.',
  'auth/invalid-email': 'Diese E-Mail-Adresse ist nicht gültig.',
  'auth/missing-email': 'Gib deine E-Mail-Adresse ein.',
  'auth/weak-password': 'Das Passwort ist zu einfach. Nimm mindestens 8 Zeichen.',
  'auth/password-does-not-meet-requirements': 'Das Passwort ist zu einfach. Nimm mindestens 8 Zeichen, auch Zahlen.',
  'auth/too-many-requests': 'Zu viele Versuche. Warte ein paar Minuten.',
  'auth/network-request-failed': 'Keine Verbindung. Für die Anmeldung brauchst du einmal Netz.',
  'auth/operation-not-allowed': 'In Firebase muss unter Authentication die Methode „E-Mail/Passwort“ aktiviert sein.',
  'auth/user-disabled': 'Dieses Konto ist gesperrt. Wende dich an den Admin.',
}[code ?? ''] ?? 'Das hat nicht geklappt. Versuch es noch einmal.');

export function firebaseBackend(): Backend {
  let app: FirebaseApp, me = '', oldRules = false, db: Firestore, auth: Auth, uid = '', joining = false, emit: (s: State) => void = () => {};
  const batchOf = (ops: Op[]) => {
    const b = writeBatch(db);
    for (const o of ops) {
      const ref = doc(db, o.col, o.id);
      if (o.type === 'set') b.set(ref, o.data);
      else if (o.type === 'update') b.update(ref, o.data);
      else b.delete(ref);
    }
    return b.commit();
  };

  let running = false;
  function listen(meId: string) {
    if (running) return;
    running = true;
    me = meId;
    setTimeout(() => renewToken().catch(() => {}), 4000);
    const part: Partial<Data> = {};
    const push = () => {
      if (part.members && part.barrels && part.entries && part.claims && part.moves && part.issues && part.stock && part.config)
        emit({ phase: 'ready', meId, data: { ...part } as Data, oldRules });
    };
    const fail = (e: { code?: string }) =>
      emit(e.code === 'permission-denied' ? { phase: 'blocked' } : { phase: 'error', message: 'Die Daten konnten nicht geladen werden. Bitte lade die App neu.' });
    const since = new Date(Date.now() - 400 * 86_400_000);
    for (const c of ['members', 'barrels', 'entries', 'claims', 'moves'] as const) {
      const ref = collection(db, c);
      onSnapshot(c === 'entries' ? query(ref, where('at', '>', since)) : ref, { includeMetadataChanges: true }, s => {
        // Ohne Netz und ohne gespeicherte Daten ist eine leere Liste keine Aussage
        if (s.metadata.fromCache && s.empty && !part[c] && c === 'members') { emit({ phase: 'offline' }); return; }
        (part as Record<string, unknown>)[c] = s.docs.map(d => ({ ...(plain(d.data({ serverTimestamps: 'estimate' })) as object), id: d.id, pending: d.metadata.hasPendingWrites }));
        push();
      }, fail);
    }
    // Fehlen die neuen Regeln noch, läuft der Rest der App normal weiter
    for (const c of ['issues', 'stock'] as const)
      onSnapshot(collection(db, c), { includeMetadataChanges: true }, s => {
        (part as Record<string, unknown>)[c] = s.docs.map(d => ({ ...(plain(d.data()) as object), id: d.id, pending: d.metadata.hasPendingWrites }));
        push();
      }, () => { oldRules = true; part[c] = []; push(); });
    onSnapshot(doc(db, 'config', 'app'), s => {
      if (s.exists()) { part.config = fullConfig(plain(s.data()) as object); push(); }
    }, fail);
  }

  /** Vor der Anmeldung: Ist die App schon eingerichtet? */
  const askSetup = (whenDone: 'login' | 'code') =>
    getDocFromServer(doc(db, 'config', 'setup'))
      .then(x => { if (!running && !joining) emit({ phase: x.exists() ? whenDone : 'setup' }); })
      .catch(e => { if (!running) emit(e.code === 'permission-denied' ? { phase: 'error', message: 'Die Zugriffsregeln fehlen noch in Firebase. Füge den Inhalt der Datei firestore.rules in der Firebase-Konsole unter Firestore, Regeln ein.' } : { phase: 'offline' }); });

  function watchAccount() {
    onSnapshot(doc(db, 'accounts', uid), { includeMetadataChanges: true }, s => {
      // Erst weitermachen, wenn der Server die Verknüpfung bestätigt hat
      if (s.metadata.hasPendingWrites) return;
      if (s.exists()) return listen(s.data().memberId);
      if (joining) return;
      if (s.metadata.fromCache) return emit({ phase: 'offline' });
      askSetup('code');
    }, () => { if (auth.currentUser) emit({ phase: 'error', message: 'Die Anmeldung konnte nicht geprüft werden. Bitte lade die App neu.' }); });
  }

  /** Neues Konto; gibt es die E-Mail schon, reicht das richtige Passwort */
  async function account(email: string, password: string) {
    try { uid = (await createUserWithEmailAndPassword(auth, email, password)).user.uid; }
    catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== 'auth/email-already-in-use') throw new Error(authText(code));
      try { uid = (await signInWithEmailAndPassword(auth, email, password)).user.uid; }
      catch { throw new Error('Zu dieser E-Mail gibt es schon ein Konto, aber das Passwort stimmt nicht.'); }
    }
  }
  async function checkInvite(code: string) {
    let s;
    try { s = await getDocFromServer(doc(db, 'invites', code || '-')); }
    catch { throw new Error('Keine Verbindung. Für die Anmeldung brauchst du einmal Netz.'); }
    const v = s.data();
    if (!v) throw new Error('Diesen Code gibt es nicht. Prüfe die Eingabe.');
    if (v.usedBy) throw new Error('Dieser Code wurde schon benutzt. Lass dir einen neuen geben.');
    if (v.expiresAt.toDate() < new Date()) throw new Error('Dieser Code ist abgelaufen. Lass dir einen neuen geben.');
    return v.memberId as string;
  }
  const link = (code: string, memberId: string) => batchOf([
    { type: 'set', col: 'accounts', id: uid, data: { memberId, code, at: new Date() } },
    { type: 'update', col: 'invites', id: code, data: { usedBy: uid } },
  ]).catch(() => { throw new Error('Der Code konnte nicht eingelöst werden. Versuch es noch einmal.'); });
  /** Hält Zwischenstände zurück, solange Konto und Verknüpfung noch nicht beide fertig sind */
  async function join<T>(work: () => Promise<T>, after: 'login' | 'code') {
    joining = true;
    try { await work(); joining = false; }
    catch (e) { joining = false; if (auth.currentUser) askSetup(after); throw e; }
  }

  const saveToken = (token: string, test: boolean) =>
    batchOf([{ type: 'set', col: 'pushTokens', id: token, data: { memberId: me, at: new Date(), testAt: test ? new Date() : null } }]);
  /** Geräteadressen können sich ändern, deshalb bei jedem Start abgleichen */
  async function renewToken() {
    const old = savedToken();
    if (!old || !navigator.onLine || await pushState() !== 'on') return;
    const token = await fetchToken(app);
    if (token !== old) { await saveToken(token, false); await batchOf([{ type: 'delete', col: 'pushTokens', id: old }]).catch(() => {}); }
  }

  return {
    start(onState) {
      emit = onState;
      app = initializeApp(firebaseConfig);
      db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
      auth = getAuth(app);
      auth.languageCode = 'de';
      let seen = '';
      onAuthStateChanged(auth, u => {
        if (!u) { askSetup('login'); return; }
        if (seen !== u.uid) { seen = uid = u.uid; watchAccount(); }
      });
    },
    commit(ops, onError) { batchOf(ops).catch(e => onError(e.code === 'permission-denied')); },
    setup: (name, email, password) => join(async () => {
      await account(email, password);
      const memberId = newId();
      await batchOf([
        { type: 'set', col: 'config', id: 'setup', data: { uid, memberId, at: new Date() } },
        { type: 'set', col: 'config', id: 'app', data: defaultConfig as unknown as Record<string, unknown> },
        { type: 'set', col: 'members', id: memberId, data: { name, role: 'admin', active: true, absence: null } },
        { type: 'set', col: 'accounts', id: uid, data: { memberId, code: null, at: new Date() } },
      ]).catch(() => { throw new Error('Die Einrichtung hat nicht geklappt. Prüfe die Verbindung und ob die Zugriffsregeln in Firebase eingetragen sind.'); });
    }, 'login'),
    register: (code, email, password) => join(async () => {
      const memberId = await checkInvite(code);
      await account(email, password);
      await link(code, memberId);
    }, 'code'),
    redeem: code => join(async () => link(code, await checkInvite(code)), 'code'),
    async login(email, password) {
      try { await signInWithEmailAndPassword(auth, email, password); }
      catch (e) { throw new Error(authText((e as { code?: string }).code)); }
    },
    async resetPassword(email) {
      try { await sendPasswordResetEmail(auth, email); }
      catch (e) {
        const code = (e as { code?: string }).code;
        if (code !== 'auth/user-not-found') throw new Error(authText(code));
      }
    },
    async deleteBarrel(id) {
      try {
        const found = await Promise.all((['entries', 'issues', 'moves'] as const).map(async c => (await getDocsFromServer(query(collection(db, c), where('barrelId', '==', id)))).docs));
        const refs = found.flat().map(d => d.ref);
        for (let i = 0; i < refs.length; i += 400) { const b = writeBatch(db); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit(); }
        // Die Tonne selbst zuletzt: Bricht es vorher ab, lässt sich das Löschen wiederholen
        await batchOf([{ type: 'delete', col: 'claims', id }, { type: 'delete', col: 'barrels', id }]);
      } catch (e) {
        throw new Error((e as { code?: string }).code === 'permission-denied' ? 'Löschen nicht möglich. Aktualisiere zuerst die Zugriffsregeln in Firebase.' : 'Das Löschen hat nicht vollständig geklappt. Prüfe die Verbindung und versuch es noch einmal.');
      }
    },
    pushState,
    async pushOn() {
      let token;
      try { token = await fetchToken(app); }
      catch (e) { throw (e as { code?: string }).code ? new Error('Push ließ sich nicht einschalten. Prüfe die Verbindung und versuch es noch einmal.') : e; }
      await saveToken(token, true).catch(async () => { await dropToken(app); throw new Error('Push ließ sich nicht einschalten. Der Admin muss zuerst die Zugriffsregeln in Firebase aktualisieren.'); });
    },
    async pushOff() {
      const t = savedToken();
      if (t) await batchOf([{ type: 'delete', col: 'pushTokens', id: t }]).catch(() => {});
      await dropToken(app);
    },
    async pushTest() { const t = savedToken(); if (t) await saveToken(t, true); },
    async logout() {
      const t = savedToken();
      if (t) { await batchOf([{ type: 'delete', col: 'pushTokens', id: t }]).catch(() => {}); await dropToken(app); }
      await signOut(auth);
      // Tonnen und Standorte auch vom Gerät entfernen
      try { await terminate(db); await clearIndexedDbPersistence(db); } catch { /* noch in einem anderen Tab offen */ }
      location.reload();
    },
  };
}

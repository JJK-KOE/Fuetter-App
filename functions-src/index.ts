import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, type DocumentData } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { setGlobalOptions } from 'firebase-functions/v2';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { fullConfig } from '../src/feed';
import { dailyDue, isQuiet, planDay, planNotices, type Alert, type Message, type NoticeState } from '../src/notify';
import type { Data, Issue } from '../src/types';

initializeApp();
const db = getFirestore();
setGlobalOptions({ region: 'europe-west3', maxInstances: 2, memory: '256MiB' });

const plain = (v: unknown): unknown =>
  v instanceof Timestamp ? v.toDate() : Array.isArray(v) ? v.map(plain)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
const rows = async <T>(q: FirebaseFirestore.Query<DocumentData>) => (await q.get()).docs.map(d => ({ ...(plain(d.data()) as object), id: d.id }) as T);

const config = async () => fullConfig(plain((await db.doc('config/app').get()).data() ?? {}) as object);

async function send(messages: Message[]) {
  if (!messages.length) return;
  const tokens = await rows<{ id: string; memberId: string }>(db.collection('pushTokens'));
  const list = messages.flatMap(m => tokens.filter(t => t.memberId === m.memberId).map(t => ({
    token: t.id,
    data: { title: m.title, body: m.body, barrelId: m.barrelId ?? '' },
    webpush: { headers: { Urgency: 'high', TTL: '43200' } },
  })));
  if (!list.length) return logger.info('Keine Geräte mit Push');
  for (let i = 0; i < list.length; i += 500) {
    const part = list.slice(i, i + 500), res = await getMessaging().sendEach(part);
    await Promise.all(res.responses.map((r, j) => {
      if (r.success) return null;
      logger.warn('Push nicht zugestellt', r.error?.code);
      // Abgemeldete Geräte aufräumen
      return r.error?.code === 'messaging/registration-token-not-registered' ? db.doc('pushTokens/' + part[j].token).delete() : null;
    }));
    logger.info(`Push gesendet: ${res.successCount} von ${part.length}`);
  }
}

async function issueMessages(issues: Issue[]): Promise<Message[]> {
  const [members, barrels] = await Promise.all([rows<Data['members'][0]>(db.collection('members')), rows<Data['barrels'][0]>(db.collection('barrels'))]);
  return issues.flatMap(i => {
    const by = members.find(m => m.id === i.memberId)?.name ?? 'Jemand', at = barrels.find(b => b.id === i.barrelId)?.name ?? 'Tonne';
    return members.filter(m => m.active && m.id !== i.memberId).map(m => ({ memberId: m.id, title: `Handlungsbedarf: ${at}`, body: `${by}: ${i.text.slice(0, 200)}`, barrelId: i.barrelId }));
  });
}

/** Neuer Handlungsbedarf: sofort an alle anderen, nachts erst am Morgen */
export const handlungsbedarf = onDocumentCreated('issues/{id}', async event => {
  const snap = event.data;
  if (!snap || isQuiet(new Date(), await config())) return;
  await send(await issueMessages([{ ...(plain(snap.data()) as Issue), id: snap.id }]));
  await snap.ref.update({ notifiedAt: new Date() });
});

/** Testnachricht an genau ein Gerät, ausgelöst beim Einschalten in der App */
export const testnachricht = onDocumentWritten('pushTokens/{token}', async event => {
  const a = event.data?.after.data(), b = event.data?.before.data();
  if (!a?.testAt || (b?.testAt && b.testAt.toMillis() === a.testAt.toMillis())) return;
  await getMessaging().send({
    token: event.params.token,
    data: { title: 'Push funktioniert', body: 'Ab jetzt meldet sich die App „Futtertonnen“ bei dir.', barrelId: '' },
    webpush: { headers: { Urgency: 'high', TTL: '600' } },
  });
});

/** Läuft alle 30 Minuten: Handlungsbedarf nach der Nachtruhe nachholen, zur eingestellten Uhrzeit alles prüfen */
export const taeglichePruefung = onSchedule({ schedule: '0,30 * * * *', timeZone: 'Europe/Berlin' }, async () => {
  const now = new Date(), cfg = await config();
  if (!isQuiet(now, cfg)) {
    // Ganz neue Meldungen verschickt handlungsbedarf selbst
    const held = (await db.collection('issues').where('doneBy', '==', null).get()).docs.filter(d => !d.data().notifiedAt && d.createTime.toMillis() < now.getTime() - 600_000);
    if (held.length) {
      const batch = db.batch();
      held.forEach(d => batch.update(d.ref, { notifiedAt: now }));
      await batch.commit();
      await send(await issueMessages(held.map(d => ({ ...(plain(d.data()) as Issue), id: d.id }))));
    }
  }

  const ref = db.doc('state/daily'), old: NoticeState = { day: '', change: '', low: [], ...(await ref.get()).data() };
  if (!dailyDue(now, cfg.dailyAt, old.day)) return;
  const [members, barrels, entries, claims, stock, alerts] = await Promise.all([
    rows<Data['members'][0]>(db.collection('members')), rows<Data['barrels'][0]>(db.collection('barrels')),
    rows<Data['entries'][0]>(db.collection('entries').where('at', '>', new Date(now.getTime() - 400 * 86_400_000))),
    rows<Data['claims'][0]>(db.collection('claims')), rows<Data['stock'][0]>(db.collection('stock')), rows<Alert>(db.collection('alerts')),
  ]);
  const data: Data = { members, barrels, entries, claims, stock, issues: [], moves: [], config: cfg };
  const plan = planDay(data, alerts, now), notices = planNotices(data, old, now);

  // Erst merken, dann senden: lieber einmal zu wenig als mehrfach dieselbe Nachricht
  const batch = db.batch();
  alerts.filter(a => !plan.alerts.some(x => x.id === a.id)).forEach(a => batch.delete(db.doc('alerts/' + a.id)));
  plan.alerts.forEach(({ id, ...a }) => batch.set(db.doc('alerts/' + id), a));
  batch.set(ref, notices.state);
  await batch.commit();
  await send([...plan.messages, ...notices.messages]);
});

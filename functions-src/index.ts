import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, type DocumentData } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { setGlobalOptions } from 'firebase-functions/v2';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { isQuiet, planDay, type Alert, type Message } from '../src/notify';
import { defaultConfig, type Data, type Issue } from '../src/types';

initializeApp();
const db = getFirestore();
setGlobalOptions({ region: 'europe-west3', maxInstances: 2, memory: '256MiB' });

const plain = (v: unknown): unknown =>
  v instanceof Timestamp ? v.toDate() : Array.isArray(v) ? v.map(plain)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
const rows = async <T>(q: FirebaseFirestore.Query<DocumentData>) => (await q.get()).docs.map(d => ({ ...(plain(d.data()) as object), id: d.id }) as T);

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
  if (!snap || isQuiet(new Date())) return;
  await send(await issueMessages([{ ...(plain(snap.data()) as Issue), id: snap.id }]));
  await snap.ref.update({ notifiedAt: new Date() });
});

/** Testnachricht an genau ein Gerät, ausgelöst beim Einschalten in der App */
export const testnachricht = onDocumentWritten('pushTokens/{token}', async event => {
  const a = event.data?.after.data(), b = event.data?.before.data();
  if (!a?.testAt || (b?.testAt && b.testAt.toMillis() === a.testAt.toMillis())) return;
  await getMessaging().send({
    token: event.params.token,
    data: { title: 'Push funktioniert', body: 'Ab jetzt meldet sich die Fütter-App bei dir.', barrelId: '' },
    webpush: { headers: { Urgency: 'high', TTL: '600' } },
  });
});

/** Jeden Morgen: fällige Tonnen und nächtlicher Handlungsbedarf */
export const taeglichePruefung = onSchedule({ schedule: '30 7 * * *', timeZone: 'Europe/Berlin' }, async () => {
  const now = new Date();
  const [members, barrels, entries, claims, issues, alerts, cfg] = await Promise.all([
    rows<Data['members'][0]>(db.collection('members')), rows<Data['barrels'][0]>(db.collection('barrels')),
    rows<Data['entries'][0]>(db.collection('entries').where('at', '>', new Date(now.getTime() - 180 * 86_400_000))),
    rows<Data['claims'][0]>(db.collection('claims')), rows<Issue & { notifiedAt?: Date }>(db.collection('issues').where('doneBy', '==', null)),
    rows<Alert>(db.collection('alerts')), db.doc('config/app').get(),
  ]);
  const data: Data = { members, barrels, entries, claims, issues, moves: [], config: { ...defaultConfig, ...(plain(cfg.data() ?? {}) as object) } };
  const plan = planDay(data, alerts, now), night = issues.filter(i => !i.notifiedAt);

  // Erst merken, dann senden: lieber einmal zu wenig als mehrfach dieselbe Nachricht
  const batch = db.batch();
  alerts.filter(a => !plan.alerts.some(x => x.id === a.id)).forEach(a => batch.delete(db.doc('alerts/' + a.id)));
  plan.alerts.forEach(({ id, ...a }) => batch.set(db.doc('alerts/' + id), a));
  night.forEach(i => batch.update(db.doc('issues/' + i.id), { notifiedAt: now }));
  await batch.commit();
  await send([...plan.messages, ...(night.length ? await issueMessages(night) : [])]);
});

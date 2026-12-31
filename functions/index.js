process.env.TZ='Europe/Berlin'; // erzeugt aus functions-src, nicht von Hand aendern
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// functions-src/index.ts
var index_exports = {};
__export(index_exports, {
  handlungsbedarf: () => handlungsbedarf,
  taeglichePruefung: () => taeglichePruefung,
  testnachricht: () => testnachricht
});
module.exports = __toCommonJS(index_exports);
var import_app = require("firebase-admin/app");
var import_firestore = require("firebase-admin/firestore");
var import_messaging = require("firebase-admin/messaging");
var import_v2 = require("firebase-functions/v2");
var import_firestore2 = require("firebase-functions/v2/firestore");
var import_scheduler = require("firebase-functions/v2/scheduler");
var import_firebase_functions = require("firebase-functions");

// src/logic.ts
var DAY = 864e5;
var pad = (n) => String(n).padStart(2, "0");
var dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
var daysBetween = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY);
var isWinter = (d, c) => {
  const m = d.getMonth() + 1;
  return c.winterFrom <= c.winterTo ? m >= c.winterFrom && m <= c.winterTo : m >= c.winterFrom || m <= c.winterTo;
};
var levelAfter = (e) => e.kind === "fill" ? e.after : e.before;
var entriesOf = (barrelId, entries) => entries.filter((e) => e.barrelId === barrelId && !e.voidedBy).sort((a, b) => a.at.getTime() - b.at.getTime());
function measurements(list) {
  const out = [];
  list.forEach((fill, i) => {
    if (fill.kind !== "fill") return;
    let pick = null;
    for (const e of list.slice(i + 1)) {
      if ((e.at.getTime() - fill.at.getTime()) / DAY >= 2) {
        pick = e;
        if (e.before === 0) break;
      }
      if (e.kind === "fill") break;
    }
    if (!pick) return;
    const drop = fill.after - pick.before;
    if (drop < 0) return;
    const rate = drop / ((pick.at.getTime() - fill.at.getTime()) / DAY);
    out.push({ rate: pick.before === 0 ? rate * 1.25 : rate, at: pick.at });
  });
  return out;
}
var median = (v) => {
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
function forecast(b, entries, c, now) {
  const list = entriesOf(b.id, entries), last = list.at(-1);
  const m = measurements(list).slice(-3);
  if (!last) return { light: "red", text: "F\xFCllstand fehlt", dueIn: null, emptyAt: null, levelNow: null, learned: 0 };
  const winter = isWinter(now, c), due = b.targetPct / 4;
  const startRate = c.litersPerDay / b.liters * 100;
  let rate = startRate;
  if (m.length) {
    const med = median(m.map((x) => x.rate));
    rate = m.length < 2 || !m.some((x) => isWinter(x.at, c) === winter) ? Math.max(med, startRate) : med;
  }
  rate = Math.max(rate, b.targetPct / 365);
  const level = levelAfter(last), t = last.at.getTime();
  const at = (goal) => new Date(t + Math.max(0, level - goal) / rate * DAY);
  const dueAt = at(due), dueIn = dueAt <= now ? Math.min(0, daysBetween(now, dueAt)) : daysBetween(now, dueAt);
  const levelNow = Math.max(0, level - rate * Math.max(0, (now.getTime() - t) / DAY));
  const light = dueIn <= 0 ? "red" : dueIn <= c.yellowDays ? "yellow" : "green";
  const text = level === 0 ? "Leer" : dueIn < 0 ? `Seit ${-dueIn} ${dueIn === -1 ? "Tag" : "Tagen"} \xFCberf\xE4llig` : dueIn === 0 ? "Heute f\xE4llig" : dueIn === 1 ? "Morgen f\xE4llig" : `F\xE4llig in ${dueIn} Tagen`;
  return { light, text, dueIn: level === 0 ? Math.min(dueIn, -1) : dueIn, emptyAt: at(0), levelNow, learned: m.length };
}
var activeClaim = (b, claims, entries, now) => {
  const c = claims.find((x) => x.id === b.id);
  if (!c || c.until < now || fillSince(b.id, entries, c.createdAt)) return null;
  return c;
};
var fillSince = (barrelId, entries, since) => entries.find((e) => e.barrelId === barrelId && !e.voidedBy && e.kind === "fill" && e.at >= since) ?? null;
function duty(b, members, claims, entries, now) {
  const by = (id) => members.find((m) => m.id === id && m.active) ?? null;
  const claim = activeClaim(b, claims, entries, now);
  if (claim && by(claim.memberId)) return { member: by(claim.memberId), why: "claim", claim };
  const owner = by(b.ownerId), a = owner?.absence, today = dayKey(now);
  if (a && a.from <= today && a.until >= today && by(a.substituteId)) return { member: by(a.substituteId), why: "substitute", claim: null };
  return { member: owner ?? members.find((m) => m.active && m.role === "admin") ?? null, why: "owner", claim: null };
}

// src/notify.ts
var names = (l) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} und ${l.at(-1)}`;
function planDay(data, alerts, now) {
  const active = data.members.filter((m) => m.active), next = [];
  const boxes = new Map(active.map((m) => [m.id, { late: [], mine: [], ask: [], missing: [] }]));
  const put = (who, k, b) => {
    if (who) boxes.get(who)?.[k].push(b);
  };
  for (const b of data.barrels.filter((x) => x.active)) {
    const f = forecast(b, data.entries, data.config, now), responsible = duty(b, data.members, data.claims, data.entries, now).member?.id;
    if (f.light === "green") continue;
    if (f.dueIn === null) {
      put(responsible, "missing", b);
      continue;
    }
    const cycle = entriesOf(b.id, data.entries).filter((e) => e.kind === "fill").at(-1)?.id ?? "-";
    const old = alerts.find((a2) => a2.id === b.id && a2.cycle === cycle);
    const a = old ? { ...old } : { id: b.id, cycle, askedAt: null, ownerAt: null, redAt: null };
    const claim = activeClaim(b, data.claims, data.entries, now), claimIn = claim ? daysBetween(now, claim.until) : null;
    if (f.light === "red") {
      a.redAt ??= now;
      if (!(claimIn !== null && claimIn > 0 && claimIn <= 2)) {
        if (daysBetween(a.redAt, now) >= 2 && claimIn !== 0) active.forEach((m) => put(m.id, "late", b));
        else put(responsible, "late", b);
      }
    } else if (claimIn === 0) put(responsible, "mine", b);
    else if (!claim) {
      if (!a.askedAt) {
        a.askedAt = now;
        active.forEach((m) => put(m.id, "ask", b));
      } else if (!a.ownerAt && daysBetween(a.askedAt, now) >= 1) {
        a.ownerAt = now;
        put(responsible, "mine", b);
      }
    }
    next.push(a);
  }
  const messages = [];
  for (const [memberId, x] of boxes) {
    const all = [...x.late, ...x.mine, ...x.ask, ...x.missing];
    if (!all.length) continue;
    const n = (l) => names(l.map((b) => b.name));
    const lines = [
      x.late.length && `Braucht Futter: ${n(x.late)}.`,
      x.mine.length && `Du bist zust\xE4ndig: ${n(x.mine)}.`,
      x.ask.length && `Bald f\xE4llig, wer \xFCbernimmt? ${n(x.ask)}.`,
      x.missing.length && `F\xFCllstand fehlt: ${n(x.missing)}.`
    ].filter(Boolean);
    const one = all.length === 1 ? all[0] : null;
    const title = one ? x.late.length ? `${one.name} braucht Futter` : x.mine.length ? `Du bist f\xFCr ${one.name} zust\xE4ndig` : x.ask.length ? `${one.name} ist bald f\xE4llig` : `${one.name}: F\xFCllstand fehlt` : `${all.length} Tonnen brauchen Aufmerksamkeit`;
    const body = one ? x.late.length ? "Bitte bald bef\xFCllen oder jemanden finden, der hinf\xE4hrt." : x.mine.length ? "Bitte in den n\xE4chsten Tagen bef\xFCllen." : x.ask.length ? "Wer \xFCbernimmt?" : "Bitte einmal nachsehen und melden." : lines.join("\n");
    messages.push({ memberId, title, body, barrelId: one?.id ?? null });
  }
  return { messages, alerts: next };
}
var isQuiet = (d) => d.getHours() >= 21 || d.getHours() < 7;

// src/types.ts
var defaultConfig = {
  litersPerDay: 0.5,
  winterFrom: 11,
  winterTo: 2,
  yellowDays: 5,
  feeds: [
    { id: "mais", name: "Mais", kgPerLiter: 0.75 },
    { id: "weizen", name: "Weizenmischung", kgPerLiter: 0.75 },
    { id: "kueken", name: "Weizenmischung mit Putenstarter 1", kgPerLiter: 0.75 }
  ]
};

// functions-src/index.ts
(0, import_app.initializeApp)();
var db = (0, import_firestore.getFirestore)();
(0, import_v2.setGlobalOptions)({ region: "europe-west3", maxInstances: 2, memory: "256MiB" });
var plain = (v) => v instanceof import_firestore.Timestamp ? v.toDate() : Array.isArray(v) ? v.map(plain) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
var rows = async (q) => (await q.get()).docs.map((d) => ({ ...plain(d.data()), id: d.id }));
async function send(messages) {
  if (!messages.length) return;
  const tokens = await rows(db.collection("pushTokens"));
  const list = messages.flatMap((m) => tokens.filter((t) => t.memberId === m.memberId).map((t) => ({
    token: t.id,
    data: { title: m.title, body: m.body, barrelId: m.barrelId ?? "" },
    webpush: { headers: { Urgency: "high", TTL: "43200" } }
  })));
  if (!list.length) return import_firebase_functions.logger.info("Keine Ger\xE4te mit Push");
  for (let i = 0; i < list.length; i += 500) {
    const part = list.slice(i, i + 500), res = await (0, import_messaging.getMessaging)().sendEach(part);
    await Promise.all(res.responses.map((r, j) => {
      if (r.success) return null;
      import_firebase_functions.logger.warn("Push nicht zugestellt", r.error?.code);
      return r.error?.code === "messaging/registration-token-not-registered" ? db.doc("pushTokens/" + part[j].token).delete() : null;
    }));
    import_firebase_functions.logger.info(`Push gesendet: ${res.successCount} von ${part.length}`);
  }
}
async function issueMessages(issues) {
  const [members, barrels] = await Promise.all([rows(db.collection("members")), rows(db.collection("barrels"))]);
  return issues.flatMap((i) => {
    const by = members.find((m) => m.id === i.memberId)?.name ?? "Jemand", at = barrels.find((b) => b.id === i.barrelId)?.name ?? "Tonne";
    return members.filter((m) => m.active && m.id !== i.memberId).map((m) => ({ memberId: m.id, title: `Handlungsbedarf: ${at}`, body: `${by}: ${i.text.slice(0, 200)}`, barrelId: i.barrelId }));
  });
}
var handlungsbedarf = (0, import_firestore2.onDocumentCreated)("issues/{id}", async (event) => {
  const snap = event.data;
  if (!snap || isQuiet(/* @__PURE__ */ new Date())) return;
  await send(await issueMessages([{ ...plain(snap.data()), id: snap.id }]));
  await snap.ref.update({ notifiedAt: /* @__PURE__ */ new Date() });
});
var testnachricht = (0, import_firestore2.onDocumentWritten)("pushTokens/{token}", async (event) => {
  const a = event.data?.after.data(), b = event.data?.before.data();
  if (!a?.testAt || b?.testAt && b.testAt.toMillis() === a.testAt.toMillis()) return;
  await (0, import_messaging.getMessaging)().send({
    token: event.params.token,
    data: { title: "Push funktioniert", body: "Ab jetzt meldet sich die F\xFCtter-App bei dir.", barrelId: "" },
    webpush: { headers: { Urgency: "high", TTL: "600" } }
  });
});
var taeglichePruefung = (0, import_scheduler.onSchedule)({ schedule: "30 7 * * *", timeZone: "Europe/Berlin" }, async () => {
  const now = /* @__PURE__ */ new Date();
  const [members, barrels, entries, claims, issues, alerts, cfg] = await Promise.all([
    rows(db.collection("members")),
    rows(db.collection("barrels")),
    rows(db.collection("entries").where("at", ">", new Date(now.getTime() - 180 * 864e5))),
    rows(db.collection("claims")),
    rows(db.collection("issues").where("doneBy", "==", null)),
    rows(db.collection("alerts")),
    db.doc("config/app").get()
  ]);
  const data = { members, barrels, entries, claims, issues, moves: [], config: { ...defaultConfig, ...plain(cfg.data() ?? {}) } };
  const plan = planDay(data, alerts, now), night = issues.filter((i) => !i.notifiedAt);
  const batch = db.batch();
  alerts.filter((a) => !plan.alerts.some((x) => x.id === a.id)).forEach((a) => batch.delete(db.doc("alerts/" + a.id)));
  plan.alerts.forEach(({ id, ...a }) => batch.set(db.doc("alerts/" + id), a));
  night.forEach((i) => batch.update(db.doc("issues/" + i.id), { notifiedAt: now }));
  await batch.commit();
  await send([...plan.messages, ...night.length ? await issueMessages(night) : []]);
});
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  handlungsbedarf,
  taeglichePruefung,
  testnachricht
});

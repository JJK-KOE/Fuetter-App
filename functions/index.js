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
    for (let key2 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key2) && key2 !== except)
        __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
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
var startOfDay = (key2) => {
  const [y, m, d] = key2.split("-").map(Number);
  return new Date(y, m - 1, d);
};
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
      if (e.emptied) break;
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
  if (!last) return { light: "red", text: "F\xFCllstand fehlt", dueIn: null, emptyAt: null, levelNow: null, learned: 0, rate: c.litersPerDay / b.liters * 100 };
  const winter = isWinter(now, c), due = b.targetPct / 4;
  const startRate = c.litersPerDay / b.liters * 100;
  let rate = startRate;
  if (m.length) {
    const med = median(m.map((x) => x.rate));
    rate = m.length < 2 || !m.some((x) => isWinter(x.at, c) === winter) ? Math.max(med, startRate) : med;
  }
  rate = Math.max(rate, b.targetPct / 365);
  const level = levelAfter(last), t = last.at.getTime();
  const swap = b.change ? startOfDay(b.change.by) : null;
  const at = (goal) => new Date(t + Math.max(0, level - goal) / rate * DAY);
  const dueAt = swap ? new Date(Math.min(+at(0), +swap)) : at(due), dueIn = dueAt <= now ? Math.min(0, daysBetween(now, dueAt)) : daysBetween(now, dueAt);
  const levelNow = Math.max(0, level - rate * Math.max(0, (now.getTime() - t) / DAY));
  const light = dueIn <= 0 ? "red" : !swap && dueIn <= c.yellowDays ? "yellow" : "green";
  const text = level === 0 ? "Leer" : swap && now >= swap ? "Futter jetzt umstellen" : swap && dueIn <= 0 ? "Vermutlich leer" : swap ? `L\xE4uft leer bis ${swap.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}` : dueIn < 0 ? `Seit ${-dueIn} ${dueIn === -1 ? "Tag" : "Tagen"} \xFCberf\xE4llig` : dueIn === 0 ? "Heute f\xE4llig" : dueIn === 1 ? "Morgen f\xE4llig" : `F\xE4llig in ${dueIn} Tagen`;
  return { light, text, dueIn: level === 0 ? Math.min(dueIn, -1) : dueIn, emptyAt: at(0), levelNow, learned: m.length, rate };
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

// src/types.ts
var defaultConfig = {
  litersPerDay: 0.5,
  winterFrom: 11,
  winterTo: 2,
  yellowDays: 5,
  feeds: [
    { id: "mais", name: "Mais", kgPerLiter: 0.75, mix: [{ ref: "k-mais", pct: 100 }] },
    { id: "weizen", name: "Weizenmischung", kgPerLiter: 0.75, mix: [{ ref: "k-weizen", pct: 80 }, { ref: "k-soja", pct: 15 }, { ref: "k-muschel", pct: 5 }] },
    { id: "kueken", name: "Weizenmischung mit Putenstarter 1", kgPerLiter: 0.75, mix: [{ ref: "weizen", pct: 80 }, { ref: "k-puten", pct: 20 }] }
  ],
  components: [{ id: "k-mais", name: "Mais" }, { id: "k-weizen", name: "Weizen" }, { id: "k-soja", name: "Soja 447" }, { id: "k-muschel", name: "Muschelschrot" }, { id: "k-puten", name: "Putenstarter 1" }],
  phases: [{ from: "05-15", to: "08-15", feedId: "kueken", insteadOf: "weizen" }],
  transitionDays: 14,
  transitionPct: 50,
  stockLead: 14,
  dailyAt: "07:30",
  quietFrom: 21,
  quietTo: 7
};

// src/feed.ts
function fullConfig(raw) {
  const c = { ...defaultConfig, ...raw };
  return { ...c, phases: c.phases.map((p) => ({ ...p, insteadOf: p.insteadOf ?? "weizen" })), feeds: c.feeds.map((f) => ({ ...f, mix: f.mix ?? defaultConfig.feeds.find((d) => d.id === f.id)?.mix ?? [] })) };
}
function flat(feedId, c, depth = 0) {
  const out = {};
  for (const p of c.feeds.find((f) => f.id === feedId)?.mix ?? []) {
    const nested = depth < 4 && c.feeds.some((f) => f.id === p.ref) ? flat(p.ref, c, depth + 1) : { [p.ref]: 1 };
    for (const [k, v] of Object.entries(nested)) out[k] = (out[k] ?? 0) + v * p.pct / 100;
  }
  return out;
}
function partsFor(kg, feedId, oldId, oldPct, c) {
  const out = {}, add = (id, share) => {
    for (const [k, v] of Object.entries(flat(id, c))) out[k] = Math.round(((out[k] ?? 0) + v * kg * share) * 1e3) / 1e3;
  };
  add(feedId, oldId ? 1 - oldPct / 100 : 1);
  if (oldId) add(oldId, oldPct / 100);
  return out;
}
var feedName = (id, c) => c.feeds.find((f) => f.id === id)?.name ?? "Futter";
var density = (feedId, oldId, oldPct, c) => {
  const d = (id) => c.feeds.find((f) => f.id === id)?.kgPerLiter ?? 0.75;
  return oldId ? 1 / ((1 - oldPct / 100) / d(feedId) + oldPct / 100 / d(oldId)) : d(feedId);
};
var key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
var barrelFeed = (b, entries, c) => {
  if (b.feedId && c.feeds.some((f) => f.id === b.feedId)) return b.feedId;
  const last = entriesOf(b.id, entries).filter((e) => e.kind === "fill").at(-1)?.feedId;
  return c.phases.find((p) => p.feedId === last)?.insteadOf ?? c.feeds.find((f) => f.id === last)?.id ?? c.feeds[0].id;
};
function feedOn(d, base, c) {
  const md = key(d).slice(5);
  return c.phases.find((p) => p.insteadOf === base && (p.from <= p.to ? md >= p.from && md <= p.to : md >= p.from || md <= p.to))?.feedId ?? base;
}
var shift = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
function nextChange(now, base, c) {
  const cur = feedOn(now, base, c);
  for (let i = 1; i <= 366; i++) {
    const d = shift(now, i), f = feedOn(d, base, c);
    if (f !== cur) return { date: d, to: f };
  }
  return null;
}
function stockLevel(id, stock, entries) {
  const l = stock.filter((s) => s.componentId === id && !s.voidedBy).sort((a, b) => +a.at - +b.at);
  if (!l.length) return null;
  const count = l.filter((s) => s.kind === "count").at(-1), since = count?.at ?? l[0].at;
  const inKg = l.filter((s) => s.kind === "in" && (count ? s.at > since : true)).reduce((n, s) => n + s.kg, 0);
  const used = entries.filter((e) => !e.voidedBy && e.kind === "fill" && e.at > since).reduce((n, e) => n + (e.parts?.[id] ?? 0), 0);
  return { kg: Math.max(0, (count?.kg ?? 0) + inKg - used), since };
}
var HORIZON = 365;
function stockDays(data, now) {
  const c = data.config, ids = c.components.map((x) => x.id).filter((id) => c.feeds.some((f) => id in flat(f.id, c)));
  const level = Object.fromEntries(ids.map((id) => [id, stockLevel(id, data.stock, data.entries)]));
  const used = {}, out = {}, soon = /* @__PURE__ */ new Set(), p = 100 - c.transitionPct;
  const daily = /* @__PURE__ */ new Map(), swaps = [];
  for (const b of data.barrels.filter((x) => x.active)) {
    const perDay = forecast(b, data.entries, c, now).rate * b.liters / 100;
    if (b.change) swaps.push({ day: Math.max(0, daysBetween(now, startOfDay(b.change.by))), base: b.change.feedId, perDay, first: b.liters * b.targetPct / 100 });
    else {
      const f = barrelFeed(b, data.entries, c);
      daily.set(f, (daily.get(f) ?? 0) + perDay);
    }
  }
  const back = Math.ceil(c.transitionDays), plans = /* @__PURE__ */ new Map(), cache = /* @__PURE__ */ new Map();
  const plan = (base) => {
    if (!plans.has(base)) plans.set(base, Array.from({ length: HORIZON + back }, (_, i) => feedOn(shift(now, i - back), base, c)));
    return plans.get(base);
  };
  for (let i = 0; i < HORIZON; i++) {
    const add = (base, liters, mixing) => {
      const days = plan(base), f = days[i + back];
      let old = null;
      for (let k = 1; mixing && k <= back; k++) if (days[i + back - k] !== f) {
        old = days[i + back - k];
        break;
      }
      const mix = f + "|" + old;
      if (!cache.has(mix)) cache.set(mix, partsFor(density(f, old, p, c) * 1e3, f, old, p, c));
      for (const [k, v] of Object.entries(cache.get(mix))) {
        if (v && liters) {
          used[k] = (used[k] ?? 0) + v * liters / 1e3;
          if (i < c.stockLead) soon.add(k);
        }
      }
    };
    for (const s of swaps) if (s.day === i) {
      add(s.base, s.first, false);
      daily.set(s.base, (daily.get(s.base) ?? 0) + s.perDay);
    }
    daily.forEach((liters, base) => add(base, liters, true));
    for (const k of Object.keys(used)) {
      const have = level[k];
      if (have && used[k] > have.kg && !(k in out)) out[k] = i;
    }
  }
  return ids.map((id) => ({ id, kg: level[id]?.kg ?? null, since: level[id]?.since ?? null, days: out[id] ?? null, endsOn: id in out ? shift(now, out[id]) : null, soon: soon.has(id), needed: id in used }));
}

// src/notify.ts
var names = (l) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} und ${l.at(-1)}`;
function planDay(data, alerts, now) {
  const active = data.members.filter((m) => m.active), next = [];
  const boxes = new Map(active.map((m) => [m.id, { late: [], swap: [], mine: [], ask: [], missing: [] }]));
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
      const box = b.change ? "swap" : "late";
      a.redAt ??= now;
      if (!(claimIn !== null && claimIn > 0 && claimIn <= 2)) {
        if (daysBetween(a.redAt, now) >= 2 && claimIn !== 0) active.forEach((m) => put(m.id, box, b));
        else put(responsible, box, b);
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
    const all = [...x.late, ...x.swap, ...x.mine, ...x.ask, ...x.missing];
    if (!all.length) continue;
    const n = (l) => names(l.map((b) => b.name));
    const lines = [
      x.late.length && `Braucht Futter: ${n(x.late)}.`,
      x.swap.length && `Futter umstellen: ${n(x.swap)}.`,
      x.mine.length && `Du bist zust\xE4ndig: ${n(x.mine)}.`,
      x.ask.length && `Bald f\xE4llig, wer \xFCbernimmt? ${n(x.ask)}.`,
      x.missing.length && `F\xFCllstand fehlt: ${n(x.missing)}.`
    ].filter(Boolean);
    const one = all.length === 1 ? all[0] : null;
    const title = one ? x.late.length ? `${one.name} braucht Futter` : x.swap.length ? `${one.name}: Futter umstellen` : x.mine.length ? `Du bist f\xFCr ${one.name} zust\xE4ndig` : x.ask.length ? `${one.name} ist bald f\xE4llig` : `${one.name}: F\xFCllstand fehlt` : `${all.length} Tonnen brauchen Aufmerksamkeit`;
    const body = one ? x.late.length ? "Bitte bald bef\xFCllen oder jemanden finden, der hinf\xE4hrt." : x.swap.length ? `Neues Futter: ${feedName(data.barrels.find((b) => b.id === one.id)?.change?.feedId ?? null, data.config)}. Umstellen oder noch einmal bef\xFCllen?` : x.mine.length ? "Bitte in den n\xE4chsten Tagen bef\xFCllen." : x.ask.length ? "Wer \xFCbernimmt?" : "Bitte einmal nachsehen und melden." : lines.join("\n");
    messages.push({ memberId, title, body, barrelId: one?.id ?? null });
  }
  return { messages, alerts: next };
}
function planNotices(data, old, now) {
  const c = data.config, active = data.members.filter((m) => m.active), messages = [];
  const state = { day: dayKey(now), change: old.change, low: [] };
  const bases = [...new Set(data.barrels.filter((b) => b.active).map((b) => b.change?.feedId ?? barrelFeed(b, data.entries, c)))];
  const next = bases.map((base) => ({ base, ...nextChange(now, base, c) })).filter((x) => x.date).sort((a, b) => +a.date - +b.date)[0];
  if (next && daysBetween(now, next.date) <= 7 && old.change !== dayKey(next.date)) {
    state.change = dayKey(next.date);
    const on = next.date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
    active.forEach((m) => messages.push({ memberId: m.id, barrelId: null, title: `Futterwechsel am ${on}`, body: `F\xFCr Tonnen mit ${feedName(next.base, c)} gibt es dann ${feedName(next.to, c)}. In den ersten ${c.transitionDays} Tagen mit dem alten Futter mischen.` }));
  }
  const short = stockDays(data, now).filter((s) => s.kg !== null && s.days !== null && s.days < c.stockLead);
  state.low = short.map((s) => s.id);
  const fresh = short.filter((s) => !old.low.includes(s.id));
  if (fresh.length) {
    const body = fresh.map((s) => `${c.components.find((x) => x.id === s.id)?.name}: ${s.days ? `reicht noch etwa ${s.days} ${s.days === 1 ? "Tag" : "Tage"}` : "aufgebraucht"}`).join("\n");
    active.filter((m) => m.role === "admin").forEach((m) => messages.push({ memberId: m.id, barrelId: null, title: "Futter nachbestellen", body }));
  }
  return { messages, state };
}
var isQuiet = (d, c) => {
  const h = d.getHours();
  return c.quietFrom <= c.quietTo ? h >= c.quietFrom && h < c.quietTo : h >= c.quietFrom || h < c.quietTo;
};
var dailyDue = (now, dailyAt, lastDay) => {
  const [h, m] = dailyAt.split(":").map(Number), late = now.getHours() * 60 + now.getMinutes() - h * 60 - m;
  return lastDay !== dayKey(now) && late >= 0 && late < 180;
};

// functions-src/index.ts
(0, import_app.initializeApp)();
var db = (0, import_firestore.getFirestore)();
(0, import_v2.setGlobalOptions)({ region: "europe-west3", maxInstances: 2, memory: "256MiB" });
var plain = (v) => v instanceof import_firestore.Timestamp ? v.toDate() : Array.isArray(v) ? v.map(plain) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
var rows = async (q) => (await q.get()).docs.map((d) => ({ ...plain(d.data()), id: d.id }));
var config = async () => fullConfig(plain((await db.doc("config/app").get()).data() ?? {}));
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
  if (!snap || isQuiet(/* @__PURE__ */ new Date(), await config())) return;
  await send(await issueMessages([{ ...plain(snap.data()), id: snap.id }]));
  await snap.ref.update({ notifiedAt: /* @__PURE__ */ new Date() });
});
var testnachricht = (0, import_firestore2.onDocumentWritten)("pushTokens/{token}", async (event) => {
  const a = event.data?.after.data(), b = event.data?.before.data();
  if (!a?.testAt || b?.testAt && b.testAt.toMillis() === a.testAt.toMillis()) return;
  await (0, import_messaging.getMessaging)().send({
    token: event.params.token,
    data: { title: "Push funktioniert", body: "Ab jetzt meldet sich die App \u201EFuttertonnen\u201C bei dir.", barrelId: "" },
    webpush: { headers: { Urgency: "high", TTL: "600" } }
  });
});
var taeglichePruefung = (0, import_scheduler.onSchedule)({ schedule: "0,30 * * * *", timeZone: "Europe/Berlin" }, async () => {
  const now = /* @__PURE__ */ new Date(), cfg = await config();
  if (!isQuiet(now, cfg)) {
    const held = (await db.collection("issues").where("doneBy", "==", null).get()).docs.filter((d) => !d.data().notifiedAt && d.createTime.toMillis() < now.getTime() - 6e5);
    if (held.length) {
      const batch2 = db.batch();
      held.forEach((d) => batch2.update(d.ref, { notifiedAt: now }));
      await batch2.commit();
      await send(await issueMessages(held.map((d) => ({ ...plain(d.data()), id: d.id }))));
    }
  }
  const ref = db.doc("state/daily"), old = { day: "", change: "", low: [], ...(await ref.get()).data() };
  if (!dailyDue(now, cfg.dailyAt, old.day)) return;
  const [members, barrels, entries, claims, stock, alerts] = await Promise.all([
    rows(db.collection("members")),
    rows(db.collection("barrels")),
    rows(db.collection("entries").where("at", ">", new Date(now.getTime() - 400 * 864e5))),
    rows(db.collection("claims")),
    rows(db.collection("stock")),
    rows(db.collection("alerts"))
  ]);
  const data = { members, barrels, entries, claims, stock, issues: [], moves: [], config: cfg };
  const plan = planDay(data, alerts, now), notices = planNotices(data, old, now);
  const batch = db.batch();
  alerts.filter((a) => !plan.alerts.some((x) => x.id === a.id)).forEach((a) => batch.delete(db.doc("alerts/" + a.id)));
  plan.alerts.forEach(({ id, ...a }) => batch.set(db.doc("alerts/" + id), a));
  batch.set(ref, notices.state);
  await batch.commit();
  await send([...plan.messages, ...notices.messages]);
});
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  handlungsbedarf,
  taeglichePruefung,
  testnachricht
});

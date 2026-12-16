import express, { type Response, type NextFunction } from "express";
import crypto from "crypto";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { requireAdmin } from "./admin";
import { listWorkspaceSummaries } from "./workspace";
import { plansFor } from "./billing";
import { ACTIVITY, FACTS, DAILY, allAccounts, buildRollup, factsFrom, noteSeen, purgeOldRollups, rebuildAnalytics, trimActiveDays } from "./analyticsFacts";
import { addDays, buildAttribution, buildCohorts, buildFunnel, buildSetupReport, fijiDate, sumRollups, weekStart, type DayRollup, type UserFacts } from "../src/lib/analyticsEngine";
import { PACK_CURRENCY } from "../src/lib/countryPack";

// Analytics for platform admins (Admin → Analytics), and the app's usage events behind them.
// - The app sends which screens and actions people use (names only, never what they typed). They're kept as
//   one document per person per day, app_activity/{uid}_{YYYY-MM-DD}: counts by screen and action, the kind of
//   device and the app version. Deleted with the account, and after 400 days by the daily job.
// - Reports read the server-only collections directly (accounts, flat documents, booking requests,
//   marketplace, plans, AI use, API keys, errors). Exports for studies use anonymous ids.

export { ACTIVITY };
const KEEP_DAYS = 400;
const NAME = /^[a-z][a-z0-9_]{1,39}$/;
/** People already noted as seen today (per server process), so a batch of events doesn't rewrite it. */
const seenToday = new Set<string>();
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) => h(req, res).catch(next);
const round2 = (n: number) => Math.round(n * 100) / 100;
const inc = (m: Record<string, number>, k: string, by = 1) => { m[k] = (m[k] || 0) + by; };
const top = (m: Record<string, number>, n = 10) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));

/** A stable anonymous id for exports (the same person always gets the same id; it can't be turned back into theirs). */
export function anonId(uid: string) {
  const salt = process.env.ANALYTICS_SALT || process.env.PORTAL_SESSION_SECRET || "frilensa";
  return crypto.createHmac("sha256", salt).update(String(uid)).digest("hex").slice(0, 12);
}

// ---------- Usage events from the app ----------

/** POST /api/analytics/events: screens and actions the signed-in person used, in small batches. */
export function createAnalyticsRouter() {
  const router = express.Router();
  router.use(requireUser, rateLimit({ name: "analytics", max: 30, windowMs: 60_000 }));
  router.post("/events", wrap(async (req, res) => {
    const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, 100) : [];
    // Add up repeats in the batch first: one increment per name.
    const counts: Record<string, number> = {};
    let n = 0;
    for (const e of events) {
      const kind = e?.type === "action" ? "actions" : e?.type === "screen" ? "screens" : null;
      const name = String(e?.name || "");
      if (!kind || !NAME.test(name)) continue;
      inc(counts, `${kind}.${name}`);
      n++;
    }
    // Counts as nested maps, so one merged write carries everything (screens: { home: +2 }, actions: { saved: +1 }).
    const nested: Record<string, Record<string, any>> = {};
    for (const [key, count] of Object.entries(counts)) { const [kind, name] = key.split("."); (nested[kind] ||= {})[name] = FieldValue.increment(count); }
    if (!n) return res.json({ ok: true, recorded: 0 });
    const uid = req.user!.uid;
    const date = fijiDate();
    const device = ["phone", "tablet", "desktop"].includes(req.body?.device) ? req.body.device : "";
    const version = String(req.body?.version || "").replace(/[^0-9.]/g, "").slice(0, 12);
    const ref = getAdminDb().collection(ACTIVITY).doc(`${uid}_${date}`);
    // One write for the batch (it used to be two, plus one more for "last seen"). Device and version keep their last known values.
    await ref.set({ uid, date, ...(device ? { device } : {}), ...(version ? { version } : {}), updatedAt: new Date().toISOString(), events: FieldValue.increment(n), ...nested }, { merge: true });
    // "Last seen" changes once a day per person, so it is written once per day per person, not with every batch.
    const seenKey = `${uid}_${date}`;
    if (!seenToday.has(seenKey)) { await noteSeen(uid, date); seenToday.add(seenKey); if (seenToday.size > 5000) seenToday.clear(); }
    res.json({ ok: true, recorded: n });
  }));
  return router;
}

/** Removes usage records older than KEEP_DAYS (daily job). */
export async function purgeOldActivity() {
  const cutoff = addDays(fijiDate(), -KEEP_DAYS);
  const snap = await getAdminDb().collection(ACTIVITY).where("date", "<", cutoff).limit(2000).get();
  await Promise.all(snap.docs.map(d => d.ref.delete()));
  return { activityPurged: snap.size, analyticsTrimmed: await trimActiveDays(), rollupsPurged: await purgeOldRollups(KEEP_DAYS) };
}

// ---------- Reports ----------

/** Everything in a date range, from a collection with an ISO date or timestamp field. */
async function inRange(collection: string, field: string, from: string, to: string, limit = 20000) {
  const snap = await getAdminDb().collection(collection).where(field, ">=", from).where(field, "<=", `${to}`).limit(limit).get();
  return snap.docs.map(d => d.data());
}

const reportCache = new Map<string, { at: number; value: any }>();

/** The full analytics report for the last `days` days (cached for five minutes). */
export async function buildReport(days: number) {
  const key = String(days);
  const cached = reportCache.get(key);
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.value;
  const db = getAdminDb();
  const today = fijiDate();
  const from = addDays(today, -(days - 1));
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  const months = [...new Set(dates.map(d => d.slice(0, 7)))];

  const [accounts, rollupDocs, peopleSnap, todayLive, wauCount, mauCount, docs, requests, listings, mktRequests, holds, subs, payments, keys, hooks, errors, dirListings, dirBookings, summaries] = await Promise.all([
    allAccounts(),
    db.collection(DAILY).where("date", ">=", from).where("date", "<=", today).limit(400).get().then(s => s.docs.map(d => d.data() as DayRollup)),
    db.collection(FACTS).where("created", ">=", addDays(weekStart(today), -7 * 7) < from ? addDays(weekStart(today), -7 * 7) : from).limit(30000).get(),
    buildRollup(today, false),
    db.collection(FACTS).where("lastSeen", ">=", addDays(today, -6)).count().get().then(c => c.data().count),
    db.collection(FACTS).where("lastSeen", ">=", addDays(today, -29)).count().get().then(c => c.data().count),
    inRange("documents", "issueDate", from, today),
    inRange("quote_requests", "createdAt", from, today),
    db.collection("marketplace_listings").limit(5000).get().then(s => s.docs.map(d => d.data())),
    inRange("marketplace_requests", "createdAt", from, today),
    db.collection("marketplace_bookings").where("kind", "==", "booking").limit(5000).get().then(s => s.docs.map(d => d.data())),
    db.collection("subscriptions").limit(20000).get().then(s => s.docs.map(d => d.data())),
    db.collection("subscription_payments").where("status", "==", "approved").limit(20000).get().then(s => s.docs.map(d => d.data())),
    db.collection("api_keys").limit(20000).get().then(s => s.docs.map(d => d.data())),
    db.collection("webhooks").limit(20000).get().then(s => s.size),
    db.collection("client_errors").limit(2000).get().then(s => s.docs.map(d => d.data())),
    db.collection("directory_listings").where("listed", "==", true).limit(5000).get().then(s => s.size),
    inRange("directory_bookings", "createdAt", from, today),
    listWorkspaceSummaries(5000)
  ]);
  const aiUsage = (await Promise.all(months.map(m => db.collection("ai_usage").where("month", "==", m).limit(20000).get()))).flatMap(s => s.docs.map(d => d.data()));

  // Users
  const live = accounts.filter(a => !a.disabled);
  const signupsByDay: Record<string, number> = {};
  for (const a of accounts) { const d = a.created ? fijiDate(new Date(a.created)) : ""; if (d >= from) inc(signupsByDay, d); }
  const providers: Record<string, number> = {};
  live.forEach(a => inc(providers, a.provider === "google.com" ? "Google" : a.provider === "password" ? "Email and password" : a.provider));

  // Engagement, from the daily rollups (today is read live, as the job hasn't run yet)
  const rollups = new Map<string, DayRollup>(rollupDocs.map(r => [r.date, r]));
  rollups.set(today, todayLive);
  const inPeriod = dates.map(d => rollups.get(d)).filter(Boolean) as DayRollup[];
  const total = sumRollups(inPeriod);
  const activeSeries = dates.map(d => ({ date: d, active: rollups.get(d)?.active || 0, signups: signupsByDay[d] || 0 }));
  const firstRollup = inPeriod.length ? inPeriod.reduce((m, r) => r.date < m ? r.date : m, today) : null;

  // People: funnel, cohorts and campaigns come from each person's facts row.
  const people: UserFacts[] = peopleSnap.docs.map(d => factsFrom(d.id, d.data())).filter(f => f.created);
  const signedUp = people.filter(f => f.created >= from && f.created <= today);
  const funnel = buildFunnel(signedUp);
  const attribution = buildAttribution(signedUp);
  const setup = buildSetupReport(signedUp);
  const cohorts = buildCohorts(people, today);

  // Workspaces and plans
  const plans = await plansFor(summaries.map(s => s.uid));
  const planCount: Record<string, number> = {};
  summaries.forEach(s => inc(planCount, plans.get(s.uid) || "free"));
  const withDocs = summaries.filter(s => s.documents > 0).length;
  const avg = (k: "clients" | "documents" | "projects") => summaries.length ? round2(summaries.reduce((t, s) => t + s[k], 0) / summaries.length) : 0;

  // Documents and money (issued in the range)
  const byType: Record<string, number> = {}, byStatus: Record<string, number> = {};
  const money: Record<string, { invoiced: number; paid: number; outstanding: number; count: number }> = {};
  const invoicedByMonth: Record<string, Record<string, number>> = {};
  const docOwners = new Set<string>();
  for (const d of docs as any[]) {
    inc(byType, d.type || "other");
    docOwners.add(d.consultantId);
    if (d.type !== "invoice") continue;
    inc(byStatus, d.status || "draft");
    if (d.status === "draft" || d.status === "cancelled") continue;
    const cur = d.currency || PACK_CURRENCY;
    const m = (money[cur] ||= { invoiced: 0, paid: 0, outstanding: 0, count: 0 });
    const total = Number(d.total) || 0;
    const paid = d.status === "paid" ? total : Math.min(total, Number(d.amountPaid) || 0);
    m.invoiced += total; m.paid += paid; m.outstanding += Math.max(0, total - paid); m.count++;
    (invoicedByMonth[String(d.issueDate).slice(0, 7)] ||= {})[cur] = round2(((invoicedByMonth[String(d.issueDate).slice(0, 7)] || {})[cur] || 0) + total);
  }
  Object.values(money).forEach(m => { m.invoiced = round2(m.invoiced); m.paid = round2(m.paid); m.outstanding = round2(m.outstanding); });
  const quotes = (docs as any[]).filter(d => d.type === "quote");
  const quotesWon = quotes.filter(d => ["accepted", "converted", "invoiced"].includes(d.status)).length;

  // Bookings
  const byChannel: Record<string, number> = {}, bookingsByDay: Record<string, number> = {};
  let quoted = 0;
  for (const r of requests as any[]) {
    inc(byChannel, r.channel || "rate_card");
    inc(bookingsByDay, fijiDate(new Date(r.createdAt)));
    if (r.documentId || ["quoted", "quote_accepted", "invoiced", "part_paid", "paid"].includes(r.lastStage)) quoted++;
  }

  // Marketplace
  const mkt = { byStatus: {} as Record<string, number>, byKind: {} as Record<string, number>, industries: {} as Record<string, number>, categories: {} as Record<string, number>, cities: {} as Record<string, number> };
  for (const l of listings as any[]) {
    inc(mkt.byStatus, l.status); inc(mkt.byKind, l.kind === "service" ? "Services" : l.forRent && l.forSale ? "Gear to rent and buy" : l.forRent ? "Gear to rent" : "Gear for sale");
    if (l.status === "live") { inc(mkt.industries, l.industry); inc(mkt.categories, l.category); if (l.city) inc(mkt.cities, l.city); }
  }
  const mktInbox = (requests as any[]).filter(r => r.channel === "marketplace").length;
  const rentalsConfirmed = (holds as any[]).filter(h => h.status !== "cancelled" && String(h.createdAt) >= from).length;

  // Revenue
  const revenueByMonth: Record<string, number> = {};
  let revenue = 0;
  for (const p of payments as any[]) {
    const d = String(p.approvedAt || p.createdAt).slice(0, 10);
    if (d < from) continue;
    revenue += Number(p.amount) || 0;
    inc(revenueByMonth, d.slice(0, 7), Number(p.amount) || 0);
  }
  const paidSubs = (subs as any[]).filter(s => s.status === "active" && ["pro", "premium"].includes(s.plan) && !["early_access"].includes(s.method));

  // AI, API, errors
  const ai = { scans: 0, assistantMessages: 0, users: new Set<string>() };
  for (const u of aiUsage as any[]) { ai.scans += Number(u.scans) || 0; ai.assistantMessages += Number(u.assistantMessages) || 0; ai.users.add(u.uid); }
  const errorScreens: Record<string, number> = {};
  let errorsInRange = 0;
  for (const e of errors as any[]) { if (String(e.lastSeen || "").slice(0, 10) >= from) { errorsInRange += Number(e.count) || 1; inc(errorScreens, e.screen || "unknown", Number(e.count) || 1); } }

  const report = {
    generatedAt: new Date().toISOString(), from, to: today, days,
    users: {
      total: live.length, verified: live.filter(a => a.verified).length, newInRange: Object.values(signupsByDay).reduce((a, b) => a + b, 0),
      signedInInRange: live.filter(a => a.lastSignIn && fijiDate(new Date(a.lastSignIn)) >= from).length,
      providers: top(providers)
    },
    engagement: {
      dau: todayLive.active, wau: Math.max(wauCount, todayLive.active), mau: Math.max(mauCount, todayLive.active),
      activeInRange: new Set(people.filter(f => f.lastSeen >= from).map(f => f.uid)).size, series: activeSeries,
      screens: top(total.screens, 20), actions: top(total.actions, 30), devices: top(total.devices), versions: top(total.versions, 5),
      trackingSince: firstRollup
    },
    rollups: { days: inPeriod.length, of: days, firstDay: firstRollup, peopleTracked: people.length },
    funnel, attribution, setup, truncated: peopleSnap.size >= 30000,
    retention: cohorts,
    workspaces: { total: summaries.length, withDocuments: withDocs, avgClients: avg("clients"), avgDocuments: avg("documents"), avgProjects: avg("projects"), plans: planCount, createdDocsInRange: docOwners.size },
    documents: { byType, invoiceStatus: byStatus, money, invoicedByMonth, quotes: quotes.length, quotesWon, quoteWinRate: quotes.length ? Math.round(quotesWon / quotes.length * 100) : null },
    bookings: { total: requests.length, byChannel: top(byChannel), byDay: dates.map(d => ({ date: d, count: bookingsByDay[d] || 0 })), quoted, conversion: requests.length ? Math.round(quoted / requests.length * 100) : null, directoryBookings: dirBookings.length, directoryListings: dirListings },
    marketplace: { listings: listings.length, byStatus: mkt.byStatus, byKind: top(mkt.byKind), topIndustries: top(mkt.industries, 8), topCategories: top(mkt.categories, 10), topCities: top(mkt.cities, 8), requests: mktInbox + mktRequests.length, agentRequests: mktRequests.length, rentalsConfirmed },
    plans: { paying: paidSubs.length, byMethod: top(paidSubs.reduce((m: Record<string, number>, s: any) => { inc(m, s.method); return m; }, {})), revenue: round2(revenue), revenueByMonth },
    ai: { scans: ai.scans, assistantMessages: ai.assistantMessages, users: ai.users.size },
    api: { activeKeys: (keys as any[]).filter(k => !k.revokedAt).length, keyOwners: new Set((keys as any[]).filter(k => !k.revokedAt).map(k => k.uid)).size, apiBookings: byChannel.api || 0, webhooks: hooks },
    errors: { inRange: errorsInRange, topScreens: top(errorScreens, 8) }
  };
  reportCache.set(key, { at: Date.now(), value: report });
  return report;
}

// ---------- Exports for studies ----------

const csvCell = (v: unknown) => { const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCsv = (rows: Record<string, unknown>[], columns: string[]) => [columns.join(","), ...rows.map(r => columns.map(c => csvCell(r[c])).join(","))].join("\n");

export const DATASETS = ["users", "journeys", "activity", "documents", "bookings", "listings", "setup"] as const;

/** One anonymised dataset as CSV: no names, emails or free text; people appear as anonymous ids. */
export async function exportDataset(dataset: string, days: number): Promise<{ csv: string; rows: number }> {
  const today = fijiDate();
  const from = addDays(today, -(days - 1));
  if (dataset === "users") {
    const accounts = await allAccounts();
    const plans = await plansFor(accounts.map(a => a.uid));
    const rows = accounts.map(a => ({ user: anonId(a.uid), signed_up: a.created.slice(0, 10), last_sign_in: a.lastSignIn.slice(0, 10), verified: a.verified, sign_in_with: a.provider, plan: plans.get(a.uid) || "free", disabled: a.disabled }));
    return { csv: toCsv(rows, ["user", "signed_up", "last_sign_in", "verified", "sign_in_with", "plan", "disabled"]), rows: rows.length };
  }
  if (dataset === "journeys") {
    // Days from sign-up to each first step, per anonymous person: what the funnel and campaign tables are made of.
    const snap = await getAdminDb().collection(FACTS).where("created", ">=", from).limit(50000).get();
    const gap = (from: string, to: string) => from && to ? Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)) : "";
    const rows = snap.docs.map(d => factsFrom(d.id, d.data())).map(f => ({ user: anonId(f.uid), signed_up: f.created, campaign: f.campaign || "direct", campaign_source: f.source, verified: f.verified, days_to_open: gap(f.created, f.firstSeen), days_to_client: gap(f.created, f.clientAt), days_to_document: gap(f.created, f.documentAt), days_to_invoice: gap(f.created, f.invoiceAt), days_to_paid: gap(f.created, f.paidAt), active_days_90: f.activeDates.length, last_seen: f.lastSeen }));
    return { csv: toCsv(rows, ["user", "signed_up", "campaign", "campaign_source", "verified", "days_to_open", "days_to_client", "days_to_document", "days_to_invoice", "days_to_paid", "active_days_90", "last_seen"]), rows: rows.length };
  }
  if (dataset === "setup") {
    // What each (anonymous) person chose in the first-login walkthrough, with their first steps. No names or typed text.
    const snap = await getAdminDb().collection(FACTS).where("created", ">=", from).limit(50000).get();
    const rows = snap.docs.map(d => factsFrom(d.id, d.data())).filter(f => f.setup).map(f => ({ user: anonId(f.uid), signed_up: f.created, campaign: f.campaign || "direct", status: f.setup!.status, mode: f.setup!.mode, use_case: f.setup!.role, heard_from: f.setup!.heardFrom, goals: f.setup!.goals.join(" "), features: f.setup!.features.join(" "), made_document: !!f.documentAt, invoiced: !!f.invoiceAt, paid_plan: !!f.paidAt, active_days_90: f.activeDates.length }));
    return { csv: toCsv(rows, ["user", "signed_up", "campaign", "status", "mode", "use_case", "heard_from", "goals", "features", "made_document", "invoiced", "paid_plan", "active_days_90"]), rows: rows.length };
  }
  if (dataset === "activity") {
    const rows = (await inRange(ACTIVITY, "date", from, today, 50000)).map((a: any) => ({ user: anonId(a.uid), date: a.date, device: a.device, app_version: a.version, events: a.events, screens: a.screens || {}, actions: a.actions || {} }));
    return { csv: toCsv(rows, ["user", "date", "device", "app_version", "events", "screens", "actions"]), rows: rows.length };
  }
  if (dataset === "documents") {
    const rows = (await inRange("documents", "issueDate", from, today, 50000)).map((d: any) => ({ user: anonId(d.consultantId), type: d.type, status: d.status, currency: d.currency || PACK_CURRENCY, total: Number(d.total) || 0, vat: Number(d.vatAmount) || 0, lines: Array.isArray(d.items) ? d.items.length : 0, issue_month: String(d.issueDate).slice(0, 7) }));
    return { csv: toCsv(rows, ["user", "type", "status", "currency", "total", "vat", "lines", "issue_month"]), rows: rows.length };
  }
  if (dataset === "bookings") {
    const rows = (await inRange("quote_requests", "createdAt", from, today, 50000)).map((r: any) => ({ business: anonId(r.uid), channel: r.channel || "rate_card", created: String(r.createdAt).slice(0, 10), currency: r.currency || PACK_CURRENCY, estimate: Number(r.estimate) || 0, items: Array.isArray(r.items) ? r.items.length : 0, stage: r.lastStage || r.status, quoted: !!r.documentId }));
    return { csv: toCsv(rows, ["business", "channel", "created", "currency", "estimate", "items", "stage", "quoted"]), rows: rows.length };
  }
  if (dataset === "listings") {
    const snap = await getAdminDb().collection("marketplace_listings").limit(20000).get();
    const rows = snap.docs.map(d => d.data() as any).map(l => ({ owner: l.ownerUid ? anonId(l.ownerUid) : "frilensa", kind: l.kind, status: l.status, managed: !!l.managed, industry: l.industry, category: l.category, city: l.city, for_rent: !!l.forRent, for_sale: !!l.forSale, rent: l.rent?.amount ?? "", rent_unit: l.rent?.unit ?? "", sale_price: l.salePrice ?? "", service_price: l.price?.amount ?? "", photos: (l.photos || []).length, created: String(l.createdAt).slice(0, 10) }));
    return { csv: toCsv(rows, ["owner", "kind", "status", "managed", "industry", "category", "city", "for_rent", "for_sale", "rent", "rent_unit", "sale_price", "service_price", "photos", "created"]), rows: rows.length };
  }
  throw new Error("Unknown dataset.");
}

/** /api/admin/analytics: the report, and anonymised CSV exports. Platform admins only. */
export function createAdminAnalyticsRouter() {
  const router = express.Router();
  router.use(requireUser, requireAdmin, rateLimit({ name: "admin-analytics", max: 30, windowMs: 60_000 }));
  const daysOf = (v: unknown) => Math.min(366, Math.max(1, Math.round(Number(v) || 30)));
  router.get("/", wrap(async (req, res) => {
    if (req.query.fresh === "1") reportCache.delete(String(daysOf(req.query.days)));
    res.json(await buildReport(daysOf(req.query.days)));
  }));
  // Rebuilds the daily rollups and every person's row from what is stored (first run, or after a repair).
  router.post("/rebuild", rateLimit({ name: "analytics-rebuild", max: 3, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    const result = await rebuildAnalytics(daysOf(req.body?.days ?? req.query.days ?? 120));
    reportCache.clear();
    res.json({ ok: true, ...result });
  }));
  router.get("/export/:dataset", wrap(async (req, res) => {
    const dataset = String(req.params.dataset);
    if (!(DATASETS as readonly string[]).includes(dataset)) return res.status(400).json({ error: `Choose one of: ${DATASETS.join(", ")}.` });
    const days = daysOf(req.query.days);
    const { csv } = await exportDataset(dataset, days);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="frilensa-${dataset}-${fijiDate()}-${days}d.csv"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(csv);
  }));
  return router;
}

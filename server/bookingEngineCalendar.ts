import express, { type NextFunction, type Response } from "express";
import crypto from "crypto";
import { actAsOwner } from "./bookingEngineTeam";
import { getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { moduleSettings } from "./platformConfig";
import { checkUrl } from "./webhooks";
import { EngineError, text, loadResources, loadBookings, allowance, PROFILES, RESOURCES, BOOKINGS } from "./bookingEngine";
import { buildIcal, parseIcal } from "../src/lib/bookingIcal";
import { engineReport, reportCsv } from "../src/lib/bookingReport";
import { occupiedRange, type EngineBooking, type Resource } from "../src/lib/bookingEngine";
import { addDays, isDate } from "../src/lib/marketplaceRental";
import { fijiDay } from "../src/lib/marketingSchedule";

// Calendar sync and reports for the Bookings module (Pro): a private iCal feed of confirmed bookings and blocks for
// Google or Apple Calendar, other calendars (Airbnb, Booking.com, Google) read in as blocks so the same dates close
// here, and the utilisation and revenue report. The feed's address is a secret token (server-only `be_ical`);
// calendars are fetched only from public https addresses, with a timeout and a size limit.

export const ICAL_TOKENS = "be_ical";
const MAX_IMPORTS = 10;
const MAX_BYTES = 2_000_000;

export interface CalendarImport { id: string; resourceId: string; name: string; url: string; lastSyncedAt?: string; lastError?: string; count?: number }

const handler = (h: (req: any, res: Response) => Promise<unknown>) => (req: any, res: Response, next: NextFunction) => h(req, res).catch(err => {
  if (err instanceof EngineError) return res.status(err.status).json({ error: err.message, ...err.extra });
  if (typeof err?.status === "number" && err.status < 500 && err.message) return res.status(err.status).json({ error: err.message });
  next(err);
});
const hash = (s: string) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 16);

async function requirePro(uid: string) {
  const { features } = await allowance(uid);
  if (!features.ical) throw new EngineError(402, "Calendar sync is on the Pro plan.", { limit: "feature" });
}

/** Fetches a public https calendar, following a few redirects (each checked again) with a timeout and size limit. */
async function fetchCalendar(raw: string): Promise<string> {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    const u = await checkUrl(url);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10_000);
    try {
      const res = await fetch(u.toString(), { redirect: "manual", signal: ctl.signal, headers: { Accept: "text/calendar, text/plain, */*", "User-Agent": "Frilensa-Calendar-Sync" } });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { url = new URL(res.headers.get("location")!, u).toString(); continue; }
      if (!res.ok) throw Object.assign(new Error(`That calendar answered with an error (${res.status}).`), { status: 400 });
      if (Number(res.headers.get("content-length") || 0) > MAX_BYTES) throw Object.assign(new Error("That calendar is too large."), { status: 400 });
      const body = await res.text();
      if (body.length > MAX_BYTES) throw Object.assign(new Error("That calendar is too large."), { status: 400 });
      if (!/BEGIN:VCALENDAR/i.test(body)) throw Object.assign(new Error("That address isn't a calendar feed (.ics)."), { status: 400 });
      return body;
    } catch (err: any) {
      if (err?.name === "AbortError") throw Object.assign(new Error("That calendar took too long to answer."), { status: 400 });
      throw err;
    } finally { clearTimeout(timer); }
  }
  throw Object.assign(new Error("That calendar redirected too many times."), { status: 400 });
}

/** Reads one linked calendar and makes its events blocks on the thing it is linked to. Old blocks from it are replaced. */
export async function syncImport(uid: string, imp: CalendarImport): Promise<{ count: number }> {
  const db = getAdminDb();
  const r = (await db.collection(RESOURCES).doc(`${uid}_${imp.resourceId}`).get()).data()?.resource as Resource | undefined;
  if (!r) throw new EngineError(404, "That thing isn't set up for booking.");
  const today = fijiDay(), horizon = addDays(today, 400);
  const events = parseIcal(await fetchCalendar(imp.url)).filter(e => e.to >= today && e.from <= horizon);
  const now = new Date().toISOString();
  const fresh = events.map(e => {
    const id = `ics_${hash(`${imp.id}|${e.uid}|${e.from}`)}`;
    const booking: EngineBooking = { id, resourceId: r.id, status: "confirmed", block: true, from: e.from, to: e.to, quantity: 1, note: `From ${imp.name}: ${e.summary}`.slice(0, 200), source: "import", createdAt: now };
    return { id, doc: { ownerUid: uid, resourceId: r.id, from: e.from, to: e.to, status: "confirmed", month: today.slice(0, 7), counts: false, importId: imp.id, booking } };
  });
  const old = await db.collection(BOOKINGS).where("ownerUid", "==", uid).where("importId", "==", imp.id).limit(2000).get();
  const keep = new Set(fresh.map(f => `${uid}_${f.id}`));
  const ops: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  old.docs.filter(d => !keep.has(d.id)).forEach(d => ops.push(b => b.delete(d.ref)));
  fresh.forEach(f => ops.push(b => b.set(db.collection(BOOKINGS).doc(`${uid}_${f.id}`), f.doc)));
  for (let i = 0; i < ops.length; i += 400) { const batch = db.batch(); ops.slice(i, i + 400).forEach(op => op(batch)); await batch.commit(); }
  return { count: fresh.length };
}

async function loadImports(uid: string): Promise<CalendarImport[]> {
  return ((await getAdminDb().collection(PROFILES).doc(uid).get()).data()?.imports || []) as CalendarImport[];
}
async function saveImports(uid: string, imports: CalendarImport[]) {
  await getAdminDb().collection(PROFILES).doc(uid).set({ imports, hasImports: imports.length > 0 }, { merge: true });
}

async function runSync(uid: string, imp: CalendarImport): Promise<CalendarImport> {
  try { const { count } = await syncImport(uid, imp); return { ...imp, lastSyncedAt: new Date().toISOString(), lastError: "", count }; }
  catch (e: any) { return { ...imp, lastSyncedAt: new Date().toISOString(), lastError: String(e?.message || "Could not read that calendar.").slice(0, 200) }; }
}

/** Daily: refresh every linked calendar (module on only). */
export async function dailyEngineSync() {
  if (!(await moduleSettings()).bookingEngine.enabled) return { calendarsSynced: 0 };
  const snap = await getAdminDb().collection(PROFILES).where("hasImports", "==", true).limit(2000).get();
  let n = 0;
  for (const d of snap.docs) {
    const uid = d.id;
    try {
      await requirePro(uid);
      const imports = await loadImports(uid);
      const next: CalendarImport[] = [];
      for (const imp of imports) { next.push(await runSync(uid, imp)); n++; }
      await saveImports(uid, next);
    } catch (err: any) { if (!(err instanceof EngineError)) console.warn("[engine-sync] Skipped one account:", err?.message || err); }
  }
  return { calendarsSynced: n };
}

/** Owner routes (mounted on /api/engine): calendar feed, linked calendars and the report. */
export function createEngineCalendarOwnerRouter() {
  const router = express.Router();
  router.use(requireUser, actAsOwner, rateLimit({ name: "engine-calendar", max: 60, windowMs: 60_000 }));
  router.use((req, res, next) => { moduleSettings().then(m => m.bookingEngine.enabled ? next() : res.status(503).json({ error: "Bookings are not switched on yet.", moduleOff: "bookingEngine" })).catch(next); });

  // The private feed address. Pressing "new address" makes the old one stop working.
  router.post("/ical", handler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    await requirePro(uid);
    const db = getAdminDb();
    const old = await db.collection(ICAL_TOKENS).where("uid", "==", uid).limit(10).get();
    const token = crypto.randomBytes(24).toString("base64url");
    const batch = db.batch();
    old.docs.forEach(d => batch.delete(d.ref));
    batch.set(db.collection(ICAL_TOKENS).doc(token), { uid, createdAt: new Date().toISOString() });
    batch.set(db.collection(PROFILES).doc(uid), { icalToken: token }, { merge: true });
    await batch.commit();
    res.json({ token });
  }));
  router.delete("/ical", handler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid, db = getAdminDb();
    const old = await db.collection(ICAL_TOKENS).where("uid", "==", uid).limit(10).get();
    const batch = db.batch();
    old.docs.forEach(d => batch.delete(d.ref));
    batch.set(db.collection(PROFILES).doc(uid), { icalToken: "" }, { merge: true });
    await batch.commit();
    res.json({ ok: true });
  }));

  router.get("/imports", handler(async (req: AuthedRequest, res) => { res.json({ imports: await loadImports(req.user!.uid) }); }));
  router.post("/imports", handler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    await requirePro(uid);
    const b = req.body || {};
    const url = text(b.url, 1000);
    await checkUrl(url); // must be a public https address
    const resourceId = text(b.resourceId, 60);
    if (!(await getAdminDb().collection(RESOURCES).doc(`${uid}_${resourceId}`).get()).exists) throw new EngineError(404, "Choose which thing this calendar is for.");
    const imports = await loadImports(uid);
    if (imports.length >= MAX_IMPORTS) throw new EngineError(400, `You can link up to ${MAX_IMPORTS} calendars.`);
    const first = await runSync(uid, { id: `i_${crypto.randomBytes(4).toString("hex")}`, resourceId, name: text(b.name, 60) || "Other calendar", url });
    if (first.lastError) throw new EngineError(400, first.lastError);
    await saveImports(uid, [...imports, first]);
    res.json({ import: first });
  }));
  router.post("/imports/:id/sync", handler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    await requirePro(uid);
    const imports = await loadImports(uid);
    const i = imports.findIndex(x => x.id === req.params.id);
    if (i < 0) throw new EngineError(404, "Calendar not found.");
    imports[i] = await runSync(uid, imports[i]);
    await saveImports(uid, imports);
    res.json({ import: imports[i] });
  }));
  router.delete("/imports/:id", handler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid, db = getAdminDb();
    const imports = await loadImports(uid);
    const old = await db.collection(BOOKINGS).where("ownerUid", "==", uid).where("importId", "==", String(req.params.id)).limit(2000).get();
    for (let i = 0; i < old.docs.length; i += 400) { const batch = db.batch(); old.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref)); await batch.commit(); }
    await saveImports(uid, imports.filter(x => x.id !== req.params.id));
    res.json({ ok: true });
  }));

  router.get("/report", handler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const to = isDate(req.query.to) ? String(req.query.to) : fijiDay();
    let from = isDate(req.query.from) ? String(req.query.from) : addDays(to, -29);
    if (from > to) from = to;
    if (from < addDays(to, -400)) from = addDays(to, -400);
    const [resources, bookings] = await Promise.all([loadResources(uid), loadBookings(uid, from, to)]);
    const rep = engineReport(resources, bookings, from, to);
    if (req.query.format === "csv") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="bookings-${from}-to-${to}.csv"`);
      return res.send(reportCsv(rep));
    }
    res.json({ report: rep });
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    console.error("[engine-calendar] Request failed:", err?.message || err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  });
  return router;
}

/** GET /api/public/reserve/feed/<token>.ics: the owner's calendar feed. No sign-in; the address is the secret. */
export function createIcalFeedRouter() {
  const router = express.Router();
  router.get("/feed/:file", rateLimit({ name: "engine-feed", max: 60, windowMs: 60_000, key: req => req.ip || "anon" }), handler(async (req, res) => {
    const token = String(req.params.file || "").replace(/\.ics$/i, "");
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return res.status(404).end();
    const owner = (await getAdminDb().collection(ICAL_TOKENS).doc(token).get()).data() as { uid: string } | undefined;
    if (!owner || !(await moduleSettings()).bookingEngine.enabled) return res.status(404).end();
    await requirePro(owner.uid).catch(() => { throw new EngineError(404, "Not found."); });
    const today = fijiDay();
    const [resources, bookings] = await Promise.all([loadResources(owner.uid), loadBookings(owner.uid, addDays(today, -60), addDays(today, 400))]);
    const byId = new Map(resources.map(r => [r.id, r]));
    const events = bookings.filter(b => b.status !== "cancelled" && b.status !== "pending" && b.source !== "import" && byId.has(b.resourceId)).flatMap(b => {
      const r = byId.get(b.resourceId)!;
      const range = occupiedRange(b.block ? "daily" : r.mode, b.from, b.to);
      if (!range) return [];
      const who = b.block ? "Blocked" : b.customer?.name || "Booking";
      return [{ uid: `${b.id}@frilensa`, summary: `${r.name}: ${who}${b.startTime ? ` ${b.startTime}` : ""}`, from: range.from, to: range.to, ...(b.note ? { description: b.note } : {}) }];
    });
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("Content-Disposition", 'inline; filename="bookings.ics"');
    res.send(buildIcal("Frilensa bookings", events));
  }));
  return router;
}

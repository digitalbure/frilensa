import express, { type NextFunction, type Response } from "express";
import crypto from "crypto";
import { actAsOwner } from "./bookingEngineTeam";
import { getAdminDb, requireUser, rateLimit, isEmail, type AuthedRequest } from "./security";
import { moduleSettings } from "./platformConfig";
import { readWorkspaceLists } from "./workspace";
import { enginePlanFor } from "./billing";
import { reconcileListing, reconcileAll, clearLink } from "./bookingEngineMarket";
import {
  cleanResource, engineLimits, kindInfo, planProblem, quoteBooking, slotsOn, unitsFree, weekOf, ENGINE_FEATURES, KIND_IDS,
  type EngineBooking, type Resource
} from "../src/lib/bookingEngine";
import { addDays, isDate } from "../src/lib/marketplaceRental";
import { fijiDay } from "../src/lib/marketingSchedule";
import { PACK_CURRENCY } from "../src/lib/countryPack";

// The Bookings module's owner routes (/api/engine): what a business lets people book, and its calendar.
// Resources and bookings live in server-only collections (docs/BOOKING_MODULE.md). Every route needs the module
// switched on by an admin; prices and availability are always worked out here, never taken from the browser.

export const PROFILES = "be_profiles";
export const RESOURCES = "be_resources";
export const BOOKINGS = "be_bookings";

export class EngineError extends Error { constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) { super(message); } }
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) => h(req, res).catch(err => {
  if (err instanceof EngineError) return res.status(err.status).json({ error: err.message, ...err.extra });
  next(err);
});
export const text = (v: unknown, max: number) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
const newId = (p: string) => `${p}_${crypto.randomBytes(5).toString("hex")}`;

export interface Profile { setupDone: boolean; kinds: string[]; instant: boolean; address: string; places: { id: string; name: string; address: string }[]; week: ReturnType<typeof weekOf>; completedAt?: string }

export async function loadResources(uid: string): Promise<Resource[]> {
  const snap = await getAdminDb().collection(RESOURCES).where("ownerUid", "==", uid).limit(1000).get();
  return snap.docs.map(d => d.data().resource as Resource).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}
export async function loadBookings(uid: string, from: string, to: string): Promise<EngineBooking[]> {
  const snap = await getAdminDb().collection(BOOKINGS).where("ownerUid", "==", uid).limit(5000).get();
  // Equality-only queries need no composite index; the date window is applied here.
  return snap.docs.map(d => d.data().booking as EngineBooking).filter(b => b.to >= from && b.from <= to);
}
async function bookingsThisMonth(uid: string) {
  const c = await getAdminDb().collection(BOOKINGS).where("ownerUid", "==", uid).where("month", "==", fijiDay().slice(0, 7)).where("counts", "==", true).count().get();
  return c.data().count;
}

/** Everything a plan allows right now. */
export async function allowance(uid: string) {
  const [plan, modules] = await Promise.all([enginePlanFor(uid), moduleSettings()]);
  const settings = modules.bookingEngine;
  return { plan, features: ENGINE_FEATURES[plan], limits: engineLimits(plan, settings) };
}

/** A resource from a form, checked against the plan and the number allowed. Throws what is wrong. */
export async function checkedResource(uid: string, raw: any, existing?: Resource): Promise<Resource> {
  const cleaned = cleanResource(raw, existing?.id);
  if (typeof cleaned === "string") throw new EngineError(400, cleaned);
  const { plan, limits } = await allowance(uid);
  const all = await loadResources(uid);
  const others = all.filter(r => r.id !== existing?.id);
  if (!existing && limits.resources >= 0 && all.length >= limits.resources) throw new EngineError(402, `Your plan includes ${limits.resources} bookable thing${limits.resources === 1 ? "" : "s"}. Upgrade for more.`, { limit: "resources" });
  const problem = planProblem(cleaned, plan, others.filter(r => r.mode === "slot").length);
  if (problem) throw new EngineError(402, problem, { limit: "feature" });
  // The links to gear and a marketplace listing are kept as they are: the browser can't set a listing.
  const { listingId: _drop, ...clean } = cleaned;
  return { ...clean, ...(existing?.gear && !clean.gear ? { gear: existing.gear } : {}), ...(existing?.listingId ? { listingId: existing.listingId } : {}), id: existing?.id || newId("r"), createdAt: existing?.createdAt || new Date().toISOString() };
}

export async function saveResource(uid: string, r: Resource) {
  await getAdminDb().collection(RESOURCES).doc(`${uid}_${r.id}`).set({ ownerUid: uid, resource: r, updatedAt: new Date().toISOString() });
}

interface BookingInput {
  resourceId: string; from: string; to: string; startTime?: string; endTime?: string; quantity?: number;
  hire?: "dry" | "wet"; addOns?: Record<string, number>; pickup?: string; returnTo?: string; deliveryAddress?: string;
  customer?: { name?: string; email?: string; phone?: string }; note?: string; block?: boolean; status?: string;
}

/**
 * Makes a booking or block for the owner. Confirmed bookings are checked against what is free inside a
 * transaction, so two at once can't take the last unit.
 */
export async function createBooking(uid: string, input: BookingInput, source: "owner" | "page" = "owner"): Promise<EngineBooking> {
  const db = getAdminDb();
  const snap = await db.collection(RESOURCES).doc(`${uid}_${text(input.resourceId, 60)}`).get();
  if (!snap.exists) throw new EngineError(404, "That item isn't set up for booking.");
  const r = snap.data()!.resource as Resource;
  const today = fijiDay();
  if (!isDate(input.from) || !isDate(input.to) || input.to < input.from) throw new EngineError(400, "Choose the dates.");
  const block = input.block === true;
  const quantity = Math.max(1, Math.min(r.rental.quantity, Math.round(Number(input.quantity)) || 1));
  const status = block ? "confirmed" : input.status === "pending" ? "pending" : "confirmed";

  let quote: EngineBooking["quote"]; let total: number | undefined;
  if (!block) {
    const customer = { name: text(input.customer?.name, 80), email: text(input.customer?.email, 120).toLowerCase(), phone: text(input.customer?.phone, 30) };
    if (!customer.name) throw new EngineError(400, "Add the customer's name.");
    if (customer.email && !isEmail(customer.email)) throw new EngineError(400, "That email address doesn't look right.");
    // The owner may enter past or short-notice bookings (phone and walk-ins), so no lead-time check here.
    const q = quoteBooking(r, { from: input.from, to: input.to, pickupTime: input.startTime, returnTime: input.endTime, quantity, hire: input.hire, addOns: input.addOns, pickup: input.pickup, returnTo: input.returnTo, deliveryAddress: input.deliveryAddress });
    if (typeof q === "string") throw new EngineError(400, q);
    quote = q; total = q.total;
    (input as any)._customer = customer;
  }

  const { limits } = await allowance(uid);
  if (!block && limits.bookingsPerMonth >= 0 && await bookingsThisMonth(uid) >= limits.bookingsPerMonth) {
    throw new EngineError(402, `Your plan includes ${limits.bookingsPerMonth} bookings a month. Upgrade for more.`, { limit: "bookings" });
  }

  const booking: EngineBooking = {
    id: newId("b"), resourceId: r.id, status: status as EngineBooking["status"], ...(block ? { block: true } : {}),
    from: input.from, to: input.to,
    ...(r.mode === "slot" && input.startTime ? { startTime: input.startTime, endTime: quote ? quote.returnTime : text(input.endTime, 5) } : {}),
    ...(!block && r.mode !== "slot" && input.startTime ? { startTime: text(input.startTime, 5) } : {}),
    quantity: block ? 1 : quantity,
    ...(block ? {} : { customer: (input as any)._customer }),
    ...(text(input.note, 500) ? { note: text(input.note, 500) } : {}),
    ...(quote ? { quote, total } : {}),
    source, createdAt: new Date().toISOString()
  };
  const ref = db.collection(BOOKINGS).doc(`${uid}_${booking.id}`);
  await db.runTransaction(async tx => {
    if (booking.status === "confirmed") {
      const held = await tx.get(db.collection(BOOKINGS).where("ownerUid", "==", uid).where("resourceId", "==", r.id).limit(2000));
      const others = held.docs.map(d => d.data().booking as EngineBooking).filter(b => b.to >= booking.from && b.from <= booking.to);
      if (r.mode === "slot" && !block) {
        const slot = slotsOn(r, booking.from, others).find(s => s.start === booking.startTime);
        if (!slot || slot.free < booking.quantity) throw new EngineError(409, slot ? `Only ${slot.free} seat${slot.free === 1 ? "" : "s"} left on that trip.` : "That start time isn't offered.");
      } else if (!block || r.mode !== "slot") {
        const free = unitsFree(r, others, booking.from, booking.to);
        if (!block ? free < booking.quantity : free < 1) throw new EngineError(409, free ? `Only ${free} available on those dates.` : "That's already booked for some of those dates.");
      }
    }
    tx.set(ref, { ownerUid: uid, resourceId: r.id, from: booking.from, to: booking.to, status: booking.status, month: today.slice(0, 7), counts: !block, booking });
  });
  if (r.listingId) await reconcileListing(uid, r).catch(err => console.warn("[engine-market]", err?.message || err));
  return booking;
}

export async function setStatus(uid: string, id: string, status: string): Promise<EngineBooking> {
  if (!["confirmed", "cancelled", "completed"].includes(status)) throw new EngineError(400, "Choose confirmed, cancelled or completed.");
  const db = getAdminDb();
  const ref = db.collection(BOOKINGS).doc(`${uid}_${text(id, 60)}`);
  const done = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data()!.ownerUid !== uid) throw new EngineError(404, "Booking not found.");
    const b = snap.data()!.booking as EngineBooking;
    if (status === "confirmed" && b.status === "pending") {
      const rs = await tx.get(db.collection(RESOURCES).doc(`${uid}_${b.resourceId}`));
      const r = rs.data()?.resource as Resource | undefined;
      if (!r) throw new EngineError(404, "That item is no longer set up for booking.");
      const held = await tx.get(db.collection(BOOKINGS).where("ownerUid", "==", uid).where("resourceId", "==", r.id).limit(2000));
      const others = held.docs.map(d => d.data().booking as EngineBooking).filter(x => x.id !== b.id && x.to >= b.from && x.from <= b.to);
      const ok = r.mode === "slot" ? (slotsOn(r, b.from, others).find(s => s.start === b.startTime)?.free || 0) >= b.quantity : unitsFree(r, others, b.from, b.to) >= b.quantity;
      if (!ok) throw new EngineError(409, "Those dates are no longer free, so this can't be confirmed.");
    }
    const next = { ...b, status: status as EngineBooking["status"] };
    tx.update(ref, { status, booking: next });
    return next;
  });
  await reconcileAll(uid);
  return done;
}

export function createEngineRouter() {
  const router = express.Router();
  router.use(requireUser, actAsOwner, rateLimit({ name: "engine", max: 240, windowMs: 60_000 }));
  // The module is off until an admin switches it on.
  router.use((req, res, next) => { moduleSettings().then(m => m.bookingEngine.enabled ? next() : res.status(503).json({ error: "Bookings are not switched on yet.", moduleOff: "bookingEngine" })).catch(next); });

  router.get("/state", wrap(async (req, res) => {
    const uid = req.user!.uid;
    const from = isDate(req.query.from) ? String(req.query.from) : addDays(fijiDay(), -7);
    const to = isDate(req.query.to) ? String(req.query.to) : addDays(fijiDay(), 60);
    const [profileSnap, resources, bookings, allow, used] = await Promise.all([
      getAdminDb().collection(PROFILES).doc(uid).get(), loadResources(uid), loadBookings(uid, from, to), allowance(uid), bookingsThisMonth(uid)
    ]);
    const ws = await readWorkspaceLists(uid, ["businesses"]);
    const biz = ws?.data.businesses.find(b => b.id === ws.data.activeBusinessId) || ws?.data.businesses[0];
    res.json({
      currency: biz?.currency || ws?.data.userProfile?.defaultCurrency || PACK_CURRENCY,
      profile: profileSnap.exists ? profileSnap.data() : null, resources, bookings, from, to, today: fijiDay(),
      plan: allow.plan, features: allow.features, limits: allow.limits, used: { resources: resources.length, bookingsThisMonth: used }
    });
  }));

  // The first-time setup: what they will book, where and when, and the first resources.
  router.post("/setup", wrap(async (req, res) => {
    const uid = req.user!.uid;
    const b = req.body || {};
    const kinds = (Array.isArray(b.kinds) ? b.kinds : []).filter((k: unknown) => KIND_IDS.includes(k as any)).slice(0, 7);
    const places = (Array.isArray(b.places) ? b.places : []).slice(0, 10).map((p: any, i: number) => ({ id: text(p?.id, 40).replace(/[^A-Za-z0-9_-]/g, "") || `p${i + 1}`, name: text(p?.name, 80), address: text(p?.address, 200) })).filter((p: any) => p.name);
    const week = Array.isArray(b.week) && b.week.length === 7 ? b.week : weekOf("08:00", "17:00", [0]);
    const profile: Profile = { setupDone: true, kinds, instant: b.instant === true, address: text(b.address, 200), places, week, completedAt: new Date().toISOString() };
    const existing = await loadResources(uid);
    const made: Resource[] = [];
    for (const raw of (Array.isArray(b.resources) ? b.resources : []).slice(0, 12)) {
      const info = kindInfo(raw?.kind);
      const rental = { ...(raw?.rental || {}), places: info.places ? raw?.rental?.places ?? places : [], quantity: raw?.rental?.quantity ?? info.defaults.quantity };
      try {
        const r = await checkedResource(uid, { ...raw, week: raw?.week || week, instant: raw?.instant ?? profile.instant, rental });
        // Keep the plan's count honest while several are made in one go.
        const { limits } = await allowance(uid);
        if (limits.resources >= 0 && existing.length + made.length >= limits.resources) break;
        made.push(r); existing.push(r);
        await saveResource(uid, r);
      } catch (e) {
        if (e instanceof EngineError && e.status === 402) break; // the rest need an upgrade; the first ones are kept
        throw e;
      }
    }
    await getAdminDb().collection(PROFILES).doc(uid).set(profile, { merge: true });
    res.json({ ok: true, created: made.length });
  }));

  router.put("/profile", wrap(async (req, res) => {
    const uid = req.user!.uid;
    const b = req.body || {};
    const places = (Array.isArray(b.places) ? b.places : []).slice(0, 10).map((p: any, i: number) => ({ id: text(p?.id, 40).replace(/[^A-Za-z0-9_-]/g, "") || `p${i + 1}`, name: text(p?.name, 80), address: text(p?.address, 200) })).filter((p: any) => p.name);
    await getAdminDb().collection(PROFILES).doc(uid).set({ address: text(b.address, 200), places, ...(Array.isArray(b.week) && b.week.length === 7 ? { week: b.week } : {}) }, { merge: true });
    res.json({ ok: true });
  }));

  router.post("/resources", wrap(async (req, res) => {
    const uid = req.user!.uid;
    const r = await checkedResource(uid, req.body);
    await saveResource(uid, r);
    res.json({ resource: r });
  }));
  router.put("/resources/:id", wrap(async (req, res) => {
    const uid = req.user!.uid;
    const snap = await getAdminDb().collection(RESOURCES).doc(`${uid}_${text(req.params.id, 60)}`).get();
    if (!snap.exists) throw new EngineError(404, "Not found.");
    const r = await checkedResource(uid, req.body, snap.data()!.resource as Resource);
    await saveResource(uid, r);
    res.json({ resource: r });
  }));
  router.delete("/resources/:id", wrap(async (req, res) => {
    const uid = req.user!.uid;
    const id = text(req.params.id, 60);
    const db = getAdminDb();
    const snap = await db.collection(RESOURCES).doc(`${uid}_${id}`).get();
    if (!snap.exists) return res.json({ ok: true });
    const all = await db.collection(BOOKINGS).where("ownerUid", "==", uid).where("resourceId", "==", id).limit(500).get();
    if (all.docs.some(d => d.data().to >= fijiDay() && ["pending", "confirmed"].includes(d.data().status) && !d.data().booking?.block)) throw new EngineError(409, "This has upcoming bookings. Cancel them first, or switch it off instead.");
    const gone = snap.data()!.resource as Resource;
    if (gone.listingId) await clearLink(uid, gone, gone.listingId);
    // Past bookings and blocks go with it.
    const batch = db.batch(); all.docs.forEach(d => batch.delete(d.ref)); batch.delete(snap.ref); await batch.commit();
    res.json({ ok: true });
  }));

  router.post("/bookings", wrap(async (req, res) => {
    res.json({ booking: await createBooking(req.user!.uid, req.body || {}, "owner") });
  }));
  router.post("/blocks", wrap(async (req, res) => {
    res.json({ booking: await createBooking(req.user!.uid, { ...(req.body || {}), block: true }, "owner") });
  }));
  router.patch("/bookings/:id", wrap(async (req, res) => {
    res.json({ booking: await setStatus(req.user!.uid, req.params.id, String(req.body?.status || "")) });
  }));
  router.delete("/bookings/:id", wrap(async (req, res) => {
    const uid = req.user!.uid;
    const ref = getAdminDb().collection(BOOKINGS).doc(`${uid}_${text(req.params.id, 60)}`);
    const snap = await ref.get();
    // Only blocks are deleted; a customer's booking is cancelled, so there is a record.
    if (snap.exists && snap.data()!.booking?.block) { await ref.delete(); await reconcileAll(uid); }
    else if (snap.exists) throw new EngineError(400, "Cancel a booking instead of deleting it.");
    res.json({ ok: true });
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    console.error("[engine] Request failed:", err?.message || err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  });
  return router;
}

import express, { type NextFunction, type Response } from "express";
import crypto from "crypto";
import { actAsOwner } from "./bookingEngineTeam";
import { getAdminDb, requireUser, rateLimit, isEmail, type AuthedRequest } from "./security";
import { moduleSettings } from "./platformConfig";
import { readWorkspace, readWorkspaceLists } from "./workspace";
import { businessEmailBrand, notifyConsultant, notifyEmail, later } from "./notify";
import { formToken, checkFormToken, verifyTurnstile, slugProblem, PageError } from "./bookingPage";
import { createBooking, setStatus, EngineError, text, loadResources, loadBookings, allowance, PROFILES, RESOURCES, BOOKINGS } from "./bookingEngine";
import { reconcileAll } from "./bookingEngineMarket";
import { addWaiting } from "./bookingEngineWaitlist";
import { createDraftDocument, createClient, ApiError } from "./apiService";
import { dayCells, slotsOn, unitsFree, quoteBooking, kindInfo, type EngineBooking, type Resource } from "../src/lib/bookingEngine";
import { addDays, isDate } from "../src/lib/marketplaceRental";
import { fijiDay } from "../src/lib/marketingSchedule";
import { formatMoney } from "../src/lib/payNow";
import { PACK_CURRENCY } from "../src/lib/countryPack";

// The public booking page for the Bookings module (/reserve/<slug>) and the owner's settings for it.
// Public routes show free/busy only (never other customers), keep the same spam guards as the service booking
// page (IP limits, honeypot, signed form token with a minimum fill time, daily cap, Turnstile), and work out
// every price on the server. The only email to a customer goes to the address that just submitted the form.

export const SLUGS = "be_slugs";
const SERVICE_SLUGS = "booking_slugs";
const DAILY_CAP = () => Number(process.env.BOOKING_PAGE_DAILY_CAP ?? 50);

export interface PageSettings { enabled: boolean; slug: string; name: string; intro: string; ackEmail: boolean; businessId?: string }

const dailyCounts = new Map<string, { day: string; n: number }>();
function underDailyCap(key: string, cap: number) {
  const day = new Date().toISOString().slice(0, 10);
  const c = dailyCounts.get(key);
  if (!c || c.day !== day) { dailyCounts.set(key, { day, n: 1 }); return true; }
  if (c.n >= cap) return false;
  c.n++;
  return true;
}

const handler = (h: (req: any, res: Response) => Promise<unknown>) => (req: any, res: Response, next: NextFunction) => h(req, res).catch(err => {
  if (err instanceof PageError) return res.status(err.status).json({ error: err.message });
  if (err instanceof EngineError) return res.status(err.status).json({ error: err.message, ...err.extra });
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
  next(err);
});

/** The owner behind a slug, when their booking page is on (and the module too). */
async function loadPage(slug: string) {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) return null;
  const db = getAdminDb();
  const owner = (await db.collection(SLUGS).doc(slug).get()).data() as { uid: string } | undefined;
  if (!owner) return null;
  const profile = (await db.collection(PROFILES).doc(owner.uid).get()).data() as { page?: PageSettings; places?: any[]; address?: string } | undefined;
  const page = profile?.page;
  if (!page?.enabled || page.slug !== slug) return null;
  if (!(await moduleSettings()).bookingEngine.enabled) return null;
  return { uid: owner.uid, page, profile: profile! };
}

/** The part of a resource a customer may see. */
const publicResource = (r: Resource) => ({
  id: r.id, kind: r.kind, mode: r.mode, name: r.name, description: r.description, rate: r.rate, rental: r.rental, week: r.week,
  leadDays: r.leadDays, maxAdvanceDays: r.maxAdvanceDays, slot: r.slot, instant: r.instant, active: r.active
});

/** Says why a booking can't be made right now (dates or seats taken), or null when it's free. */
async function availabilityProblem(uid: string, r: Resource, req: ReturnType<typeof requestOf>, qty: number, exceptId = ""): Promise<string | null> {
  const held = (await loadBookings(uid, req.from, req.to)).filter(b => b.resourceId === r.id && b.id !== exceptId);
  if (r.mode === "slot") {
    const slot = slotsOn(r, req.from, held).find(s => s.start === req.pickupTime);
    return !slot || slot.free < qty ? "That time has just filled up. Please choose another." : null;
  }
  return unitsFree(r, held, req.from, req.to) < qty ? "Those dates aren't free. Please choose others." : null;
}

/** Booking links: only a hash of the secret is kept. A customer can cancel or ask to change until this many days before the start. */
export const MANAGE_DAYS = 1;
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

const refOf = (id: string) => `BK-${id.replace(/^b_/, "").toUpperCase()}`;

async function businessFor(uid: string, page: PageSettings) {
  const ws = await readWorkspaceLists(uid, ["businesses"]);
  return ws?.data.businesses.find(b => b.id === page.businessId) || ws?.data.businesses.find(b => b.id === ws.data.activeBusinessId) || ws?.data.businesses[0];
}

/** /api/public/reserve: no sign-in. */
export function createPublicReserveRouter() {
  const router = express.Router();
  router.use(rateLimit({ name: "reserve", max: 90, windowMs: 60_000, key: req => req.ip || "anon" }));

  router.get("/:slug", handler(async (req, res) => {
    const found = await loadPage(String(req.params.slug));
    if (!found) return res.status(404).json({ error: "This booking page isn't available. Contact the business directly." });
    const resources = (await loadResources(found.uid)).filter(r => r.active);
    const { features } = await allowance(found.uid);
    const business = await businessFor(found.uid, found.page);
    res.setHeader("Cache-Control", "no-store");
    res.json({
      currency: business?.currency || PACK_CURRENCY, name: found.page.name, intro: found.page.intro, address: found.profile.address || "", places: found.profile.places || [], today: fijiDay(),
      resources: resources.map(r => ({ ...publicResource(r), instant: r.instant && features.instant })),
      formToken: formToken(found.page.slug), turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || null
    });
  }));

  // Free and busy for one thing: day cells for a window, or the start times on one day. Counts only.
  router.get("/:slug/availability", handler(async (req, res) => {
    const found = await loadPage(String(req.params.slug));
    if (!found) return res.status(404).json({ error: "Not available." });
    const r = (await loadResources(found.uid)).find(x => x.id === String(req.query.resourceId || "") && x.active);
    if (!r) return res.status(404).json({ error: "That isn't available to book." });
    const today = fijiDay();
    const from = isDate(req.query.from) ? String(req.query.from) : today;
    const to = isDate(req.query.to) && String(req.query.to) <= addDays(from, 62) ? String(req.query.to) : addDays(from, 41);
    const bookings = await loadBookings(found.uid, from, to);
    if (r.mode === "slot" && isDate(req.query.date)) return res.json({ slots: slotsOn(r, String(req.query.date), bookings.filter(b => b.resourceId === r.id)) });
    res.json({ cells: dayCells(r, bookings.filter(b => b.resourceId === r.id), from, to, today) });
  }));

  router.post("/:slug/quote", handler(async (req, res) => {
    const found = await loadPage(String(req.params.slug));
    if (!found) return res.status(404).json({ error: "Not available." });
    const r = (await loadResources(found.uid)).find(x => x.id === String(req.body?.resourceId || "") && x.active);
    if (!r) return res.status(404).json({ error: "That isn't available to book." });
    const q = quoteBooking(r, requestOf(req.body), fijiDay());
    if (typeof q === "string") return res.status(400).json({ error: q });
    const request = requestOf(req.body);
    res.json({ quote: q, unavailable: await availabilityProblem(found.uid, r, request, q.quantity) });
  }));

  router.post("/:slug/book", rateLimit({ name: "reserve-send", max: Number(process.env.BOOKING_PAGE_IP_LIMIT ?? 5), windowMs: 60 * 60_000, key: req => req.ip || "anon" }), handler(async (req, res) => {
    const slug = String(req.params.slug);
    const found = await loadPage(slug);
    if (!found) return res.status(404).json({ error: "This booking page isn't available." });
    const body = req.body || {};
    if (body.website) return res.json({ ok: true, ref: `BK-${crypto.randomBytes(3).toString("hex").toUpperCase()}`, status: "pending" });
    checkFormToken(slug, body.formToken);
    await verifyTurnstile(body.turnstileToken, req.ip);

    const name = text(body.customer?.name, 80);
    const email = isEmail(body.customer?.email) ? String(body.customer.email).trim().toLowerCase() : "";
    if (!name || !email) throw new PageError(400, "Please add your name and email.");
    const { uid, page } = found;
    const cap = Math.min(DAILY_CAP(), (await moduleSettings()).bookingPage.dailyCapPerBusiness);
    if (!underDailyCap(`reserve:${uid}`, cap)) throw new PageError(429, "This business has had a lot of bookings today. Please contact them directly.");

    const resources = await loadResources(uid);
    const r = resources.find(x => x.id === String(body.resourceId || "") && x.active);
    if (!r) throw new PageError(404, "That isn't available to book.");
    const req2 = requestOf(body);
    const quote = quoteBooking(r, req2, fijiDay());
    if (typeof quote === "string") throw new PageError(400, quote);

    const taken = await availabilityProblem(uid, r, req2, quote.quantity);
    if (taken) throw new PageError(409, taken);
    const qty = quote.quantity;
    const { features } = await allowance(uid);
    const instant = r.instant && features.instant;
    let booking: EngineBooking;
    try {
      booking = await createBooking(uid, {
        resourceId: r.id, from: req2.from, to: req2.to, startTime: req2.pickupTime, endTime: req2.returnTime, quantity: qty,
        hire: req2.hire, addOns: req2.addOns, pickup: req2.pickup, returnTo: req2.returnTo, deliveryAddress: req2.deliveryAddress,
        customer: { name, email, phone: text(body.customer?.phone, 30) }, note: text(body.note, 500), status: instant ? "confirmed" : "pending"
      }, "page");
    } catch (e) {
      if (e instanceof EngineError && e.status === 402) throw new PageError(429, "This business isn't taking more online bookings right now. Please contact them directly.");
      throw e;
    }

    const manage = crypto.randomBytes(24).toString("base64url");
    await getAdminDb().collection(BOOKINGS).doc(`${uid}_${booking.id}`).update({ manageHash: sha(manage), manageReq: req2 });
    const business = await businessFor(uid, page);
    const ref = refOf(booking.id);
    const money = (n: number) => formatMoney(business?.currency || PACK_CURRENCY, n);
    const when = booking.from === booking.to ? booking.from : `${booking.from} to ${booking.to}`;
    if (page.ackEmail) {
      later(notifyEmail(email, {
        subject: `${booking.status === "confirmed" ? "Booking confirmed" : "We've got your booking request"} ${ref}`,
        heading: booking.status === "confirmed" ? `You're booked, ${name}` : `Thanks, ${name}`,
        lines: [
          booking.status === "confirmed" ? `${page.name} has confirmed your booking (${ref}).` : `${page.name} has your booking request (${ref}). They'll confirm it soon.`,
          `${r.name}: ${when}${booking.startTime ? ` at ${booking.startTime}` : ""}${qty > 1 ? ` (${qty})` : ""}`,
          quote.pickup.name ? `${kindInfo(r.kind).start}: ${quote.pickup.name}${quote.pickup.address ? `, ${quote.pickup.address}` : ""}` : "",
          quote.returnTo?.name ? `${kindInfo(r.kind).end}: ${quote.returnTo.name}${quote.returnTo.address ? `, ${quote.returnTo.address}` : ""}` : "",
          `Price: ${money(quote.total)}.${quote.deposit.amount > 0 ? ` ${quote.deposit.label}: ${money(quote.deposit.amount)}.` : ""}`
        ].filter(Boolean),
        actionLabel: "Change or cancel your booking", actionPath: `/reserve/${slug}?manage=${manage}`, fromName: page.name, replyTo: business?.email,
        footer: `Reply to this email to contact ${page.name}. Keep this email: the link above is private to your booking.`, poweredBy: "Sent with Frilensa", brand: businessEmailBrand(business)
      }));
    }
    later(notifyConsultant(uid, {
      subject: `${booking.status === "confirmed" ? "New booking" : "New booking request"}: ${r.name}`,
      heading: booking.status === "confirmed" ? "New booking" : "New booking request",
      lines: [`${name} (${email}) booked ${r.name} for ${when}${booking.startTime ? ` at ${booking.startTime}` : ""}.`, `Total ${money(quote.total)}.`, booking.status === "pending" ? "Open Bookings to confirm or decline it." : ""].filter(Boolean),
      actionLabel: "Open Bookings", actionPath: "/?tab=bookings"
    }));
    res.json({ ok: true, ref, status: booking.status });
  }));

  // ---- A customer's own booking link (from the confirmation email): see it, cancel it, or ask for new dates.
  async function managed(slug: string, token: string) {
    const found = await loadPage(slug);
    if (!found || !/^[A-Za-z0-9_-]{20,60}$/.test(token)) throw new PageError(404, "This link isn't valid any more.");
    const snap = await getAdminDb().collection(BOOKINGS).where("manageHash", "==", sha(token)).limit(1).get();
    const doc = snap.docs[0];
    if (!doc || doc.data().ownerUid !== found.uid) throw new PageError(404, "This link isn't valid any more.");
    const b = doc.data().booking as EngineBooking;
    const r = (await loadResources(found.uid)).find(x => x.id === b.resourceId);
    if (!r) throw new PageError(404, "This link isn't valid any more.");
    return { ...found, ref: doc.ref, doc: doc.data(), b, r };
  }
  const manageView = (b: EngineBooking, r: Resource, currency: string, today: string) => {
    const open = ["pending", "confirmed"].includes(b.status) && b.from >= addDays(today, MANAGE_DAYS);
    return { ref: refOf(b.id), resource: publicResource(r), status: b.status, from: b.from, to: b.to, startTime: b.startTime || "", quantity: b.quantity, total: b.total ?? 0, currency, canChange: open, changeRequest: b.changeRequest || null, customerName: b.customer?.name || "", manageDays: MANAGE_DAYS };
  };
  const manageLimit = rateLimit({ name: "reserve-manage", max: 30, windowMs: 60 * 60_000, key: req => req.ip || "anon" });

  router.get("/:slug/manage/:token", manageLimit, handler(async (req, res) => {
    const m = await managed(String(req.params.slug), String(req.params.token));
    res.setHeader("Cache-Control", "no-store");
    res.json({ booking: manageView(m.b, m.r, (await businessFor(m.uid, m.page))?.currency || PACK_CURRENCY, fijiDay()), name: m.page.name });
  }));

  router.post("/:slug/manage/:token/cancel", manageLimit, handler(async (req, res) => {
    const m = await managed(String(req.params.slug), String(req.params.token));
    if (!["pending", "confirmed"].includes(m.b.status)) throw new PageError(409, "This booking can't be cancelled.");
    if (m.b.from < addDays(fijiDay(), MANAGE_DAYS)) throw new PageError(409, `It's too close to the start to cancel online. Please contact ${m.page.name}.`);
    await setStatus(m.uid, m.b.id, "cancelled");
    const when = m.b.from === m.b.to ? m.b.from : `${m.b.from} to ${m.b.to}`;
    later(notifyConsultant(m.uid, { subject: `Booking cancelled: ${m.r.name}`, heading: "A customer cancelled", lines: [`${m.b.customer?.name || "A customer"} cancelled ${m.r.name} for ${when}. The dates are free again.`], actionLabel: "Open Bookings", actionPath: "/?tab=bookings" }));
    res.json({ ok: true });
  }));

  // New dates are only a request: the owner approves or declines it. Nothing changes until they do.
  router.post("/:slug/manage/:token/change", manageLimit, handler(async (req, res) => {
    const m = await managed(String(req.params.slug), String(req.params.token));
    const today = fijiDay();
    if (!["pending", "confirmed"].includes(m.b.status) || m.b.from < addDays(today, MANAGE_DAYS)) throw new PageError(409, `It's too late to change this online. Please contact ${m.page.name}.`);
    const base = (m.doc.manageReq || {}) as ReturnType<typeof requestOf>;
    const next = requestOf({ ...base, from: req.body?.from, to: m.r.mode === "slot" ? req.body?.from : req.body?.to || req.body?.from, startTime: m.r.mode === "slot" ? req.body?.startTime : base.pickupTime, endTime: base.returnTime, quantity: m.b.quantity });
    if (m.r.mode === "slot" && !next.pickupTime) throw new PageError(400, "Choose a start time.");
    const quote = quoteBooking(m.r, next, today);
    if (typeof quote === "string") throw new PageError(400, quote);
    const taken = await availabilityProblem(m.uid, m.r, next, quote.quantity, m.b.id);
    if (taken) throw new PageError(409, taken);
    const changeRequest = { from: next.from, to: next.to, ...(m.r.mode === "slot" ? { startTime: next.pickupTime, endTime: quote.returnTime } : {}), quantity: quote.quantity, total: quote.total, createdAt: new Date().toISOString() };
    await m.ref.update({ booking: { ...m.b, changeRequest }, changeReq: next });
    const cur = (await businessFor(m.uid, m.page))?.currency || PACK_CURRENCY;
    const money = (n: number) => formatMoney(cur, n);
    later(notifyConsultant(m.uid, { subject: `Change requested: ${m.r.name}`, heading: "A customer asked to change their booking", lines: [`${m.b.customer?.name || "A customer"} would like ${m.r.name} on ${next.from === next.to ? next.from : `${next.from} to ${next.to}`} instead of ${m.b.from === m.b.to ? m.b.from : `${m.b.from} to ${m.b.to}`}.`, `New price ${money(quote.total)} (was ${money(m.b.total ?? 0)}).`, "Open Bookings to approve or decline."], actionLabel: "Open Bookings", actionPath: "/?tab=bookings" }));
    res.json({ ok: true });
  }));

  // Someone who wants dates or a time that are taken can ask to be told. Only while it really is taken, and nothing is
  // emailed now: the owner decides when to tell them (docs/BOOKING_MODULE.md).
  router.post("/:slug/waitlist", rateLimit({ name: "reserve-wait", max: Number(process.env.BOOKING_PAGE_IP_LIMIT ?? 5), windowMs: 60 * 60_000, key: req => req.ip || "anon" }), handler(async (req, res) => {
    const slug = String(req.params.slug);
    const found = await loadPage(slug);
    if (!found) return res.status(404).json({ error: "This booking page isn't available." });
    const body = req.body || {};
    if (body.website) return res.json({ ok: true });
    checkFormToken(slug, body.formToken);
    await verifyTurnstile(body.turnstileToken, req.ip);
    const name = text(body.customer?.name, 80);
    const email = isEmail(body.customer?.email) ? String(body.customer.email).trim().toLowerCase() : "";
    if (!name || !email) throw new PageError(400, "Please add your name and email.");
    const { uid } = found;
    const cap = Math.min(DAILY_CAP(), (await moduleSettings()).bookingPage.dailyCapPerBusiness);
    if (!underDailyCap(`reserve-wait:${uid}`, cap)) throw new PageError(429, "Please contact this business directly.");
    const r = (await loadResources(uid)).find(x => x.id === String(body.resourceId || "") && x.active);
    if (!r) throw new PageError(404, "That isn't available to book.");
    const request = requestOf(body);
    const quote = quoteBooking(r, request, fijiDay());
    if (typeof quote === "string") throw new PageError(400, quote);
    if (!(await availabilityProblem(uid, r, request, quote.quantity))) throw new PageError(409, "That's free right now. You can book it.");
    await addWaiting(uid, { resourceId: r.id, from: request.from, to: request.to, ...(r.mode === "slot" ? { startTime: request.pickupTime } : {}), quantity: quote.quantity, name, email, phone: text(body.customer?.phone, 30) });
    res.json({ ok: true });
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    console.error("[reserve] Request failed:", err?.message || err);
    res.status(500).json({ error: "Booking is temporarily unavailable. Please try again shortly." });
  });
  return router;
}

function requestOf(b: any) {
  return {
    from: String(b?.from || ""), to: String(b?.to || b?.from || ""), pickupTime: text(b?.startTime, 5), returnTime: text(b?.endTime, 5),
    quantity: Math.max(1, Math.round(Number(b?.quantity)) || 1), hire: b?.hire === "wet" ? "wet" as const : "dry" as const,
    addOns: b?.addOns && typeof b.addOns === "object" ? b.addOns : {}, pickup: text(b?.pickup, 60), returnTo: text(b?.returnTo, 60), deliveryAddress: text(b?.deliveryAddress, 200)
  };
}

/** Owner routes added to /api/engine: the booking page settings and a draft invoice for a booking. */
export function createEnginePageOwnerRouter() {
  const router = express.Router();
  router.use(requireUser, actAsOwner, rateLimit({ name: "engine-page", max: 60, windowMs: 60_000 }));
  router.use((req, res, next) => { moduleSettings().then(m => m.bookingEngine.enabled ? next() : res.status(503).json({ error: "Bookings are not switched on yet.", moduleOff: "bookingEngine" })).catch(next); });

  router.put("/page", handler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const b = req.body || {};
    const slug = text(b.slug, 40).toLowerCase();
    const enabled = b.enabled === true;
    const name = text(b.name, 80);
    if (enabled && !name) throw new PageError(400, "Add the name customers will see.");
    if (slug || enabled) { const problem = slugProblem(slug); if (problem) throw new PageError(400, problem); }
    const ws = await readWorkspaceLists(uid, ["businesses"]);
    const page: PageSettings = { enabled, slug, name, intro: text(b.intro, 600), ackEmail: b.ackEmail !== false, ...(ws?.data.activeBusinessId ? { businessId: ws.data.activeBusinessId } : {}) };
    const db = getAdminDb();
    if (slug) {
      const ref = db.collection(SLUGS).doc(slug);
      const old = await db.collection(SLUGS).where("uid", "==", uid).limit(10).get();
      const serviceTaken = (await db.collection(SERVICE_SLUGS).doc(slug).get()).data();
      await db.runTransaction(async tx => {
        const owner = (await tx.get(ref)).data();
        if ((owner && owner.uid !== uid) || (serviceTaken && serviceTaken.uid !== uid)) throw new PageError(409, "That address is taken. Try another.");
        old.docs.filter(d => d.id !== slug).forEach(d => tx.delete(d.ref));
        tx.set(ref, { uid, createdAt: owner?.createdAt || new Date().toISOString() });
      });
    }
    await db.collection(PROFILES).doc(uid).set({ page }, { merge: true });
    res.json({ page });
  }));

  // The owner answers a customer's request for new dates. Approving re-checks that they are still free.
  router.patch("/bookings/:id/change", handler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const db = getAdminDb();
    const ref = db.collection(BOOKINGS).doc(`${uid}_${text(req.params.id, 60)}`);
    const snap = await ref.get();
    const b = snap.data()?.booking as EngineBooking | undefined;
    if (!snap.exists || !b || !b.changeRequest) throw new EngineError(404, "There's no change waiting.");
    const approve = req.body?.action === "approve";
    const cr = b.changeRequest;
    const resource = (await loadResources(uid)).find(x => x.id === b.resourceId);
    const { changeRequest: _c, ...rest } = b;
    let next: EngineBooking = rest;
    if (approve) {
      if (!resource) throw new EngineError(404, "That item isn't set up for booking.");
      const asked = snap.data()!.changeReq as ReturnType<typeof requestOf> | undefined;
      if (!asked) throw new EngineError(409, "This request is out of date. Ask the customer to send it again.");
      const quote = quoteBooking(resource, asked, "");
      if (typeof quote === "string") throw new EngineError(409, quote);
      const clash = await availabilityProblem(uid, resource, asked, quote.quantity, b.id);
      if (clash) throw new EngineError(409, "Those dates are no longer free.");
      next = { ...rest, from: cr.from, to: cr.to, ...(cr.startTime ? { startTime: cr.startTime, endTime: cr.endTime } : {}), quantity: cr.quantity, quote, total: quote.total };
    }
    await ref.update({ booking: next, from: next.from, to: next.to, changeReq: null, ...(approve ? { manageReq: snap.data()!.changeReq } : {}) });
    if (approve) await reconcileAll(uid);
    // The customer asked for this, so they hear back at the address on their booking.
    if (b.customer?.email) {
      const ws = await readWorkspaceLists(uid, ["businesses"]);
      const profile = (await db.collection(PROFILES).doc(uid).get()).data()?.page as PageSettings | undefined;
      const business = ws?.data.businesses.find(x => x.id === profile?.businessId) || ws?.data.businesses[0];
      const when = (f: string, t: string) => f === t ? f : `${f} to ${t}`;
      later(notifyEmail(b.customer.email, {
        subject: approve ? `Your booking was changed ${refOf(b.id)}` : `About your change request ${refOf(b.id)}`, heading: approve ? "Your new dates are confirmed" : "We couldn't change your booking",
        lines: approve ? [`${resource?.name || "Your booking"} is now ${when(cr.from, cr.to)}.`] : [`${profile?.name || "The business"} couldn't make that change, so your booking stays ${when(b.from, b.to)}. Reply to this email if you'd like to talk about it.`],
        actionLabel: "", actionPath: "", fromName: profile?.name || business?.name || "", replyTo: business?.email, footer: "Reply to this email to contact the business.", poweredBy: "Sent with Frilensa", brand: businessEmailBrand(business)
      }));
    }
    res.json({ booking: next });
  }));

  // A draft invoice for a booking: the whole price, or just the deposit when one is due up front.
  router.post("/bookings/:id/invoice", handler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const db = getAdminDb();
    const ref = db.collection(BOOKINGS).doc(`${uid}_${text(req.params.id, 60)}`);
    const snap = await ref.get();
    const b = snap.data()?.booking as EngineBooking | undefined;
    if (!snap.exists || !b || b.block) throw new EngineError(404, "Booking not found.");
    if (!["confirmed", "completed"].includes(b.status)) throw new EngineError(409, "Confirm the booking first.");
    if (!b.quote || !b.customer) throw new EngineError(400, "This booking has no price to invoice.");
    const kind = req.body?.kind === "deposit" ? "deposit" : "full";
    if (kind === "deposit" && !(b.quote.deposit.kind === "upfront" && b.quote.deposit.amount > 0)) throw new EngineError(400, "This booking has no deposit to invoice.");
    const resource = (await db.collection(RESOURCES).doc(`${uid}_${b.resourceId}`).get()).data()?.resource as Resource | undefined;
    const label = `${resource?.name || "Booking"}, ${b.from === b.to ? b.from : `${b.from} to ${b.to}`}`;

    // The customer becomes a client (matched by email).
    const ws = await readWorkspace(uid);
    let client = ws?.data.clients.find(c => b.customer!.email && (c.email || "").trim().toLowerCase() === b.customer!.email.toLowerCase());
    if (!client) {
      const made: any = await createClient(uid, "Bookings", { name: b.customer.name, ...(b.customer.email ? { email: b.customer.email } : {}), ...(b.customer.phone ? { phone: b.customer.phone } : {}) });
      client = { id: made.client.id } as any;
    }
    const items = kind === "deposit"
      ? [{ name: `Deposit to hold: ${label}`, quantity: 1, rate: b.quote.deposit.amount }]
      : b.quote.lines.map(l => ({ name: l.label, quantity: 1, rate: l.amount }));
    const out = await createDraftDocument(uid, "Bookings", {
      type: "invoice", clientId: client!.id, items, notes: undefined,
      source: { app: "Frilensa Bookings", reference: `${b.id}:${kind}` }
    });
    if (kind === "full" || !b.invoiceId) await ref.update({ "booking.invoiceId": out.document.id });
    res.json({ document: out.document, created: out.created });
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    console.error("[engine-page] Request failed:", err?.message || err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  });
  return router;
}

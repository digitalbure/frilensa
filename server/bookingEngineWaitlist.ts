import express, { type NextFunction, type Response } from "express";
import crypto from "crypto";
import { actAsOwner } from "./bookingEngineTeam";
import { getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { moduleSettings } from "./platformConfig";
import { readWorkspace } from "./workspace";
import { businessEmailBrand, emailNotice } from "./notify";
import { EngineError, text, loadResources, loadBookings, PROFILES } from "./bookingEngine";
import { slotsOn, unitsFree, type Resource } from "../src/lib/bookingEngine";
import { fijiDay } from "../src/lib/marketingSchedule";

// Waitlist for the public booking page: when the dates or time someone wants are taken they can leave their name and
// email. Nothing is emailed automatically. The owner sees who is waiting, which requests would fit now (after a
// cancellation), and presses "Tell them" to email that one address once, with a link to the booking page.

export const WAITLIST = "be_waitlist";
export const MAX_WAITING = 200;

export interface WaitEntry {
  id: string; resourceId: string; from: string; to: string; startTime?: string; quantity: number;
  name: string; email: string; phone: string; status: "waiting" | "told"; createdAt: string; toldAt?: string;
}

/** Whether what was asked for is free right now. */
export async function fitsNow(uid: string, r: Resource, e: Pick<WaitEntry, "from" | "to" | "startTime" | "quantity">): Promise<boolean> {
  const held = (await loadBookings(uid, e.from, e.to)).filter(b => b.resourceId === r.id);
  if (r.mode === "slot") return (slotsOn(r, e.from, held).find(s => s.start === e.startTime)?.free ?? 0) >= e.quantity;
  return unitsFree(r, held, e.from, e.to) >= e.quantity;
}

/** Adds someone to a business's waitlist (the same person asking again for the same thing is kept once). */
export async function addWaiting(uid: string, e: Omit<WaitEntry, "id" | "status" | "createdAt">) {
  const db = getAdminDb();
  const existing = await db.collection(WAITLIST).where("ownerUid", "==", uid).where("status", "==", "waiting").limit(MAX_WAITING + 1).get();
  const dup = existing.docs.find(d => { const w = d.data().entry as WaitEntry; return w.email === e.email && w.resourceId === e.resourceId && w.from === e.from && w.to === e.to && w.startTime === e.startTime; });
  if (dup) return false;
  if (existing.size >= MAX_WAITING) throw new EngineError(429, "This business's waitlist is full. Please contact them directly.");
  const id = `w_${crypto.randomBytes(5).toString("hex")}`;
  const entry: WaitEntry = { ...e, id, status: "waiting", createdAt: new Date().toISOString() };
  await db.collection(WAITLIST).doc(`${uid}_${id}`).set({ ownerUid: uid, status: "waiting", resourceId: e.resourceId, entry });
  return true;
}

const handler = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) => h(req, res).catch(err => {
  if (err instanceof EngineError) return res.status(err.status).json({ error: err.message, ...err.extra });
  next(err);
});

/** /api/engine/waitlist: the owner's list. */
export function createEngineWaitlistOwnerRouter() {
  const router = express.Router();
  router.use(requireUser, actAsOwner, rateLimit({ name: "engine-waitlist", max: 60, windowMs: 60_000 }));
  router.use((req, res, next) => { moduleSettings().then(m => m.bookingEngine.enabled ? next() : res.status(503).json({ error: "Bookings are not switched on yet.", moduleOff: "bookingEngine" })).catch(next); });

  router.get("/waitlist", handler(async (req, res) => {
    const uid = req.user!.uid;
    const [snap, resources] = await Promise.all([getAdminDb().collection(WAITLIST).where("ownerUid", "==", uid).limit(MAX_WAITING + 50).get(), loadResources(uid)]);
    const today = fijiDay();
    const entries = snap.docs.map(d => d.data().entry as WaitEntry).filter(w => w.to >= today).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const out = [];
    for (const w of entries) {
      const r = resources.find(x => x.id === w.resourceId);
      out.push({ ...w, resourceName: r?.name || "Removed item", fits: !!r && r.active && w.status === "waiting" && await fitsNow(uid, r, w) });
    }
    res.json({ waitlist: out });
  }));

  router.delete("/waitlist/:id", handler(async (req, res) => {
    await getAdminDb().collection(WAITLIST).doc(`${req.user!.uid}_${text(req.params.id, 40)}`).delete();
    res.json({ ok: true });
  }));

  // Emails the one address that asked, once, and only when it would fit now.
  router.post("/waitlist/:id/notify", handler(async (req, res) => {
    const uid = req.user!.uid;
    const ref = getAdminDb().collection(WAITLIST).doc(`${uid}_${text(req.params.id, 40)}`);
    const w = (await ref.get()).data()?.entry as WaitEntry | undefined;
    if (!w) throw new EngineError(404, "Not found.");
    if (w.status === "told") throw new EngineError(409, "They've already been told.");
    const r = (await loadResources(uid)).find(x => x.id === w.resourceId && x.active);
    if (!r) throw new EngineError(409, "That item isn't available any more.");
    if (!(await fitsNow(uid, r, w))) throw new EngineError(409, "That isn't free yet.");
    const page = (await getAdminDb().collection(PROFILES).doc(uid).get()).data()?.page as { enabled?: boolean; slug?: string; name?: string; businessId?: string } | undefined;
    if (!page?.enabled || !page.slug) throw new EngineError(409, "Turn on your booking page first, so they have somewhere to book.");
    const ws = await readWorkspace(uid);
    const business = ws?.data.businesses.find(b => b.id === page.businessId) || ws?.data.businesses[0];
    const when = w.from === w.to ? w.from : `${w.from} to ${w.to}`;
    const sent = await emailNotice(w.email, {
      subject: `${r.name} is free for ${when}`, heading: `Good news, ${w.name}`,
      lines: [`${r.name} is free for ${when}${w.startTime ? ` at ${w.startTime}` : ""}, which you asked about.`, "It goes to whoever books first."],
      actionLabel: "Book now", actionPath: `/reserve/${page.slug}`, fromName: page.name || business?.name || "", replyTo: business?.email,
      footer: `Reply to this email to contact ${page.name || "the business"}.`, poweredBy: "Sent with Frilensa", brand: businessEmailBrand(business)
    });
    if (!sent.ok) throw new EngineError(502, sent.error || "The email couldn't be sent. Try again.");
    await ref.update({ status: "told", entry: { ...w, status: "told", toldAt: new Date().toISOString() } });
    res.json({ ok: true });
  }));
  return router;
}

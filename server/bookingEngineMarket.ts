import express, { type NextFunction, type Response } from "express";
import { actAsOwner } from "./bookingEngineTeam";
import { getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { moduleSettings } from "./platformConfig";
import { EngineError, text, loadResources, saveResource, RESOURCES, BOOKINGS } from "./bookingEngine";
import { LISTINGS, HOLDS } from "./marketplace";
import type { EngineBooking, Resource } from "../src/lib/bookingEngine";
import { fijiDay } from "../src/lib/marketingSchedule";

// A bookable thing can share its calendar with one of the owner's marketplace rental listings, so it can't be booked
// twice. It is kept in step both ways, with each copy marked so nothing echoes back:
//   - bookings and blocks made here (not copies from the marketplace) become blocks on the listing (engineBookingId)
//   - confirmed marketplace bookings and blocks (not our copies) become blocks here (importId "mkt:<listingId>")
// Reconciling is idempotent: it is called after anything changes on either side, and is cheap when nothing is linked.

const mirrorId = (uid: string, bookingId: string) => `be_${uid}_${bookingId}`;

export async function reconcileListing(uid: string, r: Resource): Promise<void> {
  if (!r.listingId) return;
  const db = getAdminDb();
  const listing = (await db.collection(LISTINGS).doc(r.listingId).get()).data() as { ownerUid?: string; rental?: unknown } | undefined;
  if (!listing || listing.ownerUid !== uid || !listing.rental) { if (!listing) await clearLink(uid, r, r.listingId); return; }
  const today = fijiDay();
  const importId = `mkt:${r.listingId}`;
  const [ours, holds] = await Promise.all([
    db.collection(BOOKINGS).where("ownerUid", "==", uid).where("resourceId", "==", r.id).limit(3000).get(),
    db.collection(HOLDS).where("listingId", "==", r.listingId).limit(3000).get()
  ]);
  const ops: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];

  // Here → the listing.
  const send = ours.docs.filter(d => d.data().importId !== importId).map(d => d.data().booking as EngineBooking)
    .filter(b => b.to >= today && (b.block || b.status === "confirmed" || b.status === "completed"));
  const want = new Set(send.map(b => mirrorId(uid, b.id)));
  send.forEach(b => ops.push(batch => batch.set(db.collection(HOLDS).doc(mirrorId(uid, b.id)), {
    id: mirrorId(uid, b.id), listingId: r.listingId, ownerUid: uid, kind: "block", from: b.from, to: b.to,
    quantity: Math.max(1, b.quantity || 1), status: "confirmed", note: "From Bookings", engineBookingId: b.id, createdAt: b.createdAt || new Date().toISOString()
  })));
  holds.docs.filter(d => d.data().engineBookingId && !want.has(d.id)).forEach(d => ops.push(batch => batch.delete(d.ref)));

  // The listing → here.
  const incoming = holds.docs.map(d => d.data()).filter(h => !h.engineBookingId && h.status !== "cancelled" && h.to >= today);
  const wantIn = new Set(incoming.map(h => `${uid}_mkt_${h.id}`));
  incoming.forEach(h => {
    const id = `mkt_${h.id}`;
    const booking: EngineBooking = { id, resourceId: r.id, status: "confirmed", block: true, from: h.from, to: h.to, quantity: Math.min(r.rental.quantity, Math.max(1, h.quantity || 1)), note: `Marketplace: ${h.name || h.note || "booked"}`.slice(0, 200), source: "import", createdAt: h.createdAt || new Date().toISOString() };
    ops.push(batch => batch.set(db.collection(BOOKINGS).doc(`${uid}_${id}`), { ownerUid: uid, resourceId: r.id, from: h.from, to: h.to, status: "confirmed", month: today.slice(0, 7), counts: false, importId, booking }));
  });
  ours.docs.filter(d => d.data().importId === importId && !wantIn.has(d.id)).forEach(d => ops.push(batch => batch.delete(d.ref)));

  for (let i = 0; i < ops.length; i += 400) { const batch = db.batch(); ops.slice(i, i + 400).forEach(op => op(batch)); await batch.commit(); }
}

/** Reconciles every linked thing of an owner (after their bookings change). Never throws: the booking already happened. */
export async function reconcileAll(uid: string) {
  try { for (const r of (await loadResources(uid)).filter(x => x.listingId)) await reconcileListing(uid, r); }
  catch (err: any) { console.warn("[engine-market] Could not update the marketplace calendar:", err?.message || err); }
}

/** After the marketplace changes a listing's calendar: updates the thing linked to it, if any. */
export async function reconcileForListing(listingId: string, ownerUid: string | null) {
  if (!ownerUid) return;
  try {
    const snap = await getAdminDb().collection(RESOURCES).where("ownerUid", "==", ownerUid).limit(1000).get();
    const r = snap.docs.map(d => d.data().resource as Resource).find(x => x.listingId === listingId);
    if (r) await reconcileListing(ownerUid, r);
  } catch (err: any) { console.warn("[engine-market] Could not update Bookings from the marketplace:", err?.message || err); }
}

export async function clearLink(uid: string, r: Resource, listingId: string) {
  const db = getAdminDb();
  const [mirrors, blocks] = await Promise.all([
    db.collection(HOLDS).where("listingId", "==", listingId).limit(3000).get(),
    db.collection(BOOKINGS).where("ownerUid", "==", uid).where("importId", "==", `mkt:${listingId}`).limit(3000).get()
  ]);
  const docs = [...mirrors.docs.filter(d => d.data().engineBookingId), ...blocks.docs];
  for (let i = 0; i < docs.length; i += 400) { const batch = db.batch(); docs.slice(i, i + 400).forEach(d => batch.delete(d.ref)); await batch.commit(); }
}

const handler = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) => h(req, res).catch(err => {
  if (err instanceof EngineError) return res.status(err.status).json({ error: err.message, ...err.extra });
  next(err);
});

export function createEngineMarketOwnerRouter() {
  const router = express.Router();
  router.use(requireUser, actAsOwner, rateLimit({ name: "engine-market", max: 60, windowMs: 60_000 }));
  router.use((req, res, next) => { moduleSettings().then(m => m.bookingEngine.enabled ? next() : res.status(503).json({ error: "Bookings are not switched on yet.", moduleOff: "bookingEngine" })).catch(next); });

  // The owner's own rental listings that could share a calendar.
  router.get("/listings", handler(async (req, res) => {
    const uid = req.user!.uid;
    const [snap, resources] = await Promise.all([getAdminDb().collection(LISTINGS).where("ownerUid", "==", uid).limit(200).get(), loadResources(uid)]);
    const used = new Map(resources.filter(r => r.listingId).map(r => [r.listingId!, r.id]));
    res.json({ listings: snap.docs.map(d => d.data()).filter(l => l.rental).map(l => ({ id: l.id, title: String(l.title || ""), status: l.status, units: l.rental.quantity || 1, resourceId: used.get(l.id) || "" })) });
  }));

  router.put("/resources/:id/listing", handler(async (req, res) => {
    const uid = req.user!.uid;
    const resources = await loadResources(uid);
    const r = resources.find(x => x.id === text(req.params.id, 60));
    if (!r) throw new EngineError(404, "Not found.");
    const listingId = text(req.body?.listingId, 80);
    if (r.listingId && r.listingId !== listingId) await clearLink(uid, r, r.listingId);
    if (!listingId) {
      const { listingId: _old, ...rest } = r;
      await saveResource(uid, rest as Resource);
      return res.json({ resource: rest });
    }
    const listing = (await getAdminDb().collection(LISTINGS).doc(listingId).get()).data();
    if (!listing || listing.ownerUid !== uid || !listing.rental) throw new EngineError(404, "Choose one of your own rental listings.");
    if (resources.some(x => x.id !== r.id && x.listingId === listingId)) throw new EngineError(409, "That listing already shares a calendar with another thing.");
    const next = { ...r, listingId };
    await saveResource(uid, next);
    await reconcileListing(uid, next);
    res.json({ resource: next });
  }));
  return router;
}

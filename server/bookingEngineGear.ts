import express, { type NextFunction, type Response } from "express";
import crypto from "crypto";
import { actAsOwner } from "./bookingEngineTeam";
import { getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { EngineError, text, checkedResource, saveResource, loadResources, RESOURCES, BOOKINGS } from "./bookingEngine";
import { blocksFromGear, gearBookable, resourceFromGear } from "../src/lib/bookingGear";
import type { EngineBooking, Resource } from "../src/lib/bookingEngine";
import type { SyncedGear } from "../src/lib/gearSync";
import { fijiDay } from "../src/lib/marketingSchedule";

// Packer Tools gear (and other synced gear) as bookable things. The item stays in the other app; a resource here
// follows it: dates the other app says it is away become blocks, and it switches off when the item is retired,
// lost or removed. The user's own edits (name, price, hours) are never overwritten.

const GEAR = "synced_gear";
const gearKey = (g: { source: string; externalId: string }) => `${g.source}:${g.externalId}`;
const hash = (s: string) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 12);

/** Replaces the away-date blocks for one resource from its gear, and switches it off if the item is gone. */
async function followGear(uid: string, r: Resource, g: SyncedGear) {
  const db = getAdminDb();
  const today = fijiDay();
  const importId = `gear:${hash(gearKey(g))}`;
  const blocks = gearBookable(g) ? blocksFromGear(g, r.id, today) : [];
  const old = await db.collection(BOOKINGS).where("ownerUid", "==", uid).where("importId", "==", importId).limit(500).get();
  const keep = new Set(blocks.map(b => `${uid}_${b.id}`));
  const batch = db.batch();
  old.docs.filter(d => !keep.has(d.id)).forEach(d => batch.delete(d.ref));
  blocks.forEach(b => batch.set(db.collection(BOOKINGS).doc(`${uid}_${b.id}`), {
    ownerUid: uid, resourceId: r.id, from: b.from, to: b.to, status: "confirmed", month: today.slice(0, 7), counts: false, importId,
    booking: { ...b, createdAt: new Date().toISOString() } as EngineBooking
  }));
  // Only ever switches a thing off (item gone); it is never switched back on behind the owner's back.
  if (!gearBookable(g) && r.active) batch.update(db.collection(RESOURCES).doc(`${uid}_${r.id}`), { resource: { ...r, active: false }, updatedAt: new Date().toISOString() });
  await batch.commit();
  return blocks.length;
}

/** Called when gear is added or changed through the API: updates the resources that follow those items. */
export async function syncGearResources(uid: string, items: SyncedGear[]) {
  if (!items.length) return;
  const resources = (await loadResources(uid)).filter(r => r.gear);
  if (!resources.length) return;
  const byKey = new Map(items.map(g => [gearKey(g), g]));
  for (const r of resources) {
    const g = byKey.get(gearKey(r.gear!));
    if (g) await followGear(uid, r, g);
  }
}

const handler = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) => h(req, res).catch(err => {
  if (err instanceof EngineError) return res.status(err.status).json({ error: err.message, ...err.extra });
  next(err);
});

/** /api/engine/gear: what could be booked from synced gear, and making a resource from an item. */
export function createEngineGearOwnerRouter() {
  const router = express.Router();
  router.use(requireUser, actAsOwner, rateLimit({ name: "engine-gear", max: 60, windowMs: 60_000 }));

  router.get("/gear", handler(async (req, res) => {
    const uid = req.user!.uid;
    const [snap, resources] = await Promise.all([getAdminDb().collection(GEAR).where("uid", "==", uid).limit(2000).get(), loadResources(uid)]);
    const made = new Map(resources.filter(r => r.gear).map(r => [gearKey(r.gear!), r.id]));
    const gear = snap.docs.map(d => d.data() as SyncedGear).filter(g => !g.removed).sort((a, b) => a.name.localeCompare(b.name)).map(g => ({
      id: g.id, source: g.source, sourceName: g.sourceName, externalId: g.externalId, name: g.name, brand: g.brand, category: g.category,
      quantity: g.quantity, dayRate: g.dayRate, currency: g.currency, status: g.status, resourceId: made.get(gearKey(g)) || ""
    }));
    res.json({ gear });
  }));

  // Makes a bookable thing from a synced item (once per item). Price, quantity and hours can be changed after.
  router.post("/gear/:id/resource", handler(async (req, res) => {
    const uid = req.user!.uid;
    const snap = await getAdminDb().collection(GEAR).doc(text(req.params.id, 200)).get();
    const g = snap.data() as (SyncedGear & { uid: string }) | undefined;
    if (!g || g.uid !== uid || g.removed) throw new EngineError(404, "Item not found.");
    const existing = (await loadResources(uid)).find(r => r.gear && gearKey(r.gear) === gearKey(g));
    if (existing) return res.json({ resource: existing, created: false });
    const r = await checkedResource(uid, resourceFromGear(g));
    await saveResource(uid, r);
    const blocks = await followGear(uid, r, g);
    res.json({ resource: r, created: true, blocks });
  }));
  return router;
}

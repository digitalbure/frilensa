import express, { type NextFunction, type Response } from "express";
import { getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { requireAdmin } from "./admin";
import { cleanRegions, DEFAULT_REGIONS, type RegionSettings } from "../src/lib/regions";

// Where sign-up is open (platform/regions). Fiji only to start; an admin switches other countries on as Frilensa
// rolls out across the Pacific. The country is self-declared, so this routes people (and records where they said
// they are based); it is not a security boundary.

const DOC = { collection: "platform", id: "regions" };
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) => h(req, res).catch(next);

let cache: { at: number; value: RegionSettings } | null = null;

export async function readRegions(): Promise<RegionSettings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const snap = await getAdminDb().collection(DOC.collection).doc(DOC.id).get();
  const value = snap.exists ? cleanRegions(snap.data()) : { ...DEFAULT_REGIONS };
  cache = { at: Date.now(), value };
  return value;
}

/** Public: which countries are open (/api/public/regions), for the sign-up form. */
export function createPublicRegionsRouter() {
  const router = express.Router();
  router.get("/", rateLimit({ name: "public-regions", max: 120, windowMs: 60_000, key: r => r.ip || "anon" }), wrap(async (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=30");
    res.json(await readRegions());
  }));
  return router;
}

/** Admin: /api/admin/regions. */
export function createAdminRegionsRouter() {
  const router = express.Router();
  router.use(requireUser, requireAdmin, rateLimit({ name: "admin-regions", max: 60, windowMs: 60_000 }));
  router.get("/", wrap(async (_req, res) => { cache = null; res.json(await readRegions()); }));
  router.put("/", wrap(async (req, res) => {
    const settings = cleanRegions(req.body);
    await getAdminDb().collection(DOC.collection).doc(DOC.id).set({ ...settings, updatedAt: new Date().toISOString(), updatedBy: req.user?.email || "" });
    cache = null;
    res.json(settings);
  }));
  return router;
}

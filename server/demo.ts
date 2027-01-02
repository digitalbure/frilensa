import express, { type NextFunction, type Response } from "express";
import { getAuth } from "firebase-admin/auth";
import { getAdminApp, getAdminDb, rateLimit, requireUser, type AuthedRequest } from "./security";
import { requireAdmin } from "./admin";
import { loadWorkspace, writeWorkspace } from "./workspace";
import { MEMBERS, memberId } from "./team";
import { buildDemoWorkspace, DEMO_NAME } from "../src/lib/demoWorkspace";

// The demo workspace: a made-up design studio (src/lib/demoWorkspace.ts) that anyone can open, look-only, from the
// sign-in page, for presentations and sandbox testing. Off until an admin switches it on (Admin → Access).
//   platform/demo                        { enabled, rebuiltAt }
//   consultants/demo-owner (+ records)   the made-up workspace, marked `demo: true`
//   workspace_members/demo-owner_demo-viewer   exists only while the demo is on: a viewer, like an accountant
// A visitor signs in as the fixed demo viewer with a custom token carrying `demo: true`. `requireUser` lets that
// token use read routes only (never a write, send, payment or AI call), and firestore.rules give a viewer read-only
// access to the owner's books, so nothing a visitor does can change the demo or reach anyone else's data.

export const DEMO_OWNER = "demo-owner";
export const DEMO_VIEWER = "demo-viewer";
const SETTINGS = { collection: "platform", id: "demo" };

class DemoError extends Error { constructor(public status: number, message: string) { super(message); } }
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) =>
  h(req, res).catch(err => err instanceof DemoError ? res.status(err.status).json({ error: err.message }) : next(err));

const settingsRef = () => getAdminDb().collection(SETTINGS.collection).doc(SETTINGS.id);
export async function readDemo() {
  const d = (await settingsRef().get()).data() || {};
  return { enabled: d.enabled === true, rebuiltAt: typeof d.rebuiltAt === "string" ? d.rebuiltAt : "" };
}

/** Writes (or rewrites) the made-up workspace. Only ever touches the demo owner's own documents. */
export async function seedDemo(today = new Date().toISOString().slice(0, 10)) {
  const db = getAdminDb();
  const ref = db.collection("consultants").doc(DEMO_OWNER);
  await ref.set({ demo: true, consultantEmail: "", updatedAt: new Date().toISOString() }, { merge: true });
  const data = buildDemoWorkspace(today) as Record<string, unknown>;
  await db.runTransaction(async tx => {
    const ws = await loadWorkspace(DEMO_OWNER, tx);
    if (!ws) throw new Error("Demo workspace missing after it was created.");
    writeWorkspace(tx, ws, { ...data, updatedAt: new Date().toISOString() });
  });
  const rebuiltAt = new Date().toISOString();
  await settingsRef().set({ rebuiltAt }, { merge: true });
  return rebuiltAt;
}

/** Opens or closes access: the viewer's membership exists only while the demo is on. */
async function setAccess(enabled: boolean) {
  const ref = getAdminDb().collection(MEMBERS).doc(memberId(DEMO_OWNER, DEMO_VIEWER));
  if (!enabled) { await ref.delete(); return; }
  await ref.set({ ownerUid: DEMO_OWNER, ownerName: DEMO_NAME, ownerEmail: "", memberUid: DEMO_VIEWER, email: "demo-viewer@example.com", name: "Demo visitor", role: "viewer", addedAt: new Date().toISOString(), demo: true });
}

export function createPublicDemoRouter() {
  const router = express.Router();
  router.get("/", rateLimit({ name: "demo-status", max: 120, windowMs: 60_000, key: req => req.ip || "anon" }), wrap(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ enabled: (await readDemo()).enabled });
  }));
  router.post("/session", rateLimit({ name: "demo-session", max: 30, windowMs: 60 * 60_000, key: req => req.ip || "anon" }), wrap(async (_req, res) => {
    if (!(await readDemo()).enabled) throw new DemoError(404, "The demo isn't available right now.");
    if (!(await getAdminDb().collection("consultants").doc(DEMO_OWNER).get()).exists) throw new DemoError(503, "The demo is being set up. Please try again shortly.");
    const token = await getAuth(getAdminApp()).createCustomToken(DEMO_VIEWER, { demo: true });
    res.setHeader("Cache-Control", "no-store");
    res.json({ token, ownerUid: DEMO_OWNER });
  }));
  return router;
}

export function createAdminDemoRouter() {
  const router = express.Router();
  router.use(requireUser, requireAdmin, rateLimit({ name: "admin-demo", max: 30, windowMs: 60_000 }));
  router.get("/", wrap(async (_req, res) => {
    const exists = (await getAdminDb().collection("consultants").doc(DEMO_OWNER).get()).exists;
    res.json({ ...(await readDemo()), seeded: exists });
  }));
  router.put("/", wrap(async (req, res) => {
    const enabled = req.body?.enabled === true;
    if (enabled) {
      const exists = (await getAdminDb().collection("consultants").doc(DEMO_OWNER).get()).exists;
      if (!exists) await seedDemo();
    }
    await settingsRef().set({ enabled }, { merge: true });
    await setAccess(enabled);
    res.json({ ...(await readDemo()), seeded: true });
  }));
  // Puts the demo back as it was made: dates move to today and any drift is gone.
  router.post("/rebuild", wrap(async (_req, res) => {
    const rebuiltAt = await seedDemo();
    const { enabled } = await readDemo();
    if (enabled) await setAccess(true);
    res.json({ enabled, rebuiltAt, seeded: true });
  }));
  return router;
}

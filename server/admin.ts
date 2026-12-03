import express, { type NextFunction, type Response } from "express";
import { readWorkspace } from "./workspace";
import { getAdminDb, requireUser, rateLimit, isEmail, type AuthedRequest } from "./security";
import { CLIENT_ERRORS } from "./clientErrors";
import { getAuth } from "firebase-admin/auth";
import { listWorkspacePage, updateWorkspace, workspaceStats, WorkspaceMissing } from "./workspace";
import { businessEmailBrand, notifyEmail, platformEmailBrand, render } from "./notify";

// Platform admin tools for the shared directory: every listing and every directory booking, with
// edit and delete. Admins are the verified accounts in ADMIN_EMAILS (comma-separated), the same
// list the app is built with (VITE_ADMIN_EMAILS).

const LISTINGS = "directory_listings";
const BOOKINGS = "directory_bookings";
const REQUESTS = "quote_requests";

const adminEmails = () => String(process.env.ADMIN_EMAILS || "").split(",").map(e => e.trim().toLowerCase()).filter(Boolean);

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const email = String(req.user?.email || "").toLowerCase();
  if (!email || !adminEmails().includes(email)) return res.status(403).json({ error: "Only platform admins can do this." });
  next();
}

const str = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : undefined;
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) => h(req, res).catch(next);

export function createAdminRouter() {
  const router = express.Router();
  router.use(requireUser, requireAdmin, rateLimit({ name: "admin", max: 120, windowMs: 60_000 }));

  // Every workspace with its owner's sign-in details, newest activity first.
  // One page of workspaces (newest activity first, or by id), optionally by email prefix. Works the same with
  // ten accounts or millions: only the page is read. ?limit=1-100 (50), ?cursor=<next>, ?sort=recent|id, ?q=
  router.get("/workspaces", wrap(async (req, res) => {
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
    const page = await listWorkspacePage({
      limit,
      cursor: typeof req.query.cursor === "string" ? req.query.cursor : undefined,
      sort: req.query.sort === "id" ? "id" : "recent",
      q: typeof req.query.q === "string" ? req.query.q.slice(0, 120) : undefined
    });
    const summaries = page.workspaces;
    // Plans as they apply today (paid, early access or lapsed), not the copy kept in each workspace.
    const effective = await (await import("./billing")).plansFor(summaries.map(s => s.uid));
    summaries.forEach(s => { s.plan = effective.get(s.uid) || s.plan; });
    const users = new Map<string, any>();
    for (let i = 0; i < summaries.length; i += 100) {
      const r = await getAuth().getUsers(summaries.slice(i, i + 100).map(s => ({ uid: s.uid }))).catch(() => ({ users: [] as any[] }));
      r.users.forEach((u: any) => users.set(u.uid, u));
    }
    const workspaces = summaries.map(s => {
      const u = users.get(s.uid);
      return {
        ...s,
        email: s.email || u?.email || "",
        name: s.name || u?.displayName || "",
        signedUpAt: u?.metadata?.creationTime ? new Date(u.metadata.creationTime).toISOString() : "",
        lastSignInAt: u?.metadata?.lastSignInTime ? new Date(u.metadata.lastSignInTime).toISOString() : "",
        disabled: !!u?.disabled
      };
    });
    res.json({ workspaces, next: page.next });
  }));

  // Platform totals for the Overview, counted by the database rather than by reading every account.
  router.get("/stats", wrap(async (_req, res) => {
    const day = 86_400_000, now = Date.now();
    res.json({ stats: await workspaceStats({ monthAgo: new Date(now - 30 * day).toISOString(), weekAgo: new Date(now - 7 * day).toISOString() }) });
  }));

  // Change a workspace's plan (Free, Pro or Premium).
  router.patch("/workspaces/:uid", wrap(async (req, res) => {
    const plan = String(req.body?.plan || "");
    if (!["free", "pro", "premium"].includes(plan)) return res.status(400).json({ error: "Choose Free, Pro or Premium." });
    const uid = String(req.params.uid).slice(0, 128);
    if (!(await readWorkspace(uid))) return res.status(404).json({ error: "Workspace not found." });
    // The plan lives on the server (server/billing.ts); an admin change is open-ended until changed again.
    const { grantPlan } = await import("./billing");
    await grantPlan(uid, plan as any, "", `Set by ${req.user?.email || "an admin"}`);
    res.json({ ok: true, plan });
  }));

  // Branded emails (Admin → Branding): a preview of Frilensa's own emails and of an email a business sends
  // its clients, and a test sent to the admin. Uses the saved branding.
  const SAMPLE = {
    platform: { subject: "Payment reported for INV-1042", heading: "A client reported a payment", lines: ["Reef Films says they paid INV-1042 (FJD 1,125.00) by M-PAiSA, reference MP-88213.", "Check your M-PAiSA account, then confirm the payment in Frilensa."], actionLabel: "Review the payment", actionPath: "/?tab=dashboard" },
    business: { subject: "Reminder: invoice INV-1042", heading: "A friendly reminder", lines: ["Bula Mere,", "Invoice INV-1042 for FJD 1,125.00 was due on 30 November.", "You can view it and pay online with the button below. Vinaka!"], actionLabel: "View invoice", actionPath: "/", footer: "Reply to this email to contact Reef Films.", poweredBy: "Sent with Frilensa" }
  };
  router.get("/email-preview", wrap(async (req, res) => {
    const platform = render(SAMPLE.platform, await platformEmailBrand());
    const business = render(SAMPLE.business, businessEmailBrand({ name: "Reef Films", colorTheme: "#7c3aed", logoText: "RF" }));
    res.json({ platform: platform.html, business: business.html });
  }));
  router.post("/email-test", rateLimit({ name: "admin-email-test", max: 10, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    const to = String(req.user!.email || "");
    if (!isEmail(to)) return res.status(400).json({ error: "Your account has no email address." });
    await notifyEmail(to, { ...SAMPLE.platform, subject: `[Test] ${SAMPLE.platform.subject}`, footer: "This is a test of Frilensa's branded emails." });
    res.json({ ok: true, to });
  }));

  // Crash reports from the app (server/clientErrors.ts), most recent first.
  router.get("/errors", wrap(async (_req, res) => {
    const snap = await getAdminDb().collection(CLIENT_ERRORS).orderBy("lastSeen", "desc").limit(100).get();
    res.json({ errors: snap.docs.map(d => ({ ...d.data(), id: d.id })) });
  }));
  router.delete("/errors/:id", wrap(async (req, res) => {
    await getAdminDb().collection(CLIENT_ERRORS).doc(String(req.params.id).slice(0, 64)).delete();
    res.json({ ok: true });
  }));
  router.delete("/errors", wrap(async (_req, res) => {
    const db = getAdminDb();
    const snap = await db.collection(CLIENT_ERRORS).limit(400).get();
    const batch = db.batch();
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    res.json({ ok: true, removed: snap.size });
  }));

  router.get("/directory", wrap(async (_req, res) => {
    const db = getAdminDb();
    const [listings, bookings] = await Promise.all([db.collection(LISTINGS).limit(1000).get(), db.collection(BOOKINGS).limit(1000).get()]);
    const byNewest = (a: any, b: any) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt));
    res.json({ listings: listings.docs.map(d => ({ ...d.data(), uid: d.id })).sort(byNewest), bookings: bookings.docs.map(d => ({ ...d.data(), id: d.id })).sort(byNewest) });
  }));

  // Edit a listing: what shows in the directory, whether it's public, and the verified badge.
  router.patch("/directory/listings/:uid", wrap(async (req, res) => {
    const ref = getAdminDb().collection(LISTINGS).doc(String(req.params.uid).slice(0, 128));
    if (!(await ref.get()).exists) return res.status(404).json({ error: "Listing not found." });
    const b = req.body || {};
    const patch: Record<string, unknown> = {};
    for (const [k, max] of [["name", 120], ["category", 80], ["city", 80], ["directoryBio", 1500], ["brandSlogan", 160], ["phone", 40], ["rateUnit", 30]] as const) {
      const v = str(b[k], max); if (v !== undefined) patch[k] = v;
    }
    if (b.email !== undefined) patch.email = isEmail(b.email) ? String(b.email).trim() : "";
    if (b.startingRate !== undefined) { const n = Number(b.startingRate); patch.startingRate = Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; }
    if (typeof b.listed === "boolean") patch.listed = b.listed;
    if (typeof b.isFrcsVerified === "boolean") patch.isFrcsVerified = b.isFrcsVerified;
    if (patch.name === "") return res.status(400).json({ error: "A listing needs a name." });
    patch.updatedAt = new Date().toISOString();
    patch.editedByAdmin = req.user!.email;
    await ref.update(patch);
    res.json({ listing: { ...(await ref.get()).data(), uid: ref.id } });
  }));

  router.delete("/directory/listings/:uid", wrap(async (req, res) => {
    await getAdminDb().collection(LISTINGS).doc(String(req.params.uid).slice(0, 128)).delete();
    res.json({ ok: true });
  }));

  // Delete a booking, and its copy in the provider's bookings inbox if it hasn't been acted on.
  router.delete("/directory/bookings/:id", wrap(async (req, res) => {
    const db = getAdminDb();
    const id = String(req.params.id).slice(0, 128);
    await db.collection(BOOKINGS).doc(id).delete();
    const copies = await db.collection(REQUESTS).where("directoryBookingId", "==", id).limit(5).get();
    await Promise.all(copies.docs.filter(d => d.data().status === "new").map(d => d.ref.delete()));
    res.json({ ok: true });
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    console.error("[admin] Request failed:", err?.message || err);
    res.status(500).json({ error: "The admin tools are temporarily unavailable." });
  });
  return router;
}

import { createHash } from "crypto";
import express, { type Response, type NextFunction } from "express";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import type { Query } from "firebase-admin/firestore";
import { getAdminApp, getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { cleanFocus } from "../src/lib/focusProfile";
import { fijiDate } from "../src/lib/analyticsEngine";
import { EXPORT_COLLECTIONS, buildExport } from "../src/lib/dataExport";
import { readWorkspace } from "./workspace";

// DELETE /api/account: the signed-in user deletes their account and everything stored for it.
// Needs a sign-in within the last 10 minutes, so a session left open can't be used to do it.
// Keep this list in step with new collections that store a user's data.

const RECENT_SIGN_IN_SECONDS = 10 * 60;

/** Collections holding a user's data, and the field that names the owner. */
const OWNED: [collection: string, field: string][] = [
  ["documents", "consultantId"],
  ["support_messages", "consultantId"],
  ["portal_access", "consultantId"],
  ["paypal_captures", "consultantId"],
  ["quote_requests", "uid"],
  ["quote_requests", "requesterUid"],
  ["webhooks", "uid"],
  ["webhook_deliveries", "uid"],
  ["api_keys", "uid"],
  ["embed_keys", "uid"],
  ["oauth_grants", "uid"],
  ["oauth_tokens", "uid"],
  ["oauth_codes", "uid"],
  ["rate_cards", "uid"],
  ["booking_slugs", "uid"],
  ["files", "uid"],
  ["paypal_accounts", "uid"],
  ["client_errors", "uid"],
  ["directory_bookings", "providerUid"],
  ["directory_bookings", "requesterUid"],
  ["synced_gear", "uid"],
  ["workspace_members", "ownerUid"],
  ["workspace_members", "memberUid"],
  ["team_invites", "ownerUid"],
  ["marketplace_listings", "ownerUid"],
  ["marketplace_requests", "ownerUid"],
  ["marketplace_requests", "requesterUid"],
  ["marketplace_bookings", "ownerUid"],
  ["marketplace_bookings", "requesterUid"],
  ["subscription_payments", "uid"],
  ["ai_usage", "uid"],
  ["app_activity", "uid"],
  ["be_resources", "ownerUid"],
  ["be_slugs", "uid"],
  ["be_ical", "uid"],
  ["be_waitlist", "ownerUid"],
  ["be_bookings", "ownerUid"],
  ["business_transfers", "fromUid"],
  ["business_transfers", "toUid"],
  ["concierge_requests", "uid"],
  ["pending_changes", "uid"],
  ["audit_log", "uid"]
];
/** Documents keyed by the user's id. */
const KEYED_BY_UID = ["directory_listings", "automation_runs", "account_access", "subscriptions", "gear_settings", "webhook_doc_states", "analytics_users", "be_profiles"];

async function deleteQuery(q: Query) {
  let removed = 0;
  for (;;) {
    const snap = await q.limit(400).get();
    if (snap.empty) return removed;
    const batch = getAdminDb().batch();
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    removed += snap.size;
    if (snap.size < 400) return removed;
  }
}

/** Removes everything stored for a user, then the sign-in itself. Returns a count per collection. */
export async function deleteAccountData(uid: string, email: string) {
  const db = getAdminDb();
  const removed: Record<string, number> = {};
  // The workspace: head document and every item record under it.
  await db.recursiveDelete(db.collection("consultants").doc(uid));
  if (email) {
    await db.collection("consultants").doc(email).delete().catch(() => {});
    await db.collection("consultants_by_email").doc(email).delete().catch(() => {});
  }
  if (email) {
    // Beta sign-up: the request (kept under a hash of the email) and any invite made for this address.
    await db.collection("beta_requests").doc(createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 32)).delete().catch(() => {});
    await db.collection("updates_subscribers").doc(createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 32)).delete().catch(() => {});
    removed["business_transfers.toEmail"] = await deleteQuery(db.collection("business_transfers").where("toEmail", "==", email.trim().toLowerCase()));
    removed["platform_invites.email"] = await deleteQuery(db.collection("platform_invites").where("email", "==", email.trim().toLowerCase()));
  }
  for (const [name, field] of OWNED) {
    removed[`${name}.${field}`] = await deleteQuery(db.collection(name).where(field, "==", uid));
  }
  await Promise.all(KEYED_BY_UID.map(name => db.collection(name).doc(uid).delete().catch(() => {})));
  // Uploaded receipts and attachments.
  if (process.env.FILES_BUCKET) {
    await getStorage(getAdminApp()).bucket(process.env.FILES_BUCKET).deleteFiles({ prefix: `receipts/${uid}/` }).catch(err => console.warn("[account] Could not delete files:", err?.message || err));
  }
  await getAuth(getAdminApp()).deleteUser(uid).catch(err => { if (err?.code !== "auth/user-not-found") throw err; });
  return removed;
}

export function createAccountRouter() {
  const router = express.Router();
  router.delete("/", requireUser, rateLimit({ name: "account-delete", max: 5, windowMs: 60 * 60_000 }), async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const authTime = Number(req.user?.auth_time || 0);
      if (!authTime || Date.now() / 1000 - authTime > RECENT_SIGN_IN_SECONDS) {
        return res.status(401).json({ error: "For your safety, sign in again before deleting your account.", reauth: true });
      }
      if (String(req.body?.confirm || "").trim().toUpperCase() !== "DELETE") {
        return res.status(400).json({ error: "Type DELETE to confirm." });
      }
      const uid = req.user!.uid;
      const email = String(req.user!.email || "").toLowerCase();
      const removed = await deleteAccountData(uid, email);
      console.log(JSON.stringify({ severity: "NOTICE", message: "[account] Account deleted", uid, removed }));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  // "Download everything": the person's workspace plus the records the server keeps for them, as one JSON file. Secrets
  // (tokens, hashes, keys, PINs) are left out. Rate limited, since it reads everything the person owns.
  router.get("/export", requireUser, rateLimit({ name: "account-export", max: 6, windowMs: 60 * 60_000 }), async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const uid = req.user!.uid, db = getAdminDb();
      const ws = await readWorkspace(uid);
      if (!ws) return res.status(404).json({ error: "There is nothing to download yet." });
      const records: Record<string, any[]> = {};
      await Promise.all(EXPORT_COLLECTIONS.map(async ([collection, field, name]) => {
        const snap = await db.collection(collection).where(field, "==", uid).limit(5000).get();
        records[name] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      }));
      const file = buildExport(ws.data as any, records);
      await db.collection("account_access").doc(uid).set({ lastExportAt: file.exportedAt }, { merge: true });
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="frilensa-export-${file.exportedAt.slice(0, 10)}.json"`);
      res.setHeader("Cache-Control", "no-store");
      res.send(JSON.stringify(file, null, 2));
    } catch (err) {
      next(err);
    }
  });
  router.get("/export/status", requireUser, rateLimit({ name: "account-export-status", max: 60, windowMs: 60 * 60_000 }), async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const d = (await getAdminDb().collection("account_access").doc(req.user!.uid).get()).data() || {};
      res.json({ lastExportAt: typeof d.lastExportAt === "string" ? d.lastExportAt : null });
    } catch (err) {
      next(err);
    }
  });
  // The first-login walkthrough: keeps what the person chose (names from fixed lists, never typed text) on their
  // analytics row so Admin → Analytics can report on it. The view itself is saved with their workspace.
  router.post("/focus", requireUser, rateLimit({ name: "account-focus", max: 30, windowMs: 60 * 60_000 }), async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const f = cleanFocus(req.body?.focus);
      if (!f || f.status === "pending") return res.status(400).json({ error: "Nothing to save." });
      const setup = { status: f.status, mode: f.mode, role: f.role, goals: f.goals, features: f.features, heardFrom: f.heardFrom || "", at: fijiDate() };
      await getAdminDb().collection("analytics_users").doc(req.user!.uid).set({ uid: req.user!.uid, setup }, { merge: true });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  return router;
}

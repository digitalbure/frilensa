import crypto from "crypto";
import express, { type NextFunction, type Response } from "express";
import { getAdminDb, isEmail, rateLimit, requireUser, type AuthedRequest } from "./security";
import { loadWorkspace, readWorkspace, toData, writeWorkspace } from "./workspace";
import { serverLimitProblem } from "./billing";
import { accessDocId } from "./portal";
import { notifyEmail, later } from "./notify";
import { businessFootprint } from "../src/lib/removeBusiness";
import { cannotTransfer, planTransfer } from "../src/lib/transferBusiness";
import { buildFlatDocumentRow, flatDocumentId } from "../src/lib/flatDocuments";

// Transfer a business to another account (Settings → Businesses → Transfer).
//   business_transfers/{id}   one per transfer (server only): who, which business, status pending → moved → done
// The owner names the recipient's email; the recipient (signed in with that verified email, with a workspace of their
// own) accepts or declines. Accepting moves the business and its records in ONE transaction over both workspaces
// (planTransfer in src/lib/transferBusiness.ts), so a failure leaves both books as they were; then the records kept
// outside the workspace follow (issued-document copies and their share links, client portal links, booking requests,
// the directory listing). Those steps are repeatable, so accepting again finishes a transfer that stopped halfway.
// Nothing about a person's own PayPal connection, booking page, bookings module, API keys or listings moves.

export const TRANSFERS = "business_transfers";
const TRANSFER_DAYS = 14;
const MAX_PENDING = 5;

class TransferError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const newToken = () => crypto.randomBytes(15).toString("base64url");
const lower = (v: unknown) => String(v || "").trim().toLowerCase();
const verifiedEmail = (req: AuthedRequest) => req.user!.email_verified ? lower(req.user!.email) : "";

const publicView = (t: any) => ({
  id: t.id, businessName: t.businessName, fromName: t.fromName, fromEmail: t.fromEmail, toEmail: t.toEmail, counts: t.counts,
  createdAt: t.createdAt, expiresAt: new Date(t.expiresAt).toISOString(), status: t.status
});

async function personName(uid: string) {
  const ws = await readWorkspace(uid).catch(() => null);
  const d = ws?.data;
  return { exists: !!ws, name: d?.userProfile?.name || d?.businesses.find(b => b.isPrimary)?.name || "A Frilensa user", email: lower(ws?.raw?.consultantEmail || d?.userProfile?.email) };
}

/** Moves the records kept outside the workspace to the new owner. Safe to run again. */
async function finishTransfer(t: any, toUid: string, toEmail: string) {
  const db = getAdminDb();
  const remap: Record<string, string> = t.remap || {};
  const map = (id: string) => remap[id] || id;
  const newBiz = t.newBusinessId as string;

  // Issued-document copies (what share links and the client portal read): same share link, new owner.
  const docs = await db.collection("documents").where("consultantId", "==", t.fromUid).where("businessId", "==", t.businessId).get();
  for (let i = 0; i < docs.docs.length; i += 200) {
    const batch = db.batch();
    for (const d of docs.docs.slice(i, i + 200)) {
      const row = d.data();
      const id = map(String(row.id || ""));
      batch.set(db.collection("documents").doc(flatDocumentId(toUid, id)), { ...row, id, consultantId: toUid, consultantEmail: toEmail, businessId: newBiz, ...(row.clientId ? { clientId: map(row.clientId) } : {}) });
      batch.delete(d.ref);
    }
    await batch.commit();
  }

  // Client portal links for the clients that moved.
  const moved = new Set<string>(t.movedClientIds || []);
  if (moved.size) {
    const links = await db.collection("portal_access").where("consultantId", "==", t.fromUid).get();
    for (const l of links.docs.filter(x => moved.has(x.data().clientId))) {
      const row = l.data();
      await db.collection("portal_access").doc(accessDocId(toUid, row.email)).set({ ...row, consultantId: toUid, clientId: map(row.clientId), updatedAt: new Date().toISOString() });
      await l.ref.delete();
    }
  }

  // Booking requests made through this business's page.
  const reqs = await db.collection("quote_requests").where("uid", "==", t.fromUid).where("businessId", "==", t.businessId).get();
  for (let i = 0; i < reqs.docs.length; i += 400) {
    const batch = db.batch();
    reqs.docs.slice(i, i + 400).forEach(r => batch.update(r.ref, { uid: toUid, businessId: newBiz }));
    await batch.commit();
  }

  // The old owner's directory listing for it (the new owner lists it again if they want to).
  const listing = db.collection("directory_listings").doc(t.fromUid);
  if ((await listing.get()).data()?.businessId === t.businessId) await listing.delete();
  await db.collection(TRANSFERS).doc(t.id).update({ status: "done", doneAt: new Date().toISOString() });
}

export function createTransferRouter() {
  const router = express.Router();
  router.use(requireUser, rateLimit({ name: "transfers", max: 60, windowMs: 60_000 }));
  const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) =>
    h(req, res).catch(err => err instanceof TransferError ? res.status(err.status).json({ error: err.message }) : next(err));
  const db = () => getAdminDb();
  const get = async (id: unknown) => {
    const snap = await db().collection(TRANSFERS).doc(String(id || "").slice(0, 60)).get();
    return snap.exists ? snap.data()! : null;
  };

  // Transfers I started (still waiting) and transfers waiting for me.
  router.get("/", wrap(async (req, res) => {
    const uid = req.user!.uid, email = verifiedEmail(req), now = Date.now();
    const [out, inn] = await Promise.all([
      db().collection(TRANSFERS).where("fromUid", "==", uid).get(),
      email ? db().collection(TRANSFERS).where("toEmail", "==", email).get() : Promise.resolve(null)
    ]);
    const live = (d: any) => d.status === "pending" && d.expiresAt > now;
    res.json({
      outgoing: out.docs.map(d => d.data()).filter(live).map(publicView),
      incoming: (inn?.docs || []).map(d => d.data()).filter(d => live(d) || (d.status === "moved" && d.toUid === uid)).map(publicView)
    });
  }));

  router.post("/", rateLimit({ name: "transfer-start", max: 10, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    const uid = req.user!.uid;
    const toEmail = lower(req.body?.email), businessId = String(req.body?.businessId || "");
    if (!isEmail(toEmail)) throw new TransferError(400, "Enter the new owner's email address.");
    if (toEmail === lower(req.user!.email)) throw new TransferError(400, "That's your own email address.");
    const ws = await readWorkspace(uid);
    if (!ws) throw new TransferError(400, "Set up your workspace first.");
    const why = cannotTransfer(ws.data, businessId);
    if (why) throw new TransferError(400, why.replace("deleting", "transferring"));
    const business = ws.data.businesses.find(b => b.id === businessId)!;
    const mine = (await db().collection(TRANSFERS).where("fromUid", "==", uid).get()).docs.map(d => d.data()).filter(d => d.status === "pending" && d.expiresAt > Date.now());
    if (mine.some(d => d.businessId === businessId)) throw new TransferError(409, "This business already has a transfer waiting. Cancel it first to send it to someone else.");
    if (mine.length >= MAX_PENDING) throw new TransferError(400, `You can have up to ${MAX_PENDING} transfers waiting at once.`);
    const me = await personName(uid);
    const id = newToken();
    const t = { id, fromUid: uid, fromName: me.name, fromEmail: me.email, toEmail, businessId, businessName: business.name || "Your business", counts: businessFootprint(ws.data, businessId), status: "pending", createdAt: new Date().toISOString(), expiresAt: Date.now() + TRANSFER_DAYS * 86_400_000 };
    await db().collection(TRANSFERS).doc(id).set(t);
    later(notifyEmail(toEmail, {
      subject: `${me.name} wants to transfer ${t.businessName} to you on Frilensa`,
      heading: `${me.name} wants to transfer a business to you`,
      lines: [
        `${me.name} would like to move their business “${t.businessName}” (with its invoices, clients and records) into your Frilensa account.`,
        `Sign in with this email address (${toEmail}) to look at it and accept or decline. Nothing moves until you accept. The offer lasts ${TRANSFER_DAYS} days.`
      ],
      actionLabel: "Review the transfer", actionPath: `/?transfer=${id}`,
      footer: "You're getting this because someone entered your email address in Frilensa. If you don't know them, ignore it."
    }));
    res.json({ transfer: publicView(t) });
  }));

  router.delete("/:id", wrap(async (req, res) => {
    const t = await get(req.params.id);
    if (!t || t.fromUid !== req.user!.uid || t.status !== "pending") throw new TransferError(404, "Transfer not found.");
    await db().collection(TRANSFERS).doc(t.id).delete();
    res.json({ ok: true });
  }));

  router.post("/decline", wrap(async (req, res) => {
    const t = await get(req.body?.id);
    if (!t || t.status !== "pending" || t.toEmail !== verifiedEmail(req)) throw new TransferError(404, "This transfer isn't waiting for you any more.");
    await db().collection(TRANSFERS).doc(t.id).delete();
    later(notifyEmail(t.fromEmail, { subject: `${t.toEmail} declined the transfer of ${t.businessName}`, heading: "The transfer was declined", lines: [`${t.toEmail} declined the transfer of “${t.businessName}”. Nothing moved; the business is still in your account.`], actionLabel: "Open Frilensa", actionPath: "/?tab=settings" }));
    res.json({ ok: true });
  }));

  router.post("/accept", rateLimit({ name: "transfer-accept", max: 10, windowMs: 15 * 60_000 }), wrap(async (req, res) => {
    const uid = req.user!.uid, email = verifiedEmail(req);
    const t0 = await get(req.body?.id);
    if (!t0 || t0.toEmail !== email) throw new TransferError(404, "This transfer isn't waiting for you. Sign in with the email address it was sent to.");
    if (t0.fromUid === uid) throw new TransferError(400, "That's your own business.");
    const ref = db().collection(TRANSFERS).doc(t0.id);
    let t = t0;
    if (t0.status === "moved") {
      if (t0.toUid !== uid) throw new TransferError(404, "This transfer isn't waiting for you.");
    } else if (t0.status === "pending") {
      if (t0.expiresAt < Date.now()) throw new TransferError(410, "This transfer offer has expired. Ask them to send it again.");
      const dst = await readWorkspace(uid);
      if (!dst) throw new TransferError(400, "Open Frilensa once with this account to set it up, then accept the transfer.");
      const limit = await serverLimitProblem(uid, "businesses", dst.data.businesses.length);
      if (limit) throw new TransferError(402, `${limit} Upgrade your plan or remove a business, then accept the transfer.`);
      t = await db().runTransaction(async tx => {
        const cur = (await tx.get(ref)).data();
        if (!cur || cur.status !== "pending") throw new TransferError(409, "This transfer was already handled.");
        const [src, to] = await Promise.all([loadWorkspace(cur.fromUid, tx), loadWorkspace(uid, tx)]);
        if (!src) throw new TransferError(404, "The sender's books can't be found any more.");
        if (!to) throw new TransferError(400, "Open Frilensa once with this account to set it up, then accept the transfer.");
        if (!src.raw.businesses?.some((b: any) => b.id === cur.businessId)) throw new TransferError(404, `${cur.businessName} is no longer in their books.`);
        const plan = planTransfer(toData(src.raw), toData(to.raw), cur.businessId, () => `t${newToken()}`);
        const now = new Date().toISOString();
        writeWorkspace(tx, src, { ...plan.fromSet, updatedAt: now });
        writeWorkspace(tx, to, { ...plan.toSet, updatedAt: now });
        const next = { ...cur, status: "moved", toUid: uid, movedAt: now, newBusinessId: plan.newBusinessId, remap: plan.idMap, movedClientIds: plan.movedClients.map(c => c[0]), counts: { ...cur.counts, ...plan.counts } };
        tx.set(ref, next);
        return next;
      });
    } else throw new TransferError(404, "This transfer isn't waiting for you any more.");

    let finished = true;
    try { await finishTransfer(t, uid, email); } catch (err: any) { finished = false; console.error("[transfer] Finishing steps stopped, can be repeated:", err?.message || err); }
    if (finished) later(notifyEmail(t.fromEmail, { subject: `${t.toEmail} accepted ${t.businessName}`, heading: "The transfer is done", lines: [`${t.toEmail} accepted “${t.businessName}”. It is now in their account and no longer in yours.`], actionLabel: "Open Frilensa", actionPath: "/?tab=settings" }));
    console.log(JSON.stringify({ severity: "NOTICE", message: "[transfer] Business transferred", id: t.id, fromUid: t.fromUid, toUid: uid, finished }));
    res.json({ ok: true, finished, businessName: t.businessName });
  }));

  return router;
}

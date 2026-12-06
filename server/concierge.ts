import crypto from "crypto";
import express, { type NextFunction, type Response } from "express";
import { getAdminDb, rateLimit, requireUser, type AuthedRequest } from "./security";
import { requireAdmin } from "./admin";
import { moduleSettings } from "./platformConfig";
import { readWorkspaceLists } from "./workspace";
import { notifyConsultant, notifyEmail, later } from "./notify";
import { MEMBERS, memberId } from "./team";
import {
  ACTIONS, CONCIERGE_KINDS, accessExpired, accessExpiry, canDo, cleanQuote, cleanRequest, isOpen,
  type Actor, type ConciergeEvent, type ConciergeKind, type ConciergeStatus, type Quote
} from "../src/lib/concierge";

// Concierge Mode: people ask the Frilensa team to do a job for them. Requests live in the server-only
// concierge_requests collection. The team quotes; the customer accepts (which is their consent for the team to work
// in their books); a team member then starts, which grants that member Team access (workspace_members, editor, marked
// `concierge`, with an end date) to the customer's books through the same mechanism as an accountant. Access ends when
// the work is delivered, the request is cancelled, the customer stops it, or its end date passes. Payment is arranged
// by hand and recorded by the team. Nothing is emailed to anyone but the customer who asked and the platform admins.

export const REQUESTS = "concierge_requests";

interface Request {
  id: string; uid: string; email: string; name: string; businessName: string;
  kind: ConciergeKind; title: string; details: string; from?: string; to?: string; urgency: "normal" | "soon";
  status: ConciergeStatus; quote?: Quote; consentAt?: string;
  assignedTo?: { uid: string; email: string; name: string };
  access?: { memberUid: string; until: string; grantedAt: string; endedAt?: string; endedBy?: Actor | "expiry"; preexisting?: boolean };
  paid?: { at: string; by: string; method: string; ref: string; amount: number };
  deliveredNote?: string; internalNote?: string;
  events: ConciergeEvent[]; createdAt: string; updatedAt: string; completedAt?: string;
}

class ConciergeError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) =>
  h(req, res).catch(err => err instanceof ConciergeError ? res.status(err.status).json({ error: err.message }) : next(err));
const s = (v: unknown, max: number) => typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max) : "";
const adminEmails = () => String(process.env.ADMIN_EMAILS || "").split(",").map(e => e.trim().toLowerCase()).filter(Boolean);
const col = () => getAdminDb().collection(REQUESTS);
const now = () => new Date().toISOString();
const ev = (by: Actor, text: string): ConciergeEvent => ({ at: now(), by, text });

/** What the customer sees: never the team's private note, the assigned person's email, or who marked it paid. */
export function customerView(r: Request) {
  const { internalNote, assignedTo, paid, access, uid, email, ...rest } = r;
  return {
    ...rest,
    paid: paid ? { at: paid.at, amount: paid.amount, method: paid.method } : undefined,
    teamAccess: access && !access.endedAt ? { until: access.until } : undefined,
    assignedName: assignedTo?.name || (assignedTo ? "Frilensa team" : "")
  };
}

async function load(id: string): Promise<{ ref: FirebaseFirestore.DocumentReference; r: Request }> {
  const ref = col().doc(String(id).slice(0, 40));
  const snap = await ref.get();
  if (!snap.exists) throw new ConciergeError(404, "Request not found.");
  return { ref, r: snap.data() as Request };
}
const mine = async (req: AuthedRequest) => {
  const x = await load(req.params.id);
  if (x.r.uid !== req.user!.uid) throw new ConciergeError(404, "Request not found.");
  return x;
};
function check(action: keyof typeof ACTIONS, r: Request, by: Actor) {
  if (!canDo(action, r.status, by)) throw new ConciergeError(409, `This can't be done while the request is "${r.status.replace("_", " ")}".`);
}

/** Ends the team's access to the customer's books, if any. Safe to call twice. */
export async function endAccess(r: Request, by: Actor | "expiry"): Promise<Partial<Request>> {
  if (!r.access || r.access.endedAt) return {};
  // A membership the team member already had as a normal team member is theirs, not this job's: never removed here.
  if (!r.access.preexisting) await getAdminDb().collection(MEMBERS).doc(memberId(r.uid, r.access.memberUid)).delete();
  return { access: { ...r.access, endedAt: now(), endedBy: by } };
}

function tellTeam(subject: string, heading: string, lines: string[]) {
  for (const to of adminEmails()) later(notifyEmail(to, { subject, heading, lines, actionLabel: "Open Concierge", actionPath: "/?tab=settings&section=admin&admin=concierge" }));
}

/** /api/concierge: a signed-in person's own requests. */
export function createConciergeRouter() {
  const router = express.Router();
  router.use(requireUser, rateLimit({ name: "concierge", max: 90, windowMs: 60_000 }));

  router.get("/", wrap(async (req, res) => {
    const snap = await col().where("uid", "==", req.user!.uid).get();
    const requests = snap.docs.map(d => customerView(d.data() as Request)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const m = (await moduleSettings()).concierge;
    res.json({ requests, kinds: CONCIERGE_KINDS, accessDays: m.accessDays, requirePaymentFirst: m.requirePaymentFirst });
  }));

  router.post("/", rateLimit({ name: "concierge-create", max: 10, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    const uid = req.user!.uid;
    const input = cleanRequest(req.body);
    if (typeof input === "string") throw new ConciergeError(400, input);
    const m = (await moduleSettings()).concierge;
    const open = (await col().where("uid", "==", uid).get()).docs.filter(d => isOpen((d.data() as Request).status)).length;
    if (open >= m.maxOpenPerUser) throw new ConciergeError(409, `You have ${open} open requests. Finish or cancel one before asking for another.`);
    const ws = await readWorkspaceLists(uid, ["businesses"]);
    if (!ws) throw new ConciergeError(400, "Set up your workspace first.");
    const biz = ws.data.businesses.find(b => b.id === ws.data.activeBusinessId) || ws.data.businesses[0];
    const id = crypto.randomBytes(8).toString("hex");
    const t = now();
    const r: Request = {
      id, uid, email: String(req.user!.email || "").toLowerCase(), name: s(req.user!.name || ws.data.userProfile?.name, 120), businessName: s(biz?.name, 120),
      ...input, status: "requested", events: [ev("customer", "Request sent")], createdAt: t, updatedAt: t
    };
    await col().doc(id).set(r);
    tellTeam(`New Concierge request: ${r.title}`, "A new Concierge request", [`${r.businessName || r.name || r.email} asked for: ${CONCIERGE_KINDS[r.kind].name}.`, r.title, "Open Admin → Concierge to quote it."]);
    res.status(201).json({ request: customerView(r) });
  }));

  const act = (path: string, action: keyof typeof ACTIONS, run: (r: Request, req: AuthedRequest) => Promise<Partial<Request>>, text: string, tell?: (r: Request) => void) =>
    router.post(`/:id/${path}`, wrap(async (req, res) => {
      const { ref, r } = await mine(req);
      check(action, r, "customer");
      const patch = await run(r, req);
      const next: Request = { ...r, ...patch, status: ACTIONS[action].to, events: [...r.events, ev("customer", text)], updatedAt: now() };
      Object.keys(next).forEach(k => (next as any)[k] === undefined && delete (next as any)[k]);
      await ref.set(next);
      tell?.(next);
      res.json({ request: customerView(next) });
    }));

  // Accepting is the customer's consent for the team to work in their books once the work starts.
  act("accept", "accept", async () => ({ consentAt: now() }), "Quote accepted. The team may work in your books once they start, until delivery.", r => tellTeam(`Quote accepted: ${r.title}`, "A quote was accepted", [`${r.businessName || r.email} accepted the quote for "${r.title}".`, "Open Admin → Concierge to start the work."]));
  act("decline", "decline", async () => ({}), "Quote declined");
  act("complete", "complete", async () => ({ completedAt: now() }), "Marked complete");
  act("cancel", "cancel", async r => endAccess(r, "customer"), "Request cancelled", r => { if (r.assignedTo) tellTeam(`Cancelled: ${r.title}`, "A request was cancelled", [`${r.businessName || r.email} cancelled "${r.title}". Team access to their books has ended.`]); });

  // Stop the team's access right now without cancelling. The job goes back to "accepted" until the customer is ready again.
  router.post("/:id/stop-access", wrap(async (req, res) => {
    const { ref, r } = await mine(req);
    if (!r.access || r.access.endedAt) throw new ConciergeError(409, "The team doesn't have access to your books right now.");
    const next: Request = { ...r, ...(await endAccess(r, "customer")), status: r.status === "in_progress" ? "accepted" : r.status, events: [...r.events, ev("customer", "You ended the team's access to your books")], updatedAt: now() };
    await ref.set(next);
    tellTeam(`Access ended: ${r.title}`, "A customer ended team access", [`${r.businessName || r.email} ended access to their books for "${r.title}". Talk to them before starting again.`]);
    res.json({ request: customerView(next) });
  }));

  return router;
}

/** /api/admin/concierge: the team's queue. Admins only; works even when the module is switched off, so work in progress can finish. */
export function createAdminConciergeRouter() {
  const router = express.Router();
  router.use(requireUser, requireAdmin, rateLimit({ name: "admin-concierge", max: Number(process.env.ADMIN_CONCIERGE_LIMIT) || 120, windowMs: 60_000 }));
  // The customer sees this name, so it is never the email address: "Frilensa team" when the account has no display name.
  const team = (req: AuthedRequest) => ({ uid: req.user!.uid, email: String(req.user!.email || "").toLowerCase(), name: s(req.user!.name, 120) || "Frilensa team" });

  router.get("/", wrap(async (_req, res) => {
    const snap = await col().orderBy("createdAt", "desc").limit(300).get();
    res.json({ requests: snap.docs.map(d => d.data() as Request), kinds: CONCIERGE_KINDS });
  }));

  const act = (path: string, action: keyof typeof ACTIONS, run: (r: Request, req: AuthedRequest) => Promise<Partial<Request>>, text: (after: Request, req: AuthedRequest, before: Request) => string, tell?: (r: Request, req: AuthedRequest) => void) =>
    router.post(`/:id/${path}`, wrap(async (req, res) => {
      const { ref, r } = await load(req.params.id);
      check(action, r, "team");
      const patch = await run(r, req);
      const after: Request = { ...r, ...patch, status: ACTIONS[action].to };
      const next: Request = { ...after, events: [...r.events, ev("team", text(after, req, r))], updatedAt: now() };
      Object.keys(next).forEach(k => (next as any)[k] === undefined && delete (next as any)[k]);
      await ref.set(next);
      tell?.(next, req);
      res.json({ request: next });
    }));

  act("quote", "quote", async (r, req) => {
    const q = cleanQuote(req.body, "FJD", now());
    if (typeof q === "string") throw new ConciergeError(400, q);
    return { quote: q };
  }, (_after, _req, before) => before.quote ? "Quote updated" : "Quote sent", (r) => later(notifyConsultant(r.uid, {
    subject: `Your Concierge quote: ${r.title}`, heading: "Your quote is ready",
    lines: [`For "${r.title}": ${r.quote!.currency} ${r.quote!.amount.toFixed(2)}, about ${r.quote!.etaDays} day${r.quote!.etaDays === 1 ? "" : "s"}.`, r.quote!.note, "Nothing happens until you accept. You can decline or cancel at any time."],
    actionLabel: "See the quote", actionPath: "/?tab=settings&section=concierge"
  })));

  // Starting gives the acting team member editor access to the customer's books, ending at the module's access limit.
  act("start", "start", async (r, req) => {
    const m = (await moduleSettings()).concierge;
    if (m.requirePaymentFirst && !r.paid) throw new ConciergeError(409, "Payment is required before work starts. Mark the request as paid first.");
    if (!r.consentAt) throw new ConciergeError(409, "The customer hasn't accepted the quote.");
    const me = team(req);
    if (me.uid === r.uid) throw new ConciergeError(409, "You can't work on your own request.");
    const ws = await readWorkspaceLists(r.uid, ["businesses"]);
    if (!ws) throw new ConciergeError(409, "The customer's workspace no longer exists.");
    const earlier = await endAccess(r, "team"); // a different person starting replaces the earlier access
    const until = accessExpiry(Date.now(), m.accessDays), at = now();
    const ref = getAdminDb().collection(MEMBERS).doc(memberId(r.uid, me.uid));
    const had = (await ref.get()).data();
    if (had && !had.concierge) {
      // They are already on this customer's team in their own right. Don't change or later remove that.
      if (had.role !== "editor") throw new ConciergeError(409, "You already have view-only access to these books as a team member. Ask the customer to make you an editor, or have someone else start the job.");
      return { ...earlier, assignedTo: me, access: { memberUid: me.uid, until, grantedAt: at, preexisting: true } };
    }
    await ref.set({
      ownerUid: r.uid, ownerName: r.businessName || r.name || "A Frilensa user", ownerEmail: r.email, memberUid: me.uid, email: me.email, name: me.name,
      role: "editor", addedAt: at, concierge: true, requestId: r.id, expiresAt: until
    });
    return { ...earlier, assignedTo: me, access: { memberUid: me.uid, until, grantedAt: at } };
  }, (r, req) => `${team(req).name} started work (team access until ${r.access!.until.slice(0, 10)})`, r => later(notifyConsultant(r.uid, {
    subject: `Work has started: ${r.title}`, heading: "The Frilensa team has started",
    lines: [`${r.assignedTo!.name} is working in your books on "${r.title}".`, `Their access ends when they deliver, or on ${r.access!.until.slice(0, 10)}. You can stop it at any time in Settings → Concierge.`],
    actionLabel: "Open Concierge", actionPath: "/?tab=settings&section=concierge"
  })));

  act("deliver", "deliver", async (r, req) => {
    const note = s(req.body?.note, 2000);
    if (!note) throw new ConciergeError(400, "Tell the customer what was done and what to check.");
    return { ...(await endAccess(r, "team")), deliveredNote: note };
  }, () => "Delivered. Team access ended.", r => later(notifyConsultant(r.uid, {
    subject: `Delivered: ${r.title}`, heading: "Your Concierge job is ready to check",
    lines: [`"${r.title}" has been delivered.`, r.deliveredNote || "", "Our access to your books has ended. Please look it over, then mark it complete."].filter(Boolean),
    actionLabel: "Check it", actionPath: "/?tab=settings&section=concierge"
  })));

  act("close", "close", async r => endAccess(r, "team"), (_r, req) => `Closed by ${team(req).name}`, r => later(notifyConsultant(r.uid, {
    subject: `Closed: ${r.title}`, heading: "Your Concierge request was closed",
    lines: [`The team closed "${r.title}". Our access to your books (if any) has ended.`, "Get in touch if you didn't expect this."], actionLabel: "Open Concierge", actionPath: "/?tab=settings&section=concierge"
  })));

  // Payment is arranged outside the app. Record that it came in.
  router.post("/:id/paid", wrap(async (req, res) => {
    const { ref, r } = await load(req.params.id);
    if (!r.quote) throw new ConciergeError(409, "Quote it first.");
    if (!isOpen(r.status) && r.status !== "completed") throw new ConciergeError(409, "This request is closed.");
    const paid = req.body?.paid === false ? undefined : { at: now(), by: team(req).email, method: s(req.body?.method, 40) || "bank", ref: s(req.body?.ref, 80), amount: Math.round((Number(req.body?.amount) || r.quote.amount) * 100) / 100 };
    const next: Request = { ...r, paid, events: [...r.events, ev("team", paid ? `Payment of ${r.quote.currency} ${paid.amount.toFixed(2)} recorded` : "Payment record removed")], updatedAt: now() };
    if (!paid) delete next.paid;
    await ref.set(next);
    res.json({ request: next });
  }));

  router.post("/:id/note", wrap(async (req, res) => {
    const { ref, r } = await load(req.params.id);
    const next: Request = { ...r, internalNote: s(req.body?.note, 2000), updatedAt: now() };
    await ref.set(next);
    res.json({ request: next });
  }));

  return router;
}

/** Ends team access that has passed its end date (run by the 5-minute job). */
export async function conciergeSweep() {
  const snap = await col().where("status", "==", "in_progress").get();
  let ended = 0;
  for (const d of snap.docs) {
    const r = d.data() as Request;
    if (!r.access || r.access.endedAt || !accessExpired(r.access.until, Date.now())) continue;
    await d.ref.set({ ...r, ...(await endAccess(r, "expiry")), status: "accepted", events: [...r.events, ev("team", "Team access ended: the time limit passed. Start again if more time is needed.")], updatedAt: now() });
    later(notifyConsultant(r.uid, { subject: `Team access ended: ${r.title}`, heading: "Team access to your books ended", lines: [`The time limit for "${r.title}" passed, so the team no longer has access to your books.`], actionLabel: "Open Concierge", actionPath: "/?tab=settings&section=concierge" }));
    ended++;
  }
  return { conciergeAccessEnded: ended };
}

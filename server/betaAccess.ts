import express, { type NextFunction, type Response } from "express";
import crypto from "crypto";
import { getAdminDb, requireUser, rateLimit, isEmail, type AuthedRequest } from "./security";
import { requireAdmin } from "./admin";
import { INVITES, registrationMode, normCode, type Invite } from "./access";
import { appUrl, emailNotice, platformEmailBrand } from "./notify";
import { cleanBetaSettings, cleanPersonName, inviteEmailContent, inviteLink, type BetaSettings, type InviteKind } from "../src/lib/betaInvite";
import { fijiDay } from "../src/lib/marketingSchedule";

// Beta testers. Two ways in, both ending in a branded email with a personal sign-up link (an invite code that
// works once, for that email address only, so it is also checked by the server when the account is made):
//   1. An admin types a name and email in Admin → Access → Invite a tester.
//   2. Someone fills in the public "Request beta access" form (from a campaign post). It is off until an admin
//      switches it on, and it is guarded like the booking form: IP limits, a honeypot, a signed form token with a
//      minimum fill time, Turnstile when TURNSTILE_SECRET is set, a daily cap, a total number of places, and one
//      email per address per day. It emails only the address that was just entered, with Frilensa's own sign-up
//      link, never anything else.
// Settings: platform/beta. Requests: beta_requests (server-only, one per email address).

const SETTINGS = { collection: "platform", id: "beta" };
const REQUESTS = "beta_requests";
const MIN_FILL_MS = () => Number(process.env.BETA_MIN_FILL_MS ?? 3000);
const TOKEN_TTL_MS = 24 * 60 * 60_000;
const RESEND_AFTER_MS = 24 * 60 * 60_000;
const MAX_SENDS = 3;

class BetaError extends Error { constructor(public status: number, message: string) { super(message); } }
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) => h(req, res).catch(next);

export async function readBetaSettings(): Promise<BetaSettings> {
  return cleanBetaSettings((await getAdminDb().collection(SETTINGS.collection).doc(SETTINGS.id).get()).data());
}

/** The key a request is stored under: a hash of the email address, so one address is one place. */
export const betaRequestKey = (email: string) => crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 32);

const signKey = () => process.env.PORTAL_SESSION_SECRET || "frilensa-dev-beta";
const sign = (ts: number) => crypto.createHmac("sha256", signKey()).update(`beta|${ts}`).digest("base64url").slice(0, 32);
export const betaFormToken = (ts = Date.now()) => `${ts}.${sign(ts)}`;

function checkFormToken(token: unknown) {
  const [tsRaw, mac] = String(token || "").split(".");
  const ts = Number(tsRaw);
  const expected = ts ? sign(ts) : "";
  if (!ts || !mac || mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) throw new BetaError(400, "This form has expired. Reload the page and try again.");
  const age = Date.now() - ts;
  if (age > TOKEN_TTL_MS) throw new BetaError(400, "This form has expired. Reload the page and try again.");
  if (age < MIN_FILL_MS()) throw new BetaError(400, "That was quick. Please check your details and send again.");
}

async function verifyTurnstile(token: unknown, ip?: string) {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return;
  const body = new URLSearchParams({ secret, response: String(token || ""), ...(ip ? { remoteip: ip } : {}) });
  const res = await fetch(process.env.TURNSTILE_VERIFY_URL || "https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
  const json: any = await res.json().catch(() => ({}));
  if (!json.success) throw new BetaError(400, "Please complete the check that you're not a robot.");
}

const usable = (inv: Invite | undefined) => !!inv && inv.uses < inv.maxUses && !(inv.expiresAt && inv.expiresAt < new Date().toISOString());

/** A single-use invite for one email address. */
async function makeInvite(opts: { email: string; name: string; plan: Invite["plan"]; days: number; notes: string; by: string }): Promise<Invite> {
  const db = getAdminDb();
  for (let i = 0; i < 5; i++) {
    const code = `FRILENSA-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const invite: Invite = {
      code, email: opts.email.trim().toLowerCase(), name: opts.name, plan: opts.plan, ...(opts.notes ? { notes: opts.notes.slice(0, 200) } : {}),
      maxUses: 1, uses: 0, usedBy: [], createdAt: new Date().toISOString(), createdBy: opts.by,
      ...(opts.days > 0 ? { expiresAt: new Date(Date.now() + opts.days * 86_400_000).toISOString() } : {})
    };
    try { await db.collection(INVITES).doc(code).create(invite); return invite; } catch { /* code taken: try another */ }
  }
  throw new BetaError(500, "Couldn't make an invite code. Try again.");
}

/** Emails the invitation (Frilensa's brand, with its Facebook and Instagram links in the footer). */
export async function sendInvite(inv: Invite, kind: InviteKind): Promise<{ ok: boolean; error?: string }> {
  if (!inv.email) return { ok: false, error: "This invite isn't for a specific email address." };
  const brand = await platformEmailBrand();
  const days = inv.expiresAt ? Math.max(1, Math.round((Date.parse(inv.expiresAt) - Date.now()) / 86_400_000)) : 0;
  const c = inviteEmailContent({ kind, name: inv.name || "", appName: brand.name, days });
  const link = inviteLink(appUrl(), inv.code, inv.email);
  return emailNotice(inv.email, {
    subject: c.subject, heading: c.heading, lines: c.lines, actionLabel: c.actionLabel,
    actionPath: link.slice(appUrl().length), footer: c.footer, brand,
    fromName: brand.name, ...(brand.supportEmail ? { replyTo: brand.supportEmail } : {})
  });
}

/** Public: the beta request form (/api/public/beta). */
export function createPublicBetaRouter() {
  const router = express.Router();

  router.get("/form", rateLimit({ name: "beta-form", max: 120, windowMs: 60_000, key: r => r.ip || "anon" }), wrap(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const open = (await readBetaSettings()).enabled && (await registrationMode()) === "invite_only";
    res.json({ open, ...(open ? { token: betaFormToken() } : {}) });
  }));

  router.post("/request", rateLimit({ name: "beta-request", max: Number(process.env.BETA_IP_LIMIT ?? 5), windowMs: 10 * 60_000, key: r => r.ip || "anon" }), wrap(async (req, res) => {
    const body = req.body || {};
    // Bots fill in every field; people never see this one. Pretend it worked.
    if (body.website) return res.json({ ok: true });
    checkFormToken(body.formToken);
    await verifyTurnstile(body.turnstileToken, req.ip);
    const settings = await readBetaSettings();
    if (!settings.enabled || (await registrationMode()) !== "invite_only") throw new BetaError(403, "Beta sign-ups aren't open right now.");

    const name = cleanPersonName(body.name);
    const email = String(body.email || "").trim().toLowerCase();
    if (!name) throw new BetaError(400, "Please add your name.");
    if (!isEmail(email) || email.length > 120) throw new BetaError(400, "Please add a valid email address.");

    const db = getAdminDb();
    const ref = db.collection(REQUESTS).doc(betaRequestKey(email));
    const existing = (await ref.get()).data() as { code?: string; lastSentAt?: string; sends?: number } | undefined;
    const done = { ok: true };
    if (existing) {
      // Already asked. Send the same link again at most once a day (and three times in all), only while it still works.
      const inv = existing.code ? (await db.collection(INVITES).doc(existing.code).get()).data() as Invite | undefined : undefined;
      const waited = Date.now() - Date.parse(existing.lastSentAt || "") >= RESEND_AFTER_MS;
      if (usable(inv) && waited && (existing.sends || 1) < MAX_SENDS) {
        const r = await sendInvite(inv!, "requested");
        if (r.ok) await ref.update({ lastSentAt: new Date().toISOString(), sends: (existing.sends || 1) + 1 });
      }
      return res.json(done);
    }

    const day = fijiDay();
    const [today, total] = await Promise.all([
      db.collection(REQUESTS).where("day", "==", day).count().get(),
      db.collection(REQUESTS).count().get()
    ]);
    if (today.data().count >= settings.dailyCap) throw new BetaError(429, "A lot of people asked today. Please try again tomorrow.");
    if (total.data().count >= settings.seatCap) throw new BetaError(409, "The beta places are all taken for now. Follow our Facebook page to hear when more open.");

    const campaignOk = (v: unknown, max: number) => typeof v === "string" && /^[a-z0-9_-]{1,80}$/.test(v) ? v.slice(0, max) : "";
    const campaign = campaignOk(body.campaign?.campaign, 80);
    const source = campaign ? campaignOk(body.campaign?.source, 30) || "other" : "";
    const invite = await makeInvite({ email, name, plan: settings.plan, days: settings.days, notes: `Beta form${campaign ? ` · ${campaign}` : ""}`, by: "beta form" });
    const now = new Date().toISOString();
    await ref.set({ email, name, code: invite.code, day, createdAt: now, lastSentAt: now, sends: 1, ...(campaign ? { campaign, campaignSource: source } : {}) });
    const sent = await sendInvite(invite, "requested");
    if (!sent.ok) {
      // Nothing reached them, so don't keep their place or the code.
      await Promise.all([ref.delete(), db.collection(INVITES).doc(invite.code).delete()]);
      throw new BetaError(503, "We couldn't send your email right now. Please try again in a few minutes.");
    }
    res.json(done);
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    if (err instanceof BetaError) return res.status(err.status).json({ error: err.message });
    console.error("[beta] Request failed:", err?.message || err);
    res.status(500).json({ error: "Something went wrong. Please try again shortly." });
  });
  return router;
}

/** Admin: /api/admin/beta (settings, requests, invite a tester by email). */
export function createAdminBetaRouter() {
  const router = express.Router();
  router.use(requireUser, requireAdmin, rateLimit({ name: "admin-beta", max: 60, windowMs: 60_000 }));

  router.get("/", wrap(async (_req, res) => {
    const db = getAdminDb();
    const snap = await db.collection(REQUESTS).orderBy("createdAt", "desc").limit(50).get();
    const rows = snap.docs.map(d => d.data() as any);
    const invites = rows.length ? await db.getAll(...rows.map(r => db.collection(INVITES).doc(String(r.code)))) : [];
    const total = await db.collection(REQUESTS).count().get();
    res.json({
      settings: await readBetaSettings(),
      requested: total.data().count,
      requests: rows.map((r, i) => ({ name: r.name, email: r.email, createdAt: r.createdAt, campaign: r.campaign || "", joined: ((invites[i]?.data() as Invite | undefined)?.uses || 0) > 0 }))
    });
  }));

  router.put("/settings", wrap(async (req, res) => {
    const settings = cleanBetaSettings(req.body);
    await getAdminDb().collection(SETTINGS.collection).doc(SETTINGS.id).set({ ...settings, updatedAt: new Date().toISOString(), updatedBy: req.user?.email || "" });
    res.json({ settings });
  }));

  router.post("/invite", wrap(async (req, res) => {
    const name = cleanPersonName(req.body?.name);
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!name) throw new BetaError(400, "Add the person's name.");
    if (!isEmail(email)) throw new BetaError(400, "Enter a valid email address.");
    const plan = ["pro", "premium"].includes(req.body?.plan) ? req.body.plan : "free";
    const days = Math.min(90, Math.max(1, Math.floor(Number(req.body?.days) || 14)));
    const invite = await makeInvite({ email, name, plan, days, notes: String(req.body?.notes || "").trim().slice(0, 200) || "Beta invitation", by: req.user?.email || "" });
    const sent = await sendInvite(invite, "invited");
    if (sent.ok) {
      invite.emailedAt = new Date().toISOString();
      await getAdminDb().collection(INVITES).doc(invite.code).update({ emailedAt: invite.emailedAt });
    }
    res.json({ invite, emailed: sent.ok, ...(sent.ok ? {} : { error: sent.error }) });
  }));

  router.post("/resend/:code", wrap(async (req, res) => {
    const ref = getAdminDb().collection(INVITES).doc(normCode(req.params.code));
    const inv = (await ref.get()).data() as Invite | undefined;
    if (!inv) throw new BetaError(404, "That invite doesn't exist.");
    if (!usable(inv)) throw new BetaError(400, "That invite has been used or has expired. Make a new one.");
    const sent = await sendInvite(inv, "invited");
    if (!sent.ok) throw new BetaError(502, sent.error || "The email couldn't be sent.");
    const emailedAt = new Date().toISOString();
    await ref.update({ emailedAt });
    res.json({ ok: true, emailedAt });
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    if (err instanceof BetaError) return res.status(err.status).json({ error: err.message });
    console.error("[admin-beta] Request failed:", err?.message || err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  });
  return router;
}

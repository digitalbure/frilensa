import express, { type NextFunction, type Response } from "express";
import crypto from "crypto";
import { getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { requireAdmin } from "./admin";
import { appUrl, emailNotice, platformEmailBrand } from "./notify";
import { readRegions } from "./regions";
import { fijiDay } from "../src/lib/marketingSchedule";
import { CONSENT_TEXT, cleanUpdateInput, confirmEmailContent, openEmailContent } from "../src/lib/updatesList";
import { cleanCountry, isOpenIn } from "../src/lib/regions";

// "Get updates": people outside an open country (or anyone) leave an email and country to hear when Frilensa
// opens for them. Double opt-in: nobody is on the list until they press the link in the confirmation email,
// and every email we send carries an unsubscribe link. Guarded like the beta form (IP limit, honeypot, signed form
// token with a minimum fill time, Turnstile when set, daily cap). Like the beta form it is a narrow exception to
// "no email from public routes": it emails only the address just entered, with a confirm link and nothing else.
// An admin chooses when to tell a country it is open (Admin → Access → Updates list); nothing is sent automatically.
// Collection: updates_subscribers (server-only), keyed by a hash of the email address.

export const UPDATES = "updates_subscribers";
const MIN_FILL_MS = () => Number(process.env.UPDATES_MIN_FILL_MS ?? 3000);
const TOKEN_TTL_MS = 24 * 60 * 60_000;
const DAILY_CAP = 300;
const RESEND_AFTER_MS = 24 * 60 * 60_000;

class UpdatesError extends Error { constructor(public status: number, message: string) { super(message); } }
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) => h(req, res).catch(next);

export const updatesKey = (email: string) => crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 32);

const signKey = () => process.env.PORTAL_SESSION_SECRET || "frilensa-dev-updates";
const mac = (purpose: string, value: string | number) => crypto.createHmac("sha256", signKey()).update(`updates|${purpose}|${value}`).digest("base64url").slice(0, 32);
const safeEqual = (a: string, b: string) => a.length === b.length && a.length > 0 && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const updatesFormToken = (ts = Date.now()) => `${ts}.${mac("form", ts)}`;
/** Signed links in emails: confirm and unsubscribe for one subscriber. */
export const updatesLink = (purpose: "confirm" | "unsubscribe", key: string) => `${appUrl()}/api/public/updates/${purpose}?k=${key}&t=${mac(purpose, key)}`;

function checkFormToken(token: unknown) {
  const [tsRaw, m] = String(token || "").split(".");
  const ts = Number(tsRaw);
  if (!ts || !m || !safeEqual(m, mac("form", ts))) throw new UpdatesError(400, "This form has expired. Reload the page and try again.");
  const age = Date.now() - ts;
  if (age > TOKEN_TTL_MS) throw new UpdatesError(400, "This form has expired. Reload the page and try again.");
  if (age < MIN_FILL_MS()) throw new UpdatesError(400, "That was quick. Please check your details and send again.");
}

async function verifyTurnstile(token: unknown, ip?: string) {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return;
  const body = new URLSearchParams({ secret, response: String(token || ""), ...(ip ? { remoteip: ip } : {}) });
  const res = await fetch(process.env.TURNSTILE_VERIFY_URL || "https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
  const json: any = await res.json().catch(() => ({}));
  if (!json.success) throw new UpdatesError(400, "Please complete the check that you're not a robot.");
}

async function sendConfirmation(key: string, email: string, name: string) {
  const brand = await platformEmailBrand();
  const c = confirmEmailContent({ name, appName: brand.name });
  const link = updatesLink("confirm", key);
  return emailNotice(email, { subject: c.subject, heading: c.heading, lines: c.lines, actionLabel: c.actionLabel, actionPath: link.slice(appUrl().length), footer: c.footer, brand, fromName: brand.name, ...(brand.supportEmail ? { replyTo: brand.supportEmail } : {}) });
}

const redirectTo = (res: Response, flag: string) => res.redirect(302, `${appUrl()}/?updates=${flag}`);

/** Public: /api/public/updates. */
export function createPublicUpdatesRouter() {
  const router = express.Router();

  router.get("/form", rateLimit({ name: "updates-form", max: 120, windowMs: 60_000, key: r => r.ip || "anon" }), wrap(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ token: updatesFormToken(), consent: CONSENT_TEXT });
  }));

  router.post("/subscribe", rateLimit({ name: "updates-subscribe", max: Number(process.env.UPDATES_IP_LIMIT ?? 5), windowMs: 10 * 60_000, key: r => r.ip || "anon" }), wrap(async (req, res) => {
    const body = req.body || {};
    if (body.website) return res.json({ ok: true }); // a bot filled the hidden field
    checkFormToken(body.formToken);
    await verifyTurnstile(body.turnstileToken, req.ip);
    const parsed = cleanUpdateInput(body);
    if ("error" in parsed) throw new UpdatesError(400, parsed.error);
    const { name, email, country, role } = (parsed as { value: import("../src/lib/updatesList").UpdateInput }).value;

    const db = getAdminDb();
    const key = updatesKey(email);
    const ref = db.collection(UPDATES).doc(key);
    const existing = (await ref.get()).data() as { status?: string; lastSentAt?: string } | undefined;
    const done = { ok: true };
    const now = new Date().toISOString();
    // Same answer whether or not the address is already known, so the form can't be used to find out who is on the list.
    if (existing?.status === "confirmed") { await ref.update({ country, ...(role ? { role } : {}) }); return res.json(done); }
    if (existing?.status === "pending" && Date.now() - Date.parse(existing.lastSentAt || "") < RESEND_AFTER_MS) return res.json(done);

    if (!existing) {
      const today = await db.collection(UPDATES).where("day", "==", fijiDay()).count().get();
      if (today.data().count >= DAILY_CAP) throw new UpdatesError(429, "A lot of people signed up today. Please try again tomorrow.");
    }
    const campaignOk = (v: unknown, max: number) => typeof v === "string" && /^[a-z0-9_-]{1,80}$/.test(v) ? v.slice(0, max) : "";
    const campaign = campaignOk(body.campaign?.campaign, 80);
    const source = campaign ? campaignOk(body.campaign?.source, 30) || "other" : campaignOk(body.source, 30);
    await ref.set({
      email, name, country, ...(role ? { role } : {}), status: "pending", day: fijiDay(), createdAt: existing ? (existing as any).createdAt || now : now, lastSentAt: now,
      consent: CONSENT_TEXT, ...(campaign ? { campaign } : {}), ...(source ? { source } : {}), notifiedFor: (existing as any)?.notifiedFor || []
    });
    const sent = await sendConfirmation(key, email, name);
    if (!sent.ok) {
      if (!existing) await ref.delete();
      throw new UpdatesError(503, "We couldn't send your email right now. Please try again in a few minutes.");
    }
    res.json(done);
  }));

  // Links in emails (GET, so they work from any mail app). Signed, and safe to open twice.
  router.get("/confirm", rateLimit({ name: "updates-confirm", max: 60, windowMs: 10 * 60_000, key: r => r.ip || "anon" }), wrap(async (req, res) => {
    const key = String(req.query.k || "");
    if (!/^[a-f0-9]{32}$/.test(key) || !safeEqual(String(req.query.t || ""), mac("confirm", key))) return redirectTo(res, "invalid");
    const ref = getAdminDb().collection(UPDATES).doc(key);
    const snap = await ref.get();
    if (!snap.exists) return redirectTo(res, "invalid");
    if (snap.data()?.status !== "confirmed") await ref.update({ status: "confirmed", confirmedAt: new Date().toISOString() });
    redirectTo(res, "confirmed");
  }));
  router.get("/unsubscribe", rateLimit({ name: "updates-unsubscribe", max: 60, windowMs: 10 * 60_000, key: r => r.ip || "anon" }), wrap(async (req, res) => {
    const key = String(req.query.k || "");
    if (!/^[a-f0-9]{32}$/.test(key) || !safeEqual(String(req.query.t || ""), mac("unsubscribe", key))) return redirectTo(res, "invalid");
    const ref = getAdminDb().collection(UPDATES).doc(key);
    if ((await ref.get()).exists) await ref.update({ status: "unsubscribed", unsubscribedAt: new Date().toISOString() });
    redirectTo(res, "unsubscribed");
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    if (err instanceof UpdatesError) return res.status(err.status).json({ error: err.message });
    console.error("[updates] Request failed:", err?.message || err);
    res.status(500).json({ error: "Something went wrong. Please try again shortly." });
  });
  return router;
}

const csvCell = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** Admin: /api/admin/updates (the list, an export with emails, and "tell a country it is open"). */
export function createAdminUpdatesRouter() {
  const router = express.Router();
  router.use(requireUser, requireAdmin, rateLimit({ name: "admin-updates", max: 60, windowMs: 60_000 }));

  router.get("/", wrap(async (_req, res) => {
    const snap = await getAdminDb().collection(UPDATES).limit(20000).get();
    const rows = snap.docs.map(d => d.data() as any);
    const byCountry: Record<string, { confirmed: number; pending: number; unsubscribed: number }> = {};
    const bySource: Record<string, number> = {};
    for (const r of rows) {
      const c = (byCountry[r.country] ||= { confirmed: 0, pending: 0, unsubscribed: 0 });
      c[r.status as "confirmed"]++;
      if (r.status === "confirmed") { const s = r.campaign ? `${r.campaign}${r.source ? ` · ${r.source}` : ""}` : "direct"; bySource[s] = (bySource[s] || 0) + 1; }
    }
    const recent = rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 50).map(r => ({ name: r.name || "", email: r.email, country: r.country, role: r.role || "", status: r.status, createdAt: r.createdAt, campaign: r.campaign || "" }));
    const total = (s: string) => rows.filter(r => r.status === s).length;
    res.json({ total: rows.length, confirmed: total("confirmed"), pending: total("pending"), unsubscribed: total("unsubscribed"), byCountry, bySource, recent, truncated: snap.size >= 20000 });
  }));

  // Email addresses of people who confirmed: for sending, so admin-only. (The analytics exports stay anonymous.)
  router.get("/export", wrap(async (_req, res) => {
    const snap = await getAdminDb().collection(UPDATES).where("status", "==", "confirmed").limit(20000).get();
    const head = ["email", "name", "country", "role", "campaign", "source", "confirmed_at"];
    const lines = snap.docs.map(d => d.data() as any).map(r => [r.email, r.name, r.country, r.role, r.campaign, r.source, r.confirmedAt].map(csvCell).join(","));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="frilensa-updates-${fijiDay()}.csv"`);
    res.setHeader("Cache-Control", "no-store");
    res.send([head.join(","), ...lines].join("\n"));
  }));

  // "Frilensa is open in Samoa": emails everyone who confirmed for that country, once. Only for a country that is
  // switched on, so it can't announce something that isn't true. An admin presses the button; nothing is automatic.
  router.post("/notify", rateLimit({ name: "updates-notify", max: 6, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    const country = cleanCountry(req.body?.country);
    if (!country || country === "XX") throw new UpdatesError(400, "Choose a country.");
    if (!isOpenIn(await readRegions(), country)) throw new UpdatesError(400, "Switch that country on under Regions first, so the email is true.");
    const db = getAdminDb();
    const snap = await db.collection(UPDATES).where("country", "==", country).where("status", "==", "confirmed").limit(500).get();
    const todo = snap.docs.filter(d => !((d.data().notifiedFor || []) as string[]).includes(country));
    const brand = await platformEmailBrand();
    let sent = 0, failed = 0;
    for (const d of todo) {
      const r = d.data() as any;
      const c = openEmailContent({ name: r.name || "", appName: brand.name, country, unsubscribeUrl: updatesLink("unsubscribe", d.id) });
      const out = await emailNotice(r.email, { subject: c.subject, heading: c.heading, lines: c.lines, actionLabel: c.actionLabel, actionPath: "/", footer: c.footer, brand, fromName: brand.name, ...(brand.supportEmail ? { replyTo: brand.supportEmail } : {}) });
      if (out.ok) { sent++; await d.ref.update({ notifiedFor: [...((r.notifiedFor || []) as string[]), country], notifiedAt: new Date().toISOString() }); } else failed++;
    }
    res.json({ ok: true, sent, failed, more: snap.size >= 500 });
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    if (err instanceof UpdatesError) return res.status(err.status).json({ error: err.message });
    console.error("[admin-updates] Request failed:", err?.message || err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  });
  return router;
}

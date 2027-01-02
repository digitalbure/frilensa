import { moduleSettings } from "./platformConfig";
import { cleanConditions } from "../src/lib/rateConditions";
import express, { type NextFunction, type Response } from "express";
import crypto from "crypto";
import { getAdminDb, requireUser, rateLimit, isEmail, type AuthedRequest } from "./security";
import { readWorkspace, readWorkspaceLists } from "./workspace";
import { businessEmailBrand, notifyEmail, later } from "./notify";
import { bookingFormWithAvailability, checkDate, saveBookingRequest } from "./bookings";
import { bookableServices, bookingQuestions, checkBooking, BookingError } from "../src/lib/bookings";
import { formatMoney } from "../src/lib/payNow";
import { PACK_CURRENCY } from "../src/lib/countryPack";
import { embedAccess, frameSources, type EmbedAccess } from "../src/lib/embedAccess";
import { serverFeatureProblem } from "./billing";
import { cleanKey, keyBelongsTo, keyOf, revokeKey, rotateKey } from "./embedKeys";

// Hosted booking page (/book/<slug>) and the website widget that opens it in an overlay
// (/embed/booking.js). Both are public, so they carry spam guards: IP limits, a honeypot field,
// a signed form token with a minimum fill time, a daily cap per business, and Cloudflare
// Turnstile when TURNSTILE_SECRET is set. Slugs are unique across Frilensa (server-only
// collection `booking_slugs`); the business's own settings say whether its page is on.

const SLUGS = "booking_slugs";
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const RESERVED = new Set([
  "admin", "api", "app", "assets", "auth", "billing", "blog", "book", "booking", "bookings", "dashboard", "docs", "embed",
  "frilensa", "help", "home", "login", "logout", "mcp", "new", "null", "oauth", "pay", "portal", "pricing", "rates",
  "settings", "signin", "signup", "static", "support", "terms", "privacy", "test", "undefined", "www"
]);
const MIN_FILL_MS = () => Number(process.env.BOOKING_MIN_FILL_MS ?? 3000);
const DAILY_CAP = () => Number(process.env.BOOKING_PAGE_DAILY_CAP ?? 50);
const TOKEN_TTL_MS = 24 * 60 * 60_000;

export class PageError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function slugProblem(slug: string): string | null {
  if (!SLUG_RE.test(slug)) return "Use 3 to 40 lowercase letters, numbers and hyphens, starting and ending with a letter or number.";
  if (RESERVED.has(slug)) return "That address is reserved. Try another.";
  return null;
}

const signKey = () => process.env.PORTAL_SESSION_SECRET || "frilensa-dev-booking";
const sign = (slug: string, ts: number) => crypto.createHmac("sha256", signKey()).update(`book|${slug}|${ts}`).digest("base64url").slice(0, 32);
export const formToken = (slug: string, ts = Date.now()) => `${ts}.${sign(slug, ts)}`;

export function checkFormToken(slug: string, token: unknown) {
  const [tsRaw, mac] = String(token || "").split(".");
  const ts = Number(tsRaw);
  if (!ts || !mac || mac.length !== 32 || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(sign(slug, ts)))) {
    throw new PageError(400, "This form has expired. Reload the page and try again.");
  }
  const age = Date.now() - ts;
  if (age > TOKEN_TTL_MS) throw new PageError(400, "This form has expired. Reload the page and try again.");
  if (age < MIN_FILL_MS()) throw new PageError(400, "That was quick. Please check your details and send again.");
}

export async function verifyTurnstile(token: unknown, ip?: string) {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return;
  const body = new URLSearchParams({ secret, response: String(token || ""), ...(ip ? { remoteip: ip } : {}) });
  const res = await fetch(process.env.TURNSTILE_VERIFY_URL || "https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
  const json: any = await res.json().catch(() => ({}));
  if (!json.success) throw new PageError(400, "Please complete the check that you're not a robot.");
}

/** The business behind a slug, if its booking page is switched on. */
async function loadPage(slug: string) {
  if (!SLUG_RE.test(slug)) return null;
  const snap = await getAdminDb().collection(SLUGS).doc(slug).get();
  const owner = snap.data() as { uid: string; businessId: string; createdAt?: string } | undefined;
  if (!owner) return null;
  const ws = await readWorkspaceLists(owner.uid, ["businesses", "services"]);
  const business = ws?.data.businesses.find(b => b.id === owner.businessId);
  const page = business?.booking?.page;
  if (!ws || !business || !page?.enabled || page.slug !== slug) return null;
  return { uid: owner.uid, data: ws.data, business, claimedAt: owner.createdAt };
}

/** What a business's plan and page age allow for embedding, and the websites its owner chose. */
export async function embedAccessFor(uid: string, business: any, claimedAt?: string): Promise<EmbedAccess> {
  return embedAccess({ planProblem: await serverFeatureProblem(uid, "allowEmbed"), claimedAt, sites: business?.booking?.page?.embedSites });
}

/**
 * Whether an embed may run: the plan allows it (or the page is an older one, which keeps working without a key), and
 * for every other page the embed key in the snippet is this owner's current key for this business.
 */
export async function embedUsable(uid: string, business: any, claimedAt: string | undefined, key: unknown): Promise<{ access: EmbedAccess; usable: boolean }> {
  const access = await embedAccessFor(uid, business, claimedAt);
  if (!access.allowed) return { access, usable: false };
  if (access.grandfathered) return { access, usable: true };
  return { access, usable: await keyBelongsTo(cleanKey(key), uid, business.id) };
}

// Which websites may frame /book/<slug> and /reserve/<slug>. Decided on the server from the owner's plan, never the
// browser; kept a minute so a busy page doesn't read the workspace on every view. Any failure blocks framing.
const policyCache = new Map<string, { at: number; sources: string[] | null }>();
const POLICY_TTL_MS = () => Number(process.env.EMBED_POLICY_TTL_MS ?? 60_000);

export async function embedPolicyFor(path: string, rawKey?: unknown): Promise<string[] | null> {
  const m = /^\/(book|reserve)\/([^/]+)\/?$/.exec(path);
  if (!m || !SLUG_RE.test(m[2])) return null;
  const embedKey = cleanKey(rawKey);
  const key = `${m[1]}:${m[2]}:${embedKey}`;
  const hit = policyCache.get(key);
  if (hit && Date.now() - hit.at < POLICY_TTL_MS()) return hit.sources;
  let sources: string[] | null = null;
  try {
    const db = getAdminDb();
    if (m[1] === "book") {
      const owner = (await db.collection(SLUGS).doc(m[2]).get()).data() as { uid: string; businessId: string; createdAt?: string } | undefined;
      if (owner) {
        const ws = await readWorkspaceLists(owner.uid, ["businesses"]);
        const business = ws?.data.businesses.find(b => b.id === owner.businessId);
        if (business?.booking?.page?.enabled && business.booking.page.slug === m[2]) {
          const { access, usable } = await embedUsable(owner.uid, business, owner.createdAt, embedKey);
          sources = usable ? frameSources(access) : null;
        }
      }
    } else {
      // The Bookings module's page: paid plans only, no older pages, and no website list yet.
      const owner = (await db.collection("be_slugs").doc(m[2]).get()).data() as { uid: string } | undefined;
      if (owner && !(await serverFeatureProblem(owner.uid, "allowEmbed"))) sources = ["*"];
    }
  } catch (err: any) {
    console.error("[embed-policy] Could not decide, blocking:", err?.message || err);
  }
  policyCache.set(key, { at: Date.now(), sources });
  if (policyCache.size > 2000) policyCache.clear();
  return sources;
}

/** The booking page's public link for a business, when its page is on. */
export function bookingPageUrl(business: any) {
  const p = business?.booking?.page;
  return p?.enabled && p.slug ? `/book/${p.slug}` : null;
}

const dailyCounts = new Map<string, { day: string; n: number }>();
function underDailyCap(key: string, cap = DAILY_CAP()) {
  const day = new Date().toISOString().slice(0, 10);
  const c = dailyCounts.get(key);
  if (!c || c.day !== day) { dailyCounts.set(key, { day, n: 1 }); return true; }
  if (c.n >= cap) return false;
  c.n++;
  return true;
}

const asyncHandler = (h: (req: any, res: Response) => Promise<unknown>) => (req: any, res: Response, next: NextFunction) =>
  h(req, res).catch(err => err instanceof PageError ? res.status(err.status).json({ error: err.message }) : next(err));

/** GET /api/public/book/:slug and POST /api/public/book/:slug/request (no sign-in). */
export function createPublicBookingRouter() {
  const router = express.Router();
  router.use(rateLimit({ name: "book-page", max: 60, windowMs: 60_000, key: req => req.ip || "anon" }));

  router.get("/:slug", asyncHandler(async (req, res) => {
    const found = await loadPage(String(req.params.slug));
    if (!found) return res.status(404).json({ error: "This booking page isn't available. Contact the business directly." });
    res.setHeader("Cache-Control", "no-store");
    res.json({ form: await bookingFormWithAvailability(found.uid, found.data, found.business), formToken: formToken(found.business.booking!.page!.slug!), turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || null });
  }));

  router.post("/:slug/request", rateLimit({ name: "book-page-send", max: Number(process.env.BOOKING_PAGE_IP_LIMIT ?? 5), windowMs: 60 * 60_000, key: req => req.ip || "anon" }), asyncHandler(async (req, res) => {
    const slug = String(req.params.slug);
    const found = await loadPage(slug);
    if (!found) return res.status(404).json({ error: "This booking page isn't available." });
    const body = req.body || {};
    if (body.embed === true && !(await embedUsable(found.uid, found.business, found.claimedAt, body.key)).usable) throw new PageError(403, "This booking page can't be used inside another website. Use its own link instead.");
    // Bots fill in every field; people never see this one. Pretend it worked.
    if (body.website) return res.json({ ok: true, ref: `QR-${crypto.randomBytes(3).toString("hex").toUpperCase()}` });
    checkFormToken(slug, body.formToken);
    await verifyTurnstile(body.turnstileToken, req.ip);

    const name = String(body.name || "").trim().slice(0, 120);
    const email = isEmail(body.email) ? String(body.email).trim() : "";
    if (!name || !email) throw new PageError(400, "Please add your name and email.");
    const { uid, data, business } = found;
    let checked;
    try {
      const base = data.userProfile.defaultCurrency || PACK_CURRENCY;
      checked = checkBooking(bookableServices(data.services, business, data.userProfile?.enableTax !== false ? Number(data.userProfile?.defaultVatRate) || 0 : 0), bookingQuestions(business), {
        items: Array.isArray(body.items) ? body.items : [],
        answers: Array.isArray(body.answers) ? body.answers : [],
        ...(body.conditionId ? { conditionId: String(body.conditionId).slice(0, 60) } : {})
      }, cleanConditions(business.rateConditions, base), base);
    } catch (err) {
      if (err instanceof BookingError) throw new PageError(400, err.message);
      throw err;
    }
    const message = String(body.message || "").trim().slice(0, 3000);
    if (checked.items.length === 0 && !message && checked.details.length === 0) throw new PageError(400, "Choose at least one service or tell them what you need.");
    const problem = await checkDate(uid, data, business, checked.eventDate, { items: checked.items });
    if (problem) throw new PageError(409, problem);
    const pageSettings = (await moduleSettings()).bookingPage;
    // The env setting (tests, emergencies) wins when it is lower.
    if (!underDailyCap(`${uid}:${business.id}`, Math.min(DAILY_CAP(), pageSettings.dailyCapPerBusiness))) throw new PageError(429, "This business has had a lot of booking requests today. Please contact them directly.");

    const embed = body.embed === true;
    const hostUrl = typeof body.hostUrl === "string" && /^https:\/\/[^\s]{3,2000}$/.test(body.hostUrl) ? body.hostUrl.slice(0, 2000) : "";
    const { request } = await saveBookingRequest({
      uid, data, business, checked,
      contact: { name, email, phone: String(body.phone || "").trim().slice(0, 40), company: String(body.company || "").trim().slice(0, 120), message },
      channel: embed ? "widget" : "booking_page",
      ...(embed ? { source: { app: hostUrl ? new URL(hostUrl).host : "Website", url: hostUrl } } : {})
    });

    // Optional acknowledgement to the person who just sent the form. Nothing about documents or payments.
    if (business.booking?.page?.ackEmail && pageSettings.ackEmails) {
      const r = request;
      later(notifyEmail(email, {
        subject: `We've got your booking request ${r.ref}`,
        heading: `Thanks, ${name}`,
        lines: [
          `${business.name || "The business"} has your booking request (${r.ref}). They'll be in touch.`,
          ...r.items.map((i: any) => `${i.quantity} × ${i.name}`),
          ...r.details.map((d: any) => `${d.label}: ${d.value}`),
          r.estimate > 0 ? `Estimate: ${formatMoney(r.currency, r.estimate)}${r.condition?.noVat ? "" : " before VAT"}. The quote you receive may differ.` : "",
          business.booking?.afterMessage || ""
        ].filter(Boolean),
        actionLabel: "",
        actionPath: "",
        fromName: business.name || "Frilensa",
        replyTo: business.email,
        footer: `Reply to this email to contact ${business.name || "the business"}.`,
        poweredBy: "Sent with Frilensa",
        brand: businessEmailBrand(business)
      }));
    }
    res.json({ ok: true, ref: request.ref, afterMessage: business.booking?.afterMessage || "" });
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    console.error("[book-page] Request failed:", err?.message || err);
    res.status(500).json({ error: "Booking is temporarily unavailable. Please try again shortly." });
  });
  return router;
}

/** /api/booking-page: claim an address for a business's booking page. */
export function createBookingPageRouter() {
  const router = express.Router();
  router.use(requireUser, rateLimit({ name: "booking-page-settings", max: 30, windowMs: 60_000 }));

  // GET /api/booking-page/embed?businessId=: whether this business may show its page in a website, for the settings card.
  router.get("/embed", asyncHandler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const businessId = String(req.query.businessId || "");
    const ws = await readWorkspaceLists(uid, ["businesses"]);
    const business = ws?.data.businesses.find(b => b.id === businessId);
    if (!business) throw new PageError(404, "Business not found.");
    const slug = business.booking?.page?.slug;
    const claimed = slug ? (await getAdminDb().collection(SLUGS).doc(slug).get()).data() as { uid?: string; businessId?: string; createdAt?: string } | undefined : undefined;
    const mine = claimed?.uid === uid && claimed?.businessId === businessId ? claimed.createdAt : undefined;
    const a = await embedAccessFor(uid, business, mine);
    res.setHeader("Cache-Control", "no-store");
    res.json({ allowed: a.allowed, paid: a.paid, grandfathered: a.grandfathered, sites: a.sites, problem: a.problem, key: a.paid ? await keyOf(uid, businessId) : null });
  }));

  // POST /api/booking-page/embed-key: make (or replace) this business's embed key. Paid plans only.
  router.post("/embed-key", asyncHandler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const businessId = String(req.body?.businessId || "");
    const ws = await readWorkspaceLists(uid, ["businesses"]);
    const business = ws?.data.businesses.find(b => b.id === businessId);
    if (!business) throw new PageError(404, "Business not found.");
    const problem = await serverFeatureProblem(uid, "allowEmbed");
    if (problem) throw new PageError(402, problem);
    if (!business.booking?.page?.enabled || !business.booking.page.slug) throw new PageError(400, "Turn on your booking page first.");
    res.setHeader("Cache-Control", "no-store");
    res.json({ key: await rotateKey(uid, businessId) });
  }));

  // DELETE /api/booking-page/embed-key?businessId=: the embed stops working at once (within a minute for a page already open).
  router.delete("/embed-key", asyncHandler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const businessId = String(req.query.businessId || "");
    const ws = await readWorkspaceLists(uid, ["businesses"]);
    if (!ws?.data.businesses.some(b => b.id === businessId)) throw new PageError(404, "Business not found.");
    res.json({ revoked: await revokeKey(uid, businessId) });
  }));

  router.put("/", asyncHandler(async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const businessId = String(req.body?.businessId || "");
    const slug = String(req.body?.slug || "").trim().toLowerCase();
    const problem = slugProblem(slug);
    if (problem) throw new PageError(400, problem);
    const ws = await readWorkspaceLists(uid, ["businesses"]);
    if (!ws?.data.businesses.some(b => b.id === businessId)) throw new PageError(404, "Business not found.");
    const db = getAdminDb();
    const ref = db.collection(SLUGS).doc(slug);
    const old = await db.collection(SLUGS).where("uid", "==", uid).where("businessId", "==", businessId).limit(10).get();
    await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const owner = snap.data();
      if (owner && (owner.uid !== uid || owner.businessId !== businessId)) throw new PageError(409, "That address is taken. Try another.");
      old.docs.filter(d => d.id !== slug).forEach(d => tx.delete(d.ref));
      // A new address for the same business keeps the date the page was first claimed (older pages keep their embeds).
      const first = [owner?.createdAt, ...old.docs.map(d => d.data().createdAt)].filter((x): x is string => typeof x === "string").sort()[0];
      tx.set(ref, { uid, businessId, createdAt: first || new Date().toISOString() });
    });
    res.json({ slug });
  }));

  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    console.error("[booking-page] Request failed:", err?.message || err);
    res.status(500).json({ error: "Couldn't save the booking page. Please try again." });
  });
  return router;
}

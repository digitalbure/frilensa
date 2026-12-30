import express, { type Request, type Response, type NextFunction } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb, rateLimit } from "./security";
import { getBranding } from "./branding";
import { getPlatformConfig } from "./platformConfig";
import { fijiDay } from "../src/lib/marketingSchedule";
import { CONSENT_TEXT } from "../src/lib/updatesList";
import { COUNTRIES } from "../src/lib/regions";
import { PERSONAS, personaFor, showsLanding, exampleInvoice, fjd, isLandingEvent } from "../src/lib/landing";
import { DEFAULT_BRANDING, type AppBranding } from "../src/lib/brandingShared";
import { DEFAULT_PLATFORM_CONFIG } from "../src/lib/platformConfigShared";

// The public landing page at "/": plain server-rendered HTML with its own small stylesheet and script, so it opens
// fast on a phone and doesn't load the app. People who are signed in (or arrive with any app link) get the app as before.
// Counts of visits and button presses are kept by name only, per day, in landing_daily/{date}.

const COLLECTION = "landing_daily";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const safeColor = (v: string, fallback: string) => /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;

/** GET /: the landing page, or on to the app when the link is for the app. */
export function landingHandler(req: Request, res: Response, next: NextFunction) {
  if (!showsLanding(req.query as Record<string, unknown>)) return next();
  renderLanding(req).then(html => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=60");
    res.send(html);
  }).catch(err => {
    // The address with no path must never be an error page: if the page can't be made, the app opens instead.
    console.error("[landing] Could not render the landing page, serving the app:", err?.message || err);
    next();
  });
}

type Loaders = { branding: () => Promise<AppBranding>; vatRate: () => Promise<number> };

/**
 * The landing page HTML. Branding and the VAT rate come from the database, but if either can't be read the
 * built-in defaults are used, so a slow or failing read never takes the home page down. Exported for tests.
 */
export async function renderLandingSafe(query: Record<string, unknown>, load: Loaders): Promise<string> {
  const [brand, vatRate] = await Promise.all([
    load.branding().catch(() => DEFAULT_BRANDING),
    load.vatRate().catch(() => DEFAULT_PLATFORM_CONFIG.defaultVatRate)
  ]);
  const persona = personaFor(String(query.for || ""));
  return landingHtml(brand, vatRate, persona?.id);
}

async function renderLanding(req: Request): Promise<string> {
  return renderLandingSafe(req.query as Record<string, unknown>, {
    branding: getBranding,
    vatRate: async () => (await getPlatformConfig()).config.defaultVatRate
  });
}

/** The page. Exported for tests. */
export function landingHtml(brand: AppBranding, vatRate: number, openPersona?: string): string {
  const name = esc(brand.name);
  const accent = safeColor(brand.accentColor, "#14b8a6");
  const primary = safeColor(brand.primaryColor, "#0284c7");
  const inv = exampleInvoice(vatRate);
  const p = personaFor(openPersona);
  const h1 = p ? esc(p.headline) : `<span>Send the invoice.</span> <span>Get paid.</span> <em>Retire the shoebox.</em>`;
  const sub = p
    ? `${name} is invoicing, bookkeeping and Fiji tax for ${esc(p.line.toLowerCase())}, built in Fiji around FRCS rules.`
    : `${name} is invoicing, bookkeeping and Fiji tax for freelancers and small businesses. It is built in Fiji, around FRCS rules, VAT, PAYE and FNPF included.`;

  // The example VAT return: invented sales and purchases, with the platform's VAT rate.
  const sales = 38400, buys = 12100;
  const outVat = Math.round(sales * vatRate) / 100, inVat = Math.round(buys * vatRate) / 100;

  const logo = brand.wordmarkUrl
    ? `<img class="mark-img" src="${esc(brand.wordmarkUrl)}" alt="${name}" height="28">`
    : brand.logoUrl
      ? `<img class="mark-icon" src="${esc(brand.logoUrl)}" alt="" width="30" height="30"><span class="mark-text">${name}</span>`
      : `<span class="mark-dot" aria-hidden="true"></span><span class="mark-text">${name}</span>`;

  const personas = PERSONAS.map((x, i) => `
      <details class="persona" name="persona" data-id="${x.id}"${x.id === openPersona ? " open" : ""}>
        <summary><span class="pn">${String(i + 1).padStart(2, "0")}</span><span class="pt"><span class="pname">${esc(x.name)}</span><span class="pline">${esc(x.line)}</span></span><span class="plus" aria-hidden="true"></span></summary>
        <div class="pbody">
          <ul>${x.uses.map(u => `<li>${esc(u)}</li>`).join("")}</ul>
          <p class="moment"><span>A moment from the week</span>${esc(x.moment)}</p>
        </div>
      </details>`).join("");

  const countries = COUNTRIES.filter(c => c.code !== "FJ").map(c => `<option value="${c.code}">${esc(c.name)}</option>`).join("");
  const social = [brand.facebookUrl && `<a href="${esc(brand.facebookUrl)}" rel="noopener">Facebook</a>`, brand.instagramUrl && `<a href="${esc(brand.instagramUrl)}" rel="noopener">Instagram</a>`].filter(Boolean).join("");
  const description = `${brand.name}: invoicing, bookkeeping and Fiji tax (VAT, PAYE, FNPF) for freelancers and small businesses. In private beta.`;

  return `<!doctype html>
<html lang="en" class="checking">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${name}: invoicing, bookkeeping and Fiji tax</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${name}: invoicing, bookkeeping and Fiji tax">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/svg+xml" href="/pwa-icon.svg">
<meta name="theme-color" content="#0f172a">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap">
<style>${CSS}:root{--accent:${accent};--primary:${primary}}</style>
<noscript><style>html.checking body{visibility:visible!important}.reveal{opacity:1!important;transform:none!important}</style></noscript>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>

<header class="nav-bar"><div class="nav">
  <a class="brand" href="/" aria-label="${name} home">${logo}</a>
  <nav aria-label="Sections"><a href="#who">Who it's for</a><a href="#what">What it does</a><a href="#beta">Join</a></nav>
  <div class="nav-actions"><a class="link" href="/?app=1" data-cta="cta_signin">Sign in</a><a class="btn btn-ink" href="/?beta=1" data-cta="cta_join">Join the beta</a></div>
</div></header>

<main id="main">
<div class="hero-bg"><section class="hero">
  <div class="hero-copy">
    <p class="eyebrow"><span class="pulse"></span>Private beta &middot; Fiji</p>
    <h1>${h1}</h1>
    <p class="lede">${sub}</p>
    <div class="cta-row"><a class="btn btn-ink btn-lg" href="/?beta=1" data-cta="cta_join">Ask for a place</a><a class="link link-lg" href="#what">See what it does</a></div>
    <p class="fine">We let people in a few at a time, so we can fix things quickly.</p>
  </div>

  <div class="sheet-wrap" aria-label="An example invoice">
    <img class="sheet" src="/landing-app-invoice.png" width="672" height="482" alt="An invoice as the client sees it in Frilensa: Kula Bay Dive Co. to Moana Travel Ltd, three line items, VAT, a total and a Paid badge" decoding="async">
    <ol class="trail" aria-label="What happened to the invoice">
      <li><b>9:02</b> Sent to Moana Travel</li>
      <li><b>9:44</b> Paid with PayPal</li>
      <li><b>9:44</b> Marked paid, books updated</li>
    </ol>
    <p class="caption">Example only. Invented business and figures.</p>
  </div>
</section>
</div>

<section class="rule" aria-label="What Frilensa works out for you">
  <p>Already worked out for you</p>
  <ul><li>VAT</li><li>ECAL</li><li>STT</li><li>PAYE</li><li>FNPF</li><li>Withholding tax</li></ul>
</section>

<section class="who reveal" id="who">
  <div class="who-head">
    <p class="kicker">Who it's for</p>
    <h2>Small businesses that do everything themselves.</h2>
    <p class="muted">If you quote it, do it, invoice it and chase it, this is for you. Pick the one closest to your week.</p>
  </div>
  <div class="personas">${personas}</div>
</section>

<section class="what" id="what">
  <p class="kicker">What it does</p>

  <article class="chapter reveal">
    <div class="ch-text"><span class="num">01</span><h3>From sent to paid, without the chasing.</h3>
      <p>Send it as a link or an email, in your own branding. Clients can pay by PayPal right on the invoice. Bank, M-PAiSA and MyCash payments are reported to you to confirm. Late ones get a polite reminder in your name, and you can press Remind any time and send it by email, WhatsApp or text from your own phone.</p></div>
    <div class="ch-art"><ul class="status">
      <li class="done"><span></span>Sent<em>Tue 9:02am</em></li><li class="done"><span></span>Client pays with PayPal<em>Tue 9:44am</em></li><li class="done"><span></span>Invoice marked paid<em>Tue 9:44am</em></li><li class="done"><span></span>Sales and VAT updated<em>Tue 9:44am</em></li></ul></div>
  </article>

  <article class="chapter flip reveal">
    <div class="ch-text"><span class="num">02</span><h3>The VAT return, already added up.</h3>
      <p>Every invoice, expense, bill and day of takings feeds one return. You see what you charged, what you can claim and what is left to pay, at the standard rate set for Fiji. Contractor payments and payroll are worked out the same way.</p></div>
    <div class="ch-art"><div class="ret"><p class="ret-h">VAT return <em>Example figures</em></p>
      <dl><div><dt>Sales</dt><dd>${fjd(sales)}</dd></div><div><dt>VAT on sales</dt><dd>${fjd(outVat)}</dd></div><div><dt>VAT on purchases</dt><dd>&minus;${fjd(inVat)}</dd></div><div class="grand"><dt>To pay FRCS</dt><dd>${fjd(Math.round((outVat - inVat) * 100) / 100)}</dd></div></dl></div></div>
  </article>

  <article class="chapter reveal">
    <div class="ch-text"><span class="num">03</span><h3>A booking page that prices itself.</h3>
      <p>Guests pick dates, add-ons and a group size on your page. The price is worked out on our server from your own rates, so nobody can edit it in the browser. You get the request with their answers and turn it into a quote.</p></div>
    <div class="ch-art"><div class="req"><p class="req-h">Booking request</p><div class="req-row"><span>Two-tank dive</span><b>6 guests</b></div><div class="req-row"><span>Saturday</span><b>9:00am</b></div><div class="req-row"><span>Equipment hire</span><b>+ F$210.00</b></div><div class="req-row"><span>Deposit to hold</span><b>F$500.00</b></div><p class="req-f">Priced from your rate card</p></div></div>
  </article>

  <article class="chapter flip reveal">
    <div class="ch-text"><span class="num">04</span><h3>Books your accountant can open.</h3>
      <p>Behind the screens, every record becomes a balanced double-entry journal. Invite your accountant with view or edit access, and give them the trial balance, profit and loss and ledger without exporting a thing.</p></div>
    <div class="ch-art"><table class="jr"><thead><tr><th>Account</th><th>Debit</th><th>Credit</th></tr></thead><tbody>
      <tr><td>Bank</td><td>${fjd(inv.total)}</td><td></td></tr><tr><td>Sales</td><td></td><td>${fjd(inv.subtotal)}</td></tr><tr><td>VAT payable</td><td></td><td>${fjd(inv.vat)}</td></tr></tbody>
      <tfoot><tr><td>Balanced</td><td>${fjd(inv.total)}</td><td>${fjd(inv.total)}</td></tr></tfoot></table></div>
  </article>

  <div class="also reveal">
    <p class="kicker">Also in the box</p>
    <ul><li>Payroll with PAYE and FNPF</li><li>Suppliers and bills</li><li>Bank, cash and M-PAiSA accounts</li><li>Client portal and statements</li><li>Projects and tasks</li><li>Hire and sales marketplace</li><li>Directory listing</li><li>An assistant that knows your books</li><li>Budgets by expense category</li><li>Connect Claude or another AI assistant: it can read your books and draft, and anything that changes them waits for your approval</li></ul>
  </div>
</section>

<section class="beta reveal" id="beta">
  <div class="beta-in">
    <p class="kicker kicker-light">Private beta</p>
    <h2>${name} is opening in Fiji, a few people at a time.</h2>
    <p class="beta-p">We would rather fix things quickly with a small group than launch loudly. Ask for a place and we will email you a personal sign-up link.</p>
    <div class="cta-row"><a class="btn btn-paper btn-lg" href="/?beta=1" data-cta="cta_join">Join the beta</a><a class="link link-light link-lg" href="/?app=1" data-cta="cta_signin">I already have an account</a></div>

    <form class="updates" id="updates" novalidate>
      <p class="u-h">Not in Fiji?</p>
      <p class="u-p">We are starting in Fiji and moving across the Pacific one country at a time. Leave your email and we will tell you when it opens for you.</p>
      <div class="u-grid">
        <label><span>Email</span><input type="email" name="email" required maxlength="120" autocomplete="email"></label>
        <label><span>Where is your business?</span><select name="country" required><option value="">Choose a country</option>${countries}</select></label>
        <label class="u-name"><span>Name (optional)</span><input type="text" name="name" maxlength="80" autocomplete="name"></label>
      </div>
      <input class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <label class="u-consent"><input type="checkbox" name="consent" required><span>${esc(CONSENT_TEXT)}</span></label>
      <p class="u-msg" role="status" aria-live="polite"></p>
      <button class="btn btn-paper" type="submit">Tell me when it opens</button>
    </form>
  </div>
</section>
</main>

<footer class="foot">
  <div class="foot-brand"><a class="brand brand-foot" href="/">${logo}</a><p>${esc(brand.tagline)}</p></div>
  <div class="foot-links"><a href="/terms">Terms</a><a href="/privacy">Privacy</a>${brand.supportEmail ? `<a href="mailto:${esc(brand.supportEmail)}">${esc(brand.supportEmail)}</a>` : ""}${social}</div>
  <p class="foot-note">Built in Fiji. ${name} helps with record keeping and calculations; check your tax position with your accountant.</p>
</footer>

<script>${JS}</script>
</body>
</html>`;
}

const pending = new Map<string, Map<string, number>>();
let lastFlush = Date.now();
/** Writes the counts gathered so far: one write per day touched, however many visits there were. */
export async function flushLandingCounts() {
  lastFlush = Date.now();
  for (const [day, counts] of [...pending]) {
    pending.delete(day);
    const inc: Record<string, any> = {};
    for (const [field, n] of counts) inc[field] = FieldValue.increment(n);
    await getAdminDb().collection(COLLECTION).doc(day).set({ day, counts: inc }, { merge: true }).catch(() => {});
  }
}
setInterval(() => { void flushLandingCounts(); }, 60_000).unref();

/** POST /api/public/landing/event: counts a visit or a button press by name. Names only; nothing about who. */
export function createLandingEventsRouter() {
  const router = express.Router();
  router.post("/event", rateLimit({ name: "landing-event", max: 120, windowMs: 10 * 60_000, key: r => r.ip || "anon" }), (req, res) => {
    const { name, persona } = req.body || {};
    if (!isLandingEvent(name)) return res.status(204).end();
    const field = persona && personaFor(persona) && name === "persona_open" ? `${name}_${persona}` : name;
    // Counted in memory and written about once a minute: every visit used to be its own database write, which bots can multiply.
    const day = fijiDay();
    const bucket = pending.get(day) || new Map<string, number>();
    bucket.set(field, (bucket.get(field) || 0) + 1);
    pending.set(day, bucket);
    // A server that sleeps between requests may not run its timer, so a busy request flushes too.
    if (Date.now() - lastFlush > 60_000) void flushLandingCounts();
    res.status(204).end();
  });
  return router;
}

const CSS = `
:root{--navy:#0f172a;--navy2:#1e293b;--bg:#f8fafc;--card:#fff;--ink:#0f172a;--ink2:#475569;--line:#e2e8f0;--primary:#0284c7;--primary2:#0369a1;--sky:#38bdf8;--ok:#059669;
--display:"Space Grotesk","Inter",system-ui,sans-serif;--sans:"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth;background:var(--navy)}
html.checking body{visibility:hidden}
body{margin:0;background:var(--bg);color:var(--ink);font:400 17px/1.6 var(--sans);-webkit-font-smoothing:antialiased}
img{max-width:100%}a{color:inherit}
.skip{position:absolute;left:-999px;top:8px;background:#fff;color:var(--ink);padding:8px 12px;border-radius:10px;z-index:20}.skip:focus{left:8px}
:focus-visible{outline:3px solid var(--sky);outline-offset:3px;border-radius:8px}
h1,h2,h3{font-family:var(--display);font-weight:700;margin:0;letter-spacing:-.03em}
.nav-bar{background:var(--navy);color:#fff}
.hero-bg{background:var(--navy);color:#fff;position:relative;overflow:hidden}
.hero-bg::before{content:"";position:absolute;inset:-20% -10% auto auto;width:70vw;height:70vw;max-width:900px;max-height:900px;background:radial-gradient(circle,color-mix(in srgb,var(--primary) 55%,transparent),transparent 62%);opacity:.55;pointer-events:none}
.hero-bg::after{content:"";position:absolute;left:-15%;bottom:-40%;width:55vw;height:55vw;max-width:700px;max-height:700px;background:radial-gradient(circle,color-mix(in srgb,var(--accent) 38%,transparent),transparent 65%);opacity:.5;pointer-events:none}
.hero-bg>*{position:relative;z-index:1}
.nav{display:flex;align-items:center;gap:24px;padding:18px clamp(16px,4vw,48px);max-width:1280px;margin:0 auto}
.nav nav{display:flex;gap:26px;margin-left:36px;font-size:15px;font-weight:500}.nav nav a{text-decoration:none;color:#cbd5e1}.nav nav a:hover{color:#fff}
.nav-actions{margin-left:auto;display:flex;align-items:center;gap:18px}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none}
.mark-text{font:700 23px/1 var(--display);letter-spacing:-.03em}.mark-dot{width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,var(--primary),var(--accent));box-shadow:0 6px 16px -6px var(--primary)}
.mark-img{height:28px;width:auto;display:block}
/* The uploaded wordmark is dark ink made for light pages; on the navy bar it is shown in white so it can be read. */
.nav-bar .mark-img{filter:brightness(0) invert(1)}.mark-icon{border-radius:8px}
.link{font-size:15px;font-weight:600;text-decoration:none;color:#e2e8f0}.link:hover{color:#fff;text-decoration:underline;text-underline-offset:4px}
.btn{display:inline-flex;align-items:center;justify-content:center;border-radius:14px;padding:12px 20px;font:700 15px/1 var(--sans);text-decoration:none;border:0;cursor:pointer;transition:transform .15s,background .15s,box-shadow .15s}
.btn:hover{transform:translateY(-1px)}.btn:active{transform:none}
.btn-ink{background:var(--primary);color:#fff;box-shadow:0 10px 24px -10px var(--primary)}.btn-ink:hover{background:var(--primary2)}
.btn-paper{background:#fff;color:var(--primary2)}.btn-paper:hover{background:#f0f9ff}
.btn-lg{padding:17px 28px;font-size:16px;border-radius:16px}.link-lg{font-size:16px}
main{overflow-x:clip}
.hero{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:clamp(32px,6vw,80px);align-items:center;max-width:1280px;margin:0 auto;padding:clamp(28px,5vw,64px) clamp(16px,4vw,48px) clamp(64px,8vw,108px)}
.eyebrow{display:inline-flex;align-items:center;gap:10px;font:600 12.5px/1 var(--sans);text-transform:uppercase;letter-spacing:.1em;color:#cbd5e1;margin:0 0 24px;padding:8px 14px;border-radius:999px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14)}
.pulse{width:8px;height:8px;border-radius:50%;background:var(--accent);animation:pulse 2.4s ease-out infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 60%,transparent)}80%,100%{box-shadow:0 0 0 10px transparent}}
.hero>*{min-width:0}
.hero h1{font-size:clamp(38px,5.2vw,72px);line-height:1.04;max-width:12.5em;color:#fff;text-wrap:balance}
.hero h1 span{display:block}.hero h1 em{display:block;font-style:normal;background:linear-gradient(90deg,var(--sky),var(--accent));-webkit-background-clip:text;background-clip:text;color:transparent;padding-bottom:.08em}
.lede{font-size:clamp(18px,1.6vw,21px);color:#cbd5e1;max-width:33em;margin:26px 0 0}
.cta-row{display:flex;flex-wrap:wrap;align-items:center;gap:16px 26px;margin-top:34px}
.fine{font-size:14px;color:#94a3b8;margin:18px 0 0}
.sheet-wrap{position:relative}
.sheet{position:relative;display:block;width:100%;height:auto;background:var(--card);border-radius:24px;box-shadow:0 40px 80px -30px rgba(2,132,199,.55),0 0 0 1px rgba(255,255,255,.08);animation:settle .8s cubic-bezier(.2,.7,.2,1) both}
@keyframes settle{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
.sheet-top{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid var(--line);padding-bottom:14px}
.sheet-biz{font:700 20px/1 var(--display)}.sheet-no{font:600 12px var(--sans);color:var(--primary);background:#e0f2fe;padding:5px 10px;border-radius:999px}
.sheet-meta{display:flex;gap:36px;padding:14px 0;font-size:14px;font-weight:500}.sheet-meta small{display:block;font:600 10.5px var(--sans);text-transform:uppercase;letter-spacing:.08em;color:#64748b;margin-bottom:2px}
.sheet table{width:100%;border-collapse:collapse;font-size:14.5px}
.sheet th{font:600 10.5px var(--sans);text-transform:uppercase;letter-spacing:.08em;color:#64748b;text-align:left;padding:8px 0;border-bottom:1px solid var(--line)}
.sheet th:nth-child(n+2),.sheet td:nth-child(n+2){text-align:right}
.sheet td{padding:11px 0;border-bottom:1px solid #f1f5f9;font-variant-numeric:tabular-nums}
.sheet tbody tr{animation:rise .5s calc(.35s + var(--i)*.14s) both}
@keyframes rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.sums{margin:14px 0 0 auto;max-width:250px;font-size:14.5px}.sums div{display:flex;justify-content:space-between;padding:4px 0;font-variant-numeric:tabular-nums}.sums dt,.sums dd{margin:0;color:var(--ink2)}
.grand{border-top:1px solid var(--line);margin-top:6px;padding-top:10px!important;font:700 20px/1.1 var(--display)}.grand dt,.grand dd{color:var(--ink)!important}
.stamp{position:absolute;left:30px;bottom:30px;border:3px solid var(--ok);color:var(--ok);font:700 34px/1 var(--display);letter-spacing:.08em;padding:6px 16px 4px;border-radius:12px;transform:rotate(-8deg);opacity:0;animation:slam .35s 1.35s cubic-bezier(.3,1.6,.5,1) forwards;background:rgba(255,255,255,.7)}
@keyframes slam{from{opacity:0;transform:rotate(-8deg) scale(1.8)}to{opacity:.95;transform:rotate(-8deg) scale(1)}}
.trail{list-style:none;margin:28px 0 0 18px;padding:0 0 0 22px;border-left:2px solid rgba(255,255,255,.18);font-size:14.5px;display:grid;gap:12px;position:relative;color:#e2e8f0}
.trail li{position:relative}.trail li::before{content:"";position:absolute;left:-29px;top:.5em;width:12px;height:12px;border-radius:50%;background:var(--navy);border:2px solid #64748b}
.trail li:last-child::before{background:var(--accent);border-color:var(--accent)}.trail b{font:600 12.5px var(--sans);margin-right:10px;color:#94a3b8}
.caption{font:400 12px var(--sans);color:#94a3b8;margin:16px 0 0 18px}
.rule{background:#fff;border-bottom:1px solid var(--line);display:flex;flex-wrap:wrap;align-items:center;gap:10px 36px;padding:18px clamp(16px,4vw,48px);justify-content:center}
.rule p{margin:0;font:600 12px var(--sans);text-transform:uppercase;letter-spacing:.1em;color:#64748b}
.rule ul{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.rule li{font:600 14px var(--sans);color:var(--primary2);background:#e0f2fe;border-radius:999px;padding:7px 14px}
.kicker{font:700 12.5px/1 var(--sans);text-transform:uppercase;letter-spacing:.1em;color:var(--primary);margin:0 0 16px}.kicker-light{color:var(--sky)}
.muted{color:var(--ink2)}
.who{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);gap:clamp(28px,6vw,88px);max-width:1280px;margin:0 auto;padding:clamp(64px,9vw,120px) clamp(16px,4vw,48px)}
.who h2,.beta h2{font-size:clamp(30px,4.2vw,52px);line-height:1.06}.who-head .muted{margin-top:18px;max-width:26em}
.who-head{align-self:start;position:sticky;top:28px}
.personas{display:grid;gap:12px}
.persona{background:var(--card);border:1px solid var(--line);border-radius:20px;box-shadow:0 1px 2px rgba(15,23,42,.04);transition:box-shadow .2s,border-color .2s}
.persona[open]{border-color:#bae6fd;box-shadow:0 18px 40px -26px rgba(2,132,199,.5)}
.persona summary{list-style:none;display:flex;align-items:center;gap:18px;padding:20px 22px;cursor:pointer}.persona summary::-webkit-details-marker{display:none}
.pn{font:700 13px var(--sans);color:var(--primary);background:#e0f2fe;border-radius:10px;width:34px;height:34px;display:grid;place-items:center;flex:none}.pt{flex:1;display:block}
.pname{display:block;font:700 clamp(18px,2vw,22px)/1.2 var(--display);letter-spacing:-.02em}.pline{display:block;font-size:14.5px;color:var(--ink2);margin-top:4px}
.plus{width:22px;height:22px;position:relative;flex:none}.plus::before,.plus::after{content:"";position:absolute;left:50%;top:50%;width:14px;height:2px;border-radius:2px;background:var(--primary);transform:translate(-50%,-50%);transition:transform .25s}.plus::after{transform:translate(-50%,-50%) rotate(90deg)}
.persona[open] .plus::after{transform:translate(-50%,-50%) rotate(0)}
.persona summary:hover .pname{color:var(--primary2)}
.pbody{padding:0 22px 24px 74px;display:grid;gap:18px}.pbody ul{margin:0;padding-left:1.1em;display:grid;gap:9px;max-width:36em;color:var(--ink2)}.pbody li::marker{color:var(--primary)}
.moment{margin:0;background:#f0f9ff;border-radius:14px;padding:14px 18px;max-width:36em;font:500 16px/1.5 var(--sans);color:#0c4a6e}
.moment span{display:block;font:700 11px var(--sans);text-transform:uppercase;letter-spacing:.1em;color:var(--primary);margin-bottom:6px}
.what{max-width:1280px;margin:0 auto;padding:0 clamp(16px,4vw,48px) clamp(64px,9vw,112px)}
.chapter{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(28px,6vw,88px);align-items:center;padding:clamp(32px,5vw,64px) 0;border-top:1px solid var(--line)}
.chapter.flip .ch-text{order:2}
.num{font:700 13px var(--sans);color:#fff;background:var(--primary);border-radius:10px;padding:6px 10px;display:inline-block;margin-bottom:16px}
.chapter h3{font-size:clamp(26px,3.2vw,42px);line-height:1.08;max-width:12em}.chapter p{color:var(--ink2);max-width:30em;margin:16px 0 0}
.ch-art{display:flex;justify-content:center;padding:clamp(20px,3vw,36px);border-radius:28px;background:linear-gradient(135deg,#e0f2fe,#ccfbf1)}
.status{list-style:none;margin:0;padding:0;width:min(100%,380px);background:var(--card);border-radius:18px;box-shadow:0 20px 40px -28px rgba(15,23,42,.45)}
.status li{display:flex;align-items:center;gap:14px;padding:15px 20px;border-bottom:1px solid #f1f5f9;font-weight:600;font-size:15px}.status li:last-child{border:0}
.status span{width:12px;height:12px;border-radius:50%;background:var(--ok);box-shadow:0 0 0 4px #d1fae5}.status em{margin-left:auto;font:500 12px var(--sans);font-style:normal;color:#64748b}
.ret,.req{width:min(100%,380px);background:var(--card);border-radius:18px;padding:22px;box-shadow:0 20px 40px -28px rgba(15,23,42,.45)}
.ret-h,.req-h{margin:0 0 14px!important;font:700 19px var(--display)!important;color:var(--ink)!important;display:flex;justify-content:space-between;align-items:baseline;max-width:none!important}.ret-h em{font:500 11px var(--sans);font-style:normal;color:#64748b}
.ret dl{margin:0}.ret dl div{display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #f1f5f9;font-variant-numeric:tabular-nums;font-size:15px}.ret dt,.ret dd{margin:0}.ret .grand{border-top:1px solid var(--line);border-bottom:0;margin-top:6px;font:700 19px var(--display);color:var(--primary2)}
.req-row{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #f1f5f9;font-size:15px}.req-row b{font-weight:700}.req-f{margin:14px 0 0!important;font:500 12px var(--sans)!important;color:#64748b!important}
.jr{width:min(100%,400px);border-collapse:separate;border-spacing:0;background:var(--card);border-radius:18px;overflow:hidden;font-size:14.5px;font-variant-numeric:tabular-nums;box-shadow:0 20px 40px -28px rgba(15,23,42,.45)}
.jr th,.jr td{padding:11px 14px;text-align:right;border-bottom:1px solid #f1f5f9}.jr th:first-child,.jr td:first-child{text-align:left}
.jr th{font:600 10.5px var(--sans);text-transform:uppercase;letter-spacing:.08em;color:#64748b;background:#f8fafc}.jr tfoot td{font-weight:700;border-top:1px solid var(--line);border-bottom:0;color:var(--ok)}
.also{border-top:1px solid var(--line);padding-top:40px}.also ul{display:flex;flex-wrap:wrap;gap:10px;list-style:none;margin:0;padding:0}
.also li{background:#fff;border:1px solid var(--line);border-radius:12px;padding:9px 16px;font-size:15px;font-weight:500;box-shadow:0 1px 2px rgba(15,23,42,.04)}
.beta{background:var(--navy);color:#fff;position:relative;overflow:hidden}
.beta::before{content:"";position:absolute;right:-10%;top:-40%;width:60vw;height:60vw;max-width:800px;max-height:800px;background:radial-gradient(circle,color-mix(in srgb,var(--primary) 50%,transparent),transparent 65%);opacity:.5;pointer-events:none}
.beta-in{position:relative;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.9fr);gap:0 clamp(32px,6vw,88px);align-items:start;max-width:1280px;margin:0 auto;padding:clamp(64px,9vw,112px) clamp(16px,4vw,48px)}
.beta-in>:not(.updates){grid-column:1}.beta h2{max-width:15em}.beta-p{font-size:19px;color:#cbd5e1;max-width:34em;margin:20px 0 0}
.link-light{color:#fff}
.updates{margin-top:0;padding:28px;border:1px solid rgba(255,255,255,.14);border-radius:24px;background:rgba(255,255,255,.06);backdrop-filter:blur(6px);grid-column:2;grid-row:1/span 6}
.u-h{font:700 26px var(--display);margin:0;letter-spacing:-.02em}.u-p{color:#cbd5e1;margin:8px 0 22px;max-width:36em;font-size:16px}
.u-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.u-name{grid-column:1/-1}
.updates label span{display:block;font:600 11.5px var(--sans);text-transform:uppercase;letter-spacing:.08em;color:#94a3b8;margin-bottom:6px}
.updates input[type=email],.updates input[type=text],.updates select{width:100%;background:rgba(15,23,42,.6);color:#fff;border:1px solid rgba(255,255,255,.18);border-radius:12px;padding:12px 14px;font:400 16px var(--sans)}
.updates select option{color:#0f172a}.updates input:focus,.updates select:focus{outline:none;border-color:var(--sky);box-shadow:0 0 0 3px color-mix(in srgb,var(--sky) 30%,transparent)}
.hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;opacity:0}
.u-consent{display:flex;gap:11px;align-items:flex-start;margin:20px 0 0;font-size:14.5px;color:#cbd5e1;cursor:pointer}.updates .u-consent span{all:unset;display:block}.u-consent input{margin-top:4px;accent-color:var(--accent);width:17px;height:17px}
.u-msg{min-height:24px;margin:14px 0 6px;font-size:15px}.u-msg.err{color:#fecaca}.u-msg.ok{color:#a7f3d0}
.foot{max-width:1280px;margin:0 auto;padding:44px clamp(16px,4vw,48px) 56px;display:grid;grid-template-columns:1fr auto;gap:24px 40px;align-items:start}
.foot .mark-text{color:var(--ink)}
.foot-brand p{margin:12px 0 0;color:var(--ink2);font-size:15px;max-width:26em}.foot-links{display:flex;flex-wrap:wrap;gap:8px 22px;justify-content:flex-end;font-size:15px;font-weight:500}.foot-links a{text-underline-offset:4px;color:var(--ink2)}
.foot-note{grid-column:1/-1;margin:0;font-size:13px;color:#64748b;border-top:1px solid var(--line);padding-top:20px}
.reveal{opacity:0;transform:translateY(22px);transition:opacity .7s cubic-bezier(.2,.7,.2,1),transform .7s cubic-bezier(.2,.7,.2,1)}.reveal.in{opacity:1;transform:none}
@media (max-width:900px){
 .nav nav{display:none}.nav-actions{gap:14px}
 .hero,.who,.chapter{grid-template-columns:1fr}.who-head{position:static}
 .chapter.flip .ch-text{order:0}
 .pbody{padding-left:22px}.u-grid{grid-template-columns:1fr}.beta-in{display:block}.updates{margin-top:48px}.foot{grid-template-columns:1fr}.foot-links{justify-content:flex-start}
 .stamp{font-size:24px;left:auto;right:14px;top:-16px;bottom:auto}
}
@media (max-width:420px){.nav-actions .link{display:none}.sheet{padding:22px 18px}.sheet-meta{gap:20px}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}.stamp{opacity:.95}.reveal{opacity:1;transform:none}html{scroll-behavior:auto}}
`;

// Small script: signed-in people go to the app; buttons carry the campaign tags through; counts; the updates form.
const JS = `
(function(){
  var html=document.documentElement,search=location.search;
  function show(){html.classList.remove('checking')}
  var done=false;function go(){if(done)return;done=true;show()}
  function toApp(){location.replace('/?app=1'+(search?'&'+search.slice(1):''))}
  // Firebase keeps a signed-in person in IndexedDB; if one is there, open the app instead.
  try{
    var req=indexedDB.open('firebaseLocalStorageDb');
    req.onerror=go;
    req.onsuccess=function(){
      try{
        var db=req.result;if(!db.objectStoreNames.contains('firebaseLocalStorage')){go();return}
        var all=db.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAllKeys();
        all.onsuccess=function(){var k=(all.result||[]).some(function(x){return String(x).indexOf('firebase:authUser:')===0});if(k&&!done){done=true;toApp()}else go()};
        all.onerror=go;
      }catch(e){go()}
    };
  }catch(e){go()}
  setTimeout(go,450);

  var qs=new URLSearchParams(search),tags=new URLSearchParams();
  ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'].forEach(function(k){if(qs.get(k))tags.set(k,qs.get(k))});
  function count(name,persona){try{var b=JSON.stringify({name:name,persona:persona});if(navigator.sendBeacon)navigator.sendBeacon('/api/public/landing/event',new Blob([b],{type:'application/json'}));else fetch('/api/public/landing/event',{method:'POST',headers:{'Content-Type':'application/json'},body:b,keepalive:true})}catch(e){}}
  try{if(!sessionStorage.getItem('fl_seen')){sessionStorage.setItem('fl_seen','1');count('view')}}catch(e){count('view')}

  document.querySelectorAll('a[data-cta]').forEach(function(a){
    var t=tags.toString();
    if(t){var u=new URL(a.getAttribute('href'),location.origin);tags.forEach(function(v,k){u.searchParams.set(k,v)});a.setAttribute('href',u.pathname+u.search)}
    a.addEventListener('click',function(){count(a.getAttribute('data-cta'))});
  });
  document.querySelectorAll('details.persona').forEach(function(d){d.addEventListener('toggle',function(){if(d.open)count('persona_open',d.getAttribute('data-id'))})});

  if('IntersectionObserver' in window){
    var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{rootMargin:'0px 0px -8% 0px'});
    document.querySelectorAll('.reveal').forEach(function(el){io.observe(el)});
  }else document.querySelectorAll('.reveal').forEach(function(el){el.classList.add('in')});

  var f=document.getElementById('updates');
  if(f){
    var msg=f.querySelector('.u-msg'),btn=f.querySelector('button'),sentOnce=false;
    f.addEventListener('submit',function(ev){
      ev.preventDefault();msg.className='u-msg';msg.textContent='';
      var d=new FormData(f);
      if(!f.email.value||!f.country.value||!f.consent.checked){msg.className='u-msg err';msg.textContent='Add your email, choose a country and tick the box so we can write to you.';return}
      btn.disabled=true;btn.textContent='Sending\\u2026';
      fetch('/api/public/updates/form').then(function(r){return r.json()}).then(function(form){
        var campaign=qs.get('utm_campaign')?{campaign:qs.get('utm_campaign').toLowerCase().replace(/[^a-z0-9_-]+/g,'').slice(0,80),source:(qs.get('utm_source')||'').toLowerCase().replace(/[^a-z0-9_-]+/g,'').slice(0,30)}:undefined;
        return fetch('/api/public/updates/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:d.get('name')||'',email:d.get('email'),country:d.get('country'),role:'',consent:true,formToken:form.token,website:d.get('website')||'',campaign:campaign})});
      }).then(function(r){return r.json().catch(function(){return{}}).then(function(b){if(!r.ok)throw new Error(b.error||'We could not sign you up. Please try again.');return b})})
      .then(function(){msg.className='u-msg ok';msg.textContent='Check your email. Press "Yes, keep me posted" in our message to confirm. It may land in spam.';f.reset();if(!sentOnce){sentOnce=true;count('updates_sent')}})
      .catch(function(e){msg.className='u-msg err';msg.textContent=e.message||'Something went wrong.'})
      .then(function(){btn.disabled=false;btn.textContent='Tell me when it opens'});
    });
    f.addEventListener('focusin',function once(){count('cta_updates');f.removeEventListener('focusin',once)});
  }
})();
`;

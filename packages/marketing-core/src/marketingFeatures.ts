// Marketing Brain: which features may be promoted, and which fit a campaign.
//
// docs/FEATURES.md stays the source of what exists. On top of it the admin keeps a curated layer (platform/marketing,
// `features`): for each done feature whether to promote it, the wording customers see, its audiences, tags and the
// smallest plan that includes it. A feature never reviewed gets a default from its own text (`classifyFeature`), so a
// new line in FEATURES.md is never promoted by accident: internal, admin-only and security items are held back.
//
// Only promoted features reach the brand kit and every prompt. Campaigns pick features by how well they fit the
// campaign (`pickFeatures`), never by their place in the list. Everything here is pure and shared with the browser.

import type { Audience } from './marketingBrain';

// ---------- Reading FEATURES.md ----------

export interface FeatureLine { area: string; raw: string; text: string }

const clean = (s: string) => s
  .replace(/\*\(\d+\.\d+(\.\d+)?[^)]*\)\*/g, '')      // version tags such as *(4.28.0)*
  .replace(/`([^`]*)`/g, '$1')
  .replace(/\*\*|__/g, '')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/\s*\((?:server|src|docs)\/[^)]*\)/g, '')  // file references
  .replace(/\s+/g, ' ')
  .trim();

/** Every done (✅) line of FEATURES.md in order, with the raw line (before cleaning, so paths and env vars can still be seen) and the cleaned text. */
export function featureLines(markdown: string): FeatureLine[] {
  const out: FeatureLine[] = [];
  let area = '';
  for (const line of markdown.split('\n')) {
    const h = line.match(/^#{2,3}\s+(.+)/);
    if (h) { area = clean(h[1]); continue; }
    const m = line.match(/^\s*-\s*✅\s*(.+)/);
    if (!m || !area) continue;
    const text = clean(m[1]);
    if (!text) continue;
    out.push({ area, raw: m[1], text: text.length > 280 ? `${text.slice(0, 277)}…` : text });
  }
  return out;
}

// ---------- Words and matching ----------

const STOP = new Set(('a an and are as at be but by can do for from get has have how i if in into is it its just like make more most my no not of on one or our out so that the their them then there these they this to up us use was we what when which who will with you your also any all each per via about after before over than too very yours ' +
  'know grow sell new made free app apps frilensa fiji fijian business businesses small').split(' '));

/** Lower-case words with a light stem: plurals only, so "invoices" and "invoice" meet. */
export function words(text: string): string[] {
  const out: string[] = [];
  for (const w of text.toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9]+/)) {
    if (w.length < 3 || STOP.has(w)) continue;
    out.push(w.length > 4 && /(ch|sh|x|ss)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
  }
  return out;
}

const jaccard = (a: Set<string>, b: Set<string>) => {
  if (!a.size || !b.size) return 0;
  let n = 0; for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
};
const normText = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The same feature worded a little differently: equal, one inside the other, or mostly the same words. */
export function sameText(a: string, b: string) {
  const x = normText(a), y = normText(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) >= 12 && (x.includes(y) || y.includes(x))) return true;
  return jaccard(new Set(words(a)), new Set(words(b))) >= 0.7;
}

/** A short stable id for a feature: its heading and its words, not its version tags, so a rewording in the same line keeps it. */
export function featureId(area: string, text: string) {
  const s = `${normText(area)}|${normText(text)}`;
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `f${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

// ---------- What is internal, and what is not for promoting ----------

/** Wording only developers use: file paths, env vars, routes, rules files, Admin screens. Customers never see these. */
export const INTERNAL_WORDING = [
  /\b(?:server|src|docs|tests|scripts)\/[\w./-]+/i,
  /\b[\w-]+\.(?:ts|tsx|mjs|cjs|jsx|json|md|rules|yaml|yml)\b/i,
  /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/,
  /(?:^|[\s(`])\/(?:api|mcp|oauth)\b[\w/.:-]*/i,
  /\bfirestore\b/i,
  /\b(?:Admin|Marketing|Analytics) (?:→|->)/,
  /\bAdmin (?:panel|screen|only)\b/i,
  /\b(?:Cloud (?:Run|Storage|Scheduler)|Secret Manager)\b/i
];
export const internalWording = (text: string): string | null => {
  for (const re of INTERNAL_WORDING) { const m = text.match(re); if (m) return m[0].trim(); }
  return null;
};

/** Topics that are not for customer marketing: sign-in methods, security controls, admin and developer access. Used for defaults only. */
export const UNMARKETABLE = [
  /\bsign[- ]?in\b|\bsign[- ]?up control\b|\blog ?(?:in|out)\b|\bauto-?logout\b|\binactivity\b|\binvite[- ](?:codes?|only)\b|\bpassword\b|\bemail verification\b/i,
  /\bAPI keys?\b|\bOAuth\b|\bMCP\b|\bpersonal keys?\b|\baccess tokens?\b|\bREST API\b/i,
  /\bAdmin\b/,
  /\bADMIN_EMAILS\b/
];
const unmarketable = (text: string) => UNMARKETABLE.some(re => re.test(text));

/** Areas of FEATURES.md that describe the platform and its settings rather than what customers do. Held back until reviewed. */
export const HELD_AREAS = /^(platform|settings)$/i;

export interface Classified { promote: boolean; reason: string }

/** The default for a feature nobody has reviewed yet, from its raw line. */
export function classifyFeature(area: string, raw: string): Classified {
  if (HELD_AREAS.test(area)) return { promote: false, reason: `Under "${area}" (platform and settings items are held back until reviewed)` };
  const internal = internalWording(raw);
  if (internal) return { promote: false, reason: `Uses developer wording ("${internal.slice(0, 40)}")` };
  if (unmarketable(raw)) return { promote: false, reason: 'About sign-in, security controls, admin or developer access' };
  return { promote: true, reason: '' };
}

/** Whether a piece of text (a release note, for one) is fit to show customers as a feature. */
export const marketable = (text: string) => !internalWording(text) && !unmarketable(text);

// ---------- Tags, and what a campaign's words say about them ----------

export const FEATURE_TAGS = ['local', 'payments', 'tax', 'receipts', 'clients', 'reports', 'setup'] as const;
export type FeatureTag = (typeof FEATURE_TAGS)[number];

/** Words that point at each tag, in a feature's text or a campaign's notes. */
const TAG_WORDS: Record<FeatureTag, RegExp> = {
  local: /\b(fiji|fijian|local|frcs|fnpf|m-?paisa|mycash|island|pacific|yaqona|kava|fjd)\b/i,
  payments: /\b(pay|pays|paid|payment|payments|pay now|paypal|card|m-?paisa|mycash|deposit|remittance|reminders?|overdue|unpaid|chasing)\b/i,
  tax: /\b(vat|tax|taxes|frcs|paye|fnpf|withholding|return|returns|provisional)\b/i,
  receipts: /\b(receipts?|expenses?|scan|ocr|camera|bills?|suppliers?)\b/i,
  clients: /\b(clients?|customers?|portal|quotes?|proposals?|bookings?)\b/i,
  reports: /\b(reports?|csv|exports?|accountants?|bookkeep\w*|profit|p&l|ledger|journal|statements?|books?)\b/i,
  setup: /\b(setup|set up|start|starter|onboarding|wizard|template|templates|first)\b/i
};
export function tagsFor(text: string): FeatureTag[] { return FEATURE_TAGS.filter(t => TAG_WORDS[t].test(text)); }
const cleanTags = (v: unknown): string[] => Array.isArray(v) ? [...new Set(v.filter((t): t is string => typeof t === 'string' && (FEATURE_TAGS as readonly string[]).includes(t)))] : [];

// ---------- What each plan needs (from the live plan flags and limits) ----------

export interface PlanNeed { feature?: string; limitNot1?: string }
const NEEDS: { re: RegExp; need: PlanNeed }[] = [
  { re: /workspace switcher|multiple (?:ventures|businesses)|several businesses/i, need: { limitNot1: 'maxBusinesses' } },
  { re: /client portal|portal access/i, need: { feature: 'allowClientPortal' } },
  { re: /recurring invoices?|retainers?/i, need: { feature: 'allowRecurringInvoices' } },
  { re: /multi-?currency|foreign currenc|\bFX\b/i, need: { feature: 'allowMultiCurrency' } },
  { re: /bank statement|reconcil/i, need: { feature: 'allowBankReconciliation' } },
  { re: /custom (?:tax )?rules/i, need: { feature: 'allowCustomTaxRules' } },
  { re: /brand designer|logo and brand colour|custom branding/i, need: { feature: 'allowCustomBranding' } },
  { re: /\bAI receipt|receipt OCR|\bOCR\b/i, need: { feature: 'allowAiReceiptOcr' } },
  { re: /assistant \(MCP\)|API access/i, need: { feature: 'allowApiWrites' } }
];
export function planNeed(text: string): PlanNeed | undefined { return NEEDS.find(n => n.re.test(text))?.need; }

export interface KitPlanLite { id: string; name: string; price: number; limits?: Record<string, number>; features?: Record<string, boolean> }
/** Plans from the cheapest up (a stable order for "this plan or higher"). */
export const plansByPrice = <P extends { price: number }>(plans: P[]) => plans.map((p, i) => ({ p, i })).sort((a, b) => a.p.price - b.p.price || a.i - b.i).map(x => x.p);
/** The cheapest plan that meets a need, or undefined when none is known to (nothing is then restricted). */
export function cheapestPlanFor(plans: KitPlanLite[], need?: PlanNeed): string | undefined {
  if (!need) return undefined;
  const ok = (p: KitPlanLite) => need.feature ? p.features?.[need.feature] === true : need.limitNot1 ? p.limits?.[need.limitNot1] !== undefined && p.limits[need.limitNot1] !== 1 : true;
  return plansByPrice(plans).find(ok)?.id;
}

// ---------- The admin's choices, and the list of features ----------

export interface FeatureReview {
  id: string;
  area: string;
  /** The feature's text when it was last saved, to find it again if FEATURES.md rewords it. */
  was: string;
  promote: boolean;
  /** Wording customers see. Empty: the text from FEATURES.md. */
  text?: string;
  audiences?: string[];
  tags?: string[];
  minPlan?: string;
}
export interface FeatureState {
  reviews: Record<string, FeatureReview>;
  /** Core features, most important first. They win ties. */
  core: string[];
  /** Every feature id that existed at the last save, so new ones can be highlighted. */
  seen: string[];
  reviewedAt?: string;
}
export const EMPTY_FEATURE_STATE: FeatureState = { reviews: {}, core: [], seen: [] };

/** Starting points for features the default rule gets wrong: customer features it holds back for mentioning a file or env var, and notices it promotes that are not for selling. They apply only until an admin reviews the feature. */
export const SEEDS: { match: RegExp; promote?: boolean; text?: string; tags?: FeatureTag[] }[] = [
  { match: /^Pay now on invoices/i, text: 'Pay now on invoices: clients pay by bank transfer, M-PAiSA or MyCash (you confirm the payment), or by card or PayPal through your own account, and the invoice is marked paid for you.', tags: ['payments', 'local'] },
  { match: /^Expense logging/i, text: 'Log expenses by hand or snap a receipt with your phone camera: the details are read for you and the receipt is kept safe.', tags: ['receipts', 'setup'] },
  { match: /^Email to clients/i, text: 'Email your documents to clients straight from Frilensa, with your own logo and colours, and see why if one can\'t be sent.', tags: ['clients', 'payments'] },
  { match: /^Shareable rate card/i, text: 'Share a printable rate card with your services, rates and quote terms, with a form for booking requests.', tags: ['clients', 'setup'] },
  { match: /^Hosted booking page/i, text: 'A booking page and a widget for your own website, so customers can send you booking requests.', tags: ['clients', 'setup'] },
  { match: /^Download everything/i, text: 'Download everything in your books any time, and hand a business over to another account in one step.', tags: ['reports'] },
  { match: /^Backup export\/import/i, text: 'Export a backup of everything in your books and restore it any time.', tags: ['reports'] },
  { match: /^Fiscal-invoice notice/i, promote: false },
  { match: /^Email transcript/i, promote: false }
];
const seedFor = (f: FeatureLine) => SEEDS.find(s => s.match.test(f.text));

export interface CatalogEntry {
  id: string;
  area: string;
  /** Text from FEATURES.md (cleaned). */
  source: string;
  /** What the default rule says, before any review. */
  fallback: Classified & { seeded: boolean };
  review?: FeatureReview;
  /** Added to FEATURES.md since the last review. */
  isNew: boolean;
  /** The choices in force: the review, or the default. */
  promote: boolean;
  text: string;
  tags: string[];
  audiences: string[];
  minPlan?: string;
}

export interface Catalog { entries: CatalogEntry[]; orphans: FeatureReview[] }

/** Joins FEATURES.md and the admin's choices. A choice follows its feature when the line is reworded (same heading, mostly the same words); the feature keeps its stored id, so campaigns that chose it still find it. Choices whose feature is gone are returned as `orphans`. */
export function buildCatalog(lines: FeatureLine[], state: FeatureState = EMPTY_FEATURE_STATE): Catalog {
  const ids = lines.map(l => featureId(l.area, l.text));
  const effective: (FeatureReview | undefined)[] = lines.map((_, i) => state.reviews[ids[i]]);
  const taken = new Set(effective.filter(Boolean).map(r => r!.id));
  // Reworded lines: pair the leftover choices with the leftover lines, best match first, one to one, same heading.
  const pairs: { i: number; r: FeatureReview; s: number }[] = [];
  lines.forEach((l, i) => {
    if (effective[i]) return;
    for (const r of Object.values(state.reviews)) {
      if (taken.has(r.id) || normText(r.area) !== normText(l.area)) continue;
      const s = jaccard(new Set(words(r.was)), new Set(words(l.text)));
      if (s >= 0.55) pairs.push({ i, r, s });
    }
  });
  for (const p of pairs.sort((a, b) => b.s - a.s)) {
    if (effective[p.i] || taken.has(p.r.id)) continue;
    effective[p.i] = p.r; taken.add(p.r.id);
  }
  const seen = new Set(state.seen);
  const reviewed = !!state.reviewedAt;
  const entries: CatalogEntry[] = lines.map((l, i) => {
    const review = effective[i];
    const id = review?.id || ids[i];
    const def = classifyFeature(l.area, l.raw);
    const seed = seedFor(l);
    const promote = seed ? seed.promote !== false : def.promote;
    const fallback = { promote, reason: seed ? (promote ? 'Promoted by default: a customer feature the developer-wording rule would hold back' : 'Held back by default: a notice, not something to sell') : def.reason, seeded: !!seed };
    const text = review ? (review.text || l.text) : (seed?.text || l.text);
    return {
      id, area: l.area, source: l.text, fallback, review,
      isNew: reviewed && !review && !seen.has(id),
      promote: review ? review.promote : promote,
      text,
      tags: review ? (review.tags?.length ? review.tags : tagsFor(`${l.text} ${text}`)) : [...new Set([...(seed?.tags || []), ...tagsFor(`${l.text} ${text}`)])],
      audiences: review?.audiences || [],
      minPlan: review?.minPlan
    };
  });
  const present = new Set(entries.map(e => e.id));
  return { entries, orphans: Object.values(state.reviews).filter(r => !present.has(r.id)) };
}

/** Cleans what the admin sent: known features only, safe wording, known tags, audiences and plans. Returns the state to store, or what is wrong. */
export function cleanFeatureState(raw: any, entries: CatalogEntry[], audiences: Pick<Audience, 'id'>[], planIds: string[], now: string): FeatureState | string {
  const byId = new Map(entries.map(e => [e.id, e]));
  const audienceIds = new Set(audiences.map(a => a.id));
  const reviews: Record<string, FeatureReview> = {};
  const list: any[] = Array.isArray(raw?.reviews) ? raw.reviews : Object.values(raw?.reviews || {});
  for (const r of list) {
    const e = byId.get(String(r?.id || ''));
    if (!e) continue;
    const text = typeof r.text === 'string' ? r.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 280) : '';
    const bad = text && internalWording(text);
    if (bad) return `The wording for "${e.source.slice(0, 50)}" has developer wording ("${bad.slice(0, 30)}"). Use plain words customers would use.`;
    reviews[e.id] = {
      id: e.id, area: e.area, was: e.source, promote: r.promote === true,
      ...(text && text !== e.source ? { text } : {}),
      ...(cleanTags(r.tags).length ? { tags: cleanTags(r.tags) } : {}),
      ...(Array.isArray(r.audiences) && r.audiences.some((a: unknown) => audienceIds.has(String(a))) ? { audiences: [...new Set<string>(r.audiences.map(String).filter((a: string) => audienceIds.has(a)))] } : {}),
      ...(typeof r.minPlan === 'string' && planIds.includes(r.minPlan) ? { minPlan: r.minPlan } : {})
    };
  }
  const core = [...new Set<string>((Array.isArray(raw?.core) ? raw.core : []).map(String).filter((id: string) => reviews[id]?.promote))].slice(0, 30);
  return { reviews, core, seen: entries.map(e => e.id), reviewedAt: now };
}

// ---------- Features in the kit ----------

/** A promoted feature as the brand kit carries it (customer wording). */
export interface KitFeature { id: string; area: string; text: string; audiences?: string[]; tags?: string[]; minPlan?: string; core?: number }

/** The promoted features in customer wording, with ids, tags, audiences and the smallest plan that includes each. */
export function kitFeatures(catalog: Catalog, state: FeatureState, plans: KitPlanLite[]): KitFeature[] {
  return catalog.entries.filter(e => e.promote).map(e => {
    const core = state.core.indexOf(e.id);
    const minPlan = e.minPlan || cheapestPlanFor(plans, planNeed(`${e.source} ${e.text}`));
    return {
      id: e.id, area: e.area, text: e.text,
      ...(e.audiences.length ? { audiences: e.audiences } : {}),
      ...(e.tags.length ? { tags: e.tags } : {}),
      ...(minPlan ? { minPlan } : {}),
      ...(core >= 0 ? { core } : {})
    };
  });
}
/** The same list grouped by area, as the kit's `features`. */
export function groupByArea(list: KitFeature[]): { area: string; items: string[] }[] {
  const out: { area: string; items: string[] }[] = [];
  for (const f of list) {
    let g = out.find(x => x.area === f.area);
    if (!g) out.push(g = { area: f.area, items: [] });
    g.items.push(f.text);
  }
  return out;
}

// ---------- Picking the features for a campaign ----------

export interface PickContext {
  name: string; notes?: string; focus?: string; offer?: string;
  audience?: Pick<Audience, 'id' | 'name' | 'who' | 'pain' | 'promise'>;
}

/** Idea notes carry a "Check:" line and a "Source" line with a link; neither says what the campaign is about. */
export const topicText = (notes = '') => notes.split('\n').filter(l => !/^(check|source)\b/i.test(l.trim())).join('\n').replace(/https?:\/\/\S+/g, ' ');

/** How well each feature fits the campaign: shared words (the name counts double), the audience, and tags the campaign's words point at. Deterministic. */
export function relevance(f: KitFeature, ctx: PickContext): number {
  const fw = new Set(words(`${f.text} ${f.area}`));
  const weigh = (text: string, w: number) => { let s = 0; for (const t of new Set(words(text))) if (fw.has(t)) s += w; return s; };
  const topic = `${ctx.name}\n${ctx.focus || ''}\n${topicText(ctx.notes)}\n${ctx.offer || ''}`;
  let score = weigh(ctx.name, 2) + weigh(ctx.focus || '', 2) + weigh(topicText(ctx.notes), 1.5) + weigh(ctx.offer || '', 1);
  for (const t of f.tags || []) if (TAG_WORDS[t as FeatureTag]?.test(topic)) score += 1.5;
  if (ctx.audience) {
    if (f.audiences?.includes(ctx.audience.id)) score += 4;
    score += Math.min(0.9, weigh(`${ctx.audience.name} ${ctx.audience.who} ${ctx.audience.pain} ${ctx.audience.promise}`, 0.4));
  }
  return score;
}

/** Which tags each angle likes. Proof has none: it leads with the kit's proof points. */
export const ANGLE_TAGS: Record<string, { tags: string[]; boost: number }> = {
  local: { tags: ['local', 'payments', 'tax'], boost: 2.5 },
  demo: { tags: ['receipts', 'payments', 'clients', 'reports', 'tax'], boost: 1.5 },
  howto: { tags: ['setup', 'receipts', 'reports'], boost: 2.5 },
  proof: { tags: ['reports', 'payments'], boost: 0.5 }
};

export interface Slot { date: string; angleId: string }

/** The feature for each post, in posting order. Posts draw from the features that fit the campaign (or from the ones the admin chose), never repeat one until the set is used, and never share a feature on one day. `allowed(slotIndex, feature)` lets the ask keep to features its plan includes. */
export function pickFeatures(pool: KitFeature[], ctx: PickContext, slots: Slot[], opts: { chosen?: string[]; allowed?: (i: number, f: KitFeature) => boolean } = {}): (KitFeature | undefined)[] {
  const chosen = opts.chosen?.length ? pool.filter(f => opts.chosen!.includes(f.id)) : [];
  const base = chosen.length ? chosen : pool;
  if (!base.length) return slots.map(() => undefined);
  const rank = new Map(pool.map((f, i) => [f.id, i]));
  const score = new Map(base.map(f => [f.id, relevance(f, ctx)]));
  // The set the campaign draws on: what really fits, so the list's order can't bring unrelated features back.
  const fit = chosen.length ? base : base.filter(f => (score.get(f.id) || 0) >= 1);
  const set = fit.length >= Math.min(3, base.length) ? fit : base;
  let used = new Set<string>();
  const byDay = new Map<string, Set<string>>();
  return slots.map((slot, i) => {
    const angle = ANGLE_TAGS[slot.angleId];
    const fitness = (f: KitFeature) => (score.get(f.id) || 0) + (angle && f.tags?.some(t => angle.tags.includes(t)) ? angle.boost : 0);
    const order = (a: KitFeature, b: KitFeature) => fitness(b) - fitness(a) || (a.core ?? 1e6) - (b.core ?? 1e6) || (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0);
    const day = byDay.get(slot.date) || new Set<string>();
    const ok = (f: KitFeature) => !opts.allowed || opts.allowed(i, f);
    let cands = set.filter(f => ok(f) && !used.has(f.id) && !day.has(f.id));
    if (!cands.length && set.every(f => used.has(f.id) || !ok(f))) { used = new Set(); cands = set.filter(f => ok(f) && !day.has(f.id)); }
    if (!cands.length) cands = set.filter(f => ok(f) && !day.has(f.id));
    if (!cands.length) cands = pool.filter(f => ok(f) && !day.has(f.id));
    const pick = cands.sort(order)[0] || set.find(ok) || pool.find(ok);
    if (pick) { used.add(pick.id); day.add(pick.id); byDay.set(slot.date, day); }
    return pick;
  });
}

/** Reads the stored `features` map defensively (it is server-only, but a hand edit or an old shape must never break the kit). */
export function storedFeatureState(raw: any): FeatureState {
  const reviews: Record<string, FeatureReview> = {};
  for (const r of Object.values<any>(raw?.reviews && typeof raw.reviews === 'object' ? raw.reviews : {})) {
    if (typeof r?.id !== 'string' || typeof r.area !== 'string' || typeof r.was !== 'string') continue;
    reviews[r.id] = {
      id: r.id, area: r.area, was: r.was, promote: r.promote === true,
      ...(typeof r.text === 'string' && r.text.trim() && !internalWording(r.text) ? { text: r.text.trim().slice(0, 280) } : {}),
      ...(cleanTags(r.tags).length ? { tags: cleanTags(r.tags) } : {}),
      ...(Array.isArray(r.audiences) ? { audiences: r.audiences.filter((a: unknown): a is string => typeof a === 'string').slice(0, 8) } : {}),
      ...(typeof r.minPlan === 'string' ? { minPlan: r.minPlan.slice(0, 40) } : {})
    };
  }
  return {
    reviews,
    core: Array.isArray(raw?.core) ? raw.core.filter((x: unknown): x is string => typeof x === 'string').slice(0, 30) : [],
    seen: Array.isArray(raw?.seen) ? raw.seen.filter((x: unknown): x is string => typeof x === 'string').slice(0, 500) : [],
    ...(typeof raw?.reviewedAt === 'string' ? { reviewedAt: raw.reviewedAt } : {})
  };
}

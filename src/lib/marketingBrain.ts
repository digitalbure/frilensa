// The Marketing Brain: everything needed to market an app, assembled from the app itself, and campaign plans
// with ready-to-use prompts for Claude and for image and video tools (Higgsfield, Adobe Express, Canva).
//
// The brand kit is built live from the app's own sources (branding, docs/FEATURES.md, CHANGELOG.md, plans, help
// articles and aggregate usage counts), so it never goes stale. Only features marked done (✅) are offered as
// claims. Proof points are platform totals only, never anything about a person or business.
// The kit's shape is shared by every app that uses the module (see docs/MARKETING_BRAIN.md).

import { logoGuide, logoFor, type KitAsset } from './marketingAssets';
import { playbookAsText, type Playbook } from './marketingPlaybook';
import {
  buildCatalog, featureId, featureLines, groupByArea, internalWording, kitFeatures, marketable, pickFeatures, plansByPrice, sameText, tagsFor,
  EMPTY_FEATURE_STATE, type FeatureState, type KitFeature, type KitPlanLite
} from './marketingFeatures';

export const KIT_VERSION = 1;

export type Channel = 'facebook' | 'instagram' | 'tiktok' | 'linkedin' | 'x';
export type Goal = 'signups' | 'launch' | 'feature' | 'release' | 'seasonal';

export interface Audience { id: string; name: string; who: string; pain: string; promise: string }

/** What the admin sets in Admin → Marketing → Brand kit. Everything else in the kit is read from the app. */
export interface MarketingProfile {
  voice: string;
  audiences: Audience[];
  wordsToUse: string[];
  wordsToAvoid: string[];
  hashtags: string[];
  visualStyle: string;
  languageNotes: string;
  /** Claims never to make, on top of the built-in rules. */
  extraRules: string[];
}

export interface BrandKit {
  kitVersion: number;
  generatedAt: string;
  app: { id: string; name: string; tagline: string; url: string; supportEmail: string };
  brand: { primaryColor: string; accentColor: string; logoUrl: string; iconUrl: string };
  profile: MarketingProfile;
  /** Promoted features only, in customer wording, by area. Features the admin holds back (internal, admin-only, security) are never here. */
  features: { area: string; items: string[] }[];
  /** The same promoted features with their ids, tags, audiences and smallest plan. Optional: kits from before features were curated leave it out. */
  featureIndex?: KitFeature[];
  /** Whether paid plans are switched on. Missing means an older kit: nothing is restricted. When false, nothing may advertise a paid plan. */
  billing?: { paidPlansOn: boolean };
  releases: { version: string; date: string; highlights: string[] }[];
  plans: { id: string; name: string; price: number; currency: string; description: string; highlights: string[]; limits?: Record<string, number>; features?: Record<string, boolean> }[];
  help: string[];
  /** Platform totals, rounded down ("1,000+"), safe to quote. Empty when too small to be worth quoting. */
  proof: { label: string; value: string }[];
  rules: string[];
  /** Public brand files (logos, icons, reveal videos marked public) with absolute addresses. Optional: kits from before
   *  assets existed, and apps with none, leave it out or empty. */
  assets?: KitAsset[];
}

export const CHANNELS: Record<Channel, { name: string; formats: { label: string; ratio: string }[]; perWeek: number; copyLimit: number }> = {
  facebook: { name: 'Facebook', formats: [{ label: 'Feed image', ratio: '4:5' }, { label: 'Reel', ratio: '9:16' }], perWeek: 3, copyLimit: 400 },
  instagram: { name: 'Instagram', formats: [{ label: 'Feed post', ratio: '4:5' }, { label: 'Reel', ratio: '9:16' }, { label: 'Carousel', ratio: '1:1' }], perWeek: 3, copyLimit: 300 },
  tiktok: { name: 'TikTok', formats: [{ label: 'Short video', ratio: '9:16' }], perWeek: 2, copyLimit: 150 },
  linkedin: { name: 'LinkedIn', formats: [{ label: 'Image post', ratio: '1.91:1' }, { label: 'Document carousel', ratio: '4:5' }], perWeek: 1, copyLimit: 700 },
  x: { name: 'X', formats: [{ label: 'Image post', ratio: '16:9' }], perWeek: 3, copyLimit: 260 }
};

export const GOALS: Record<Goal, string> = {
  signups: 'Get new sign-ups',
  launch: 'Launch the app',
  feature: 'Push one feature',
  release: 'Announce a new version',
  seasonal: 'Seasonal push (tax time, end of year…)'
};

// The order a campaign's posts take: start with the problem, show it working, prove it, then ask.
const ANGLES = [
  { id: 'problem', name: 'The problem', brief: 'Open with the everyday pain this audience feels, in their words. The app appears as the relief, not the hero.' },
  { id: 'demo', name: 'See it work', brief: 'Show one feature doing one job, start to finish, as a screen recording or a simple mock-up.' },
  { id: 'howto', name: 'Quick how-to', brief: 'A practical tip the audience can use today, even without the app, ending with how the app makes it easier.' },
  { id: 'local', name: 'Made for here', brief: 'Why it fits local business life: local tax rules, currencies, mobile money, island connectivity.' },
  { id: 'proof', name: 'Proof', brief: 'A real number from the proof points, or what a real feature saves. Never invent customers, quotes or numbers.' },
  { id: 'offer', name: 'The ask', brief: 'A clear invitation to start, using a real plan and price. One action, one link.' }
] as const;

export const DEFAULT_MARKETING_PROFILE: MarketingProfile = {
  voice: 'Friendly, plain and confident, like a capable local friend who sorts your paperwork. Short sentences. Practical, never salesy. Warm Pacific greetings (Bula, Vinaka) used naturally, not as decoration.',
  audiences: [
    { id: 'freelancers', name: 'Freelancers and creatives', who: 'Photographers, videographers, designers, consultants and tradespeople working for themselves in Fiji and the Pacific', pain: 'Chasing payments, messy invoices, and dreading VAT and tax time', promise: 'Professional quotes and invoices in minutes, paid faster, and books ready for tax' },
    { id: 'small-business', name: 'Small businesses', who: 'Owner-run businesses with a few staff', pain: 'Spreadsheets for everything, payroll and VAT done by hand, no clear view of who owes what', promise: 'Invoicing, bookkeeping, payroll and VAT in one place, made for Fiji' },
    { id: 'accountants', name: 'Accountants and bookkeepers', who: 'Accountants who look after several small clients', pain: 'Clients send shoeboxes of receipts and half-finished spreadsheets', promise: 'Clients keep clean books you can open directly, with reports ready to review' }
  ],
  wordsToUse: ['get paid', 'quotes', 'invoices', 'VAT', 'M-PAiSA', 'made for Fiji', 'in minutes'],
  wordsToAvoid: ['revolutionary', 'disrupt', 'synergy', 'guaranteed', 'FRCS approved', 'free forever'],
  hashtags: ['#Fiji', '#FijiBusiness', '#Freelance', '#SmallBusinessFiji'],
  visualStyle: 'Clean and bright, real Pacific settings (markets, studios, offices, beaches at work), real people at work on phones and laptops, the app on screen. Brand colours as accents, plenty of white space, no stock-photo clichés.',
  languageNotes: 'Write in English for Fiji and the Pacific. FJD amounts as "FJD 25". Dates as "3 December". Avoid Americanisms where a local word exists.',
  extraRules: []
};

const BUILT_IN_RULES = [
  'Only claim features listed in the brand kit. If it is not listed, do not mention it.',
  'Use only real prices and plans from the kit. No discounts, trials or "free" claims unless the kit lists them.',
  'Never invent customers, testimonials, reviews, ratings, quotes or statistics. Proof points must come from the kit, quoted as given.',
  'Never say the app is approved, certified or endorsed by any government body or bank (including FRCS) unless the kit says so.',
  'Do not use anyone\'s real name, face, business or data without permission.',
  'Follow each platform\'s ad rules, and Fiji\'s fair-trading rules on advertising: no misleading claims about price, savings or results.',
  'Every post needs a person to review and approve it before it is published.'
];

// ---------- Reading the app's own sources ----------

const clean = (s: string) => s
  .replace(/\*\(\d+\.\d+(\.\d+)?[^)]*\)\*/g, '')      // version tags such as *(4.28.0)*
  .replace(/`([^`]*)`/g, '$1')
  .replace(/\*\*|__/g, '')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/\s*\((?:server|src|docs)\/[^)]*\)/g, '')  // file references
  .replace(/\s+/g, ' ')
  .trim();

/** The done (✅) features in docs/FEATURES.md, by its ### headings. */
export function parseFeatures(markdown: string): { area: string; items: string[] }[] {
  const out: { area: string; items: string[] }[] = [];
  // Anything above the first heading is the page's key ("✅ works…"), not a feature.
  let area = '';
  for (const line of markdown.split('\n')) {
    const h = line.match(/^#{2,3}\s+(.+)/);
    if (h) { area = clean(h[1]); continue; }
    const m = line.match(/^\s*-\s*✅\s*(.+)/);
    if (!m || !area) continue;
    const text = clean(m[1]);
    if (!text) continue;
    let group = out.find(g => g.area === area);
    if (!group) out.push(group = { area, items: [] });
    group.items.push(text.length > 280 ? `${text.slice(0, 277)}…` : text);
  }
  return out.filter(g => g.items.length);
}

/** "1,000+" style: rounded down to two significant figures, and nothing under the floor (too small to boast about). */
export function roundForClaim(n: number, floor = 100) {
  if (!Number.isFinite(n) || n < floor) return '';
  const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return `${(Math.floor(n / p) * p).toLocaleString('en-US')}+`;
}

export interface KitSources {
  app: BrandKit['app'];
  brand: BrandKit['brand'];
  profile?: Partial<MarketingProfile> | null;
  featuresMarkdown: string;
  /** The admin's choices about which features to promote (platform/marketing, `features`). */
  featureState?: FeatureState;
  billing?: { paidPlansOn: boolean };
  releases: { version: string; date: string; sections: { heading: string; items: string[] }[] }[];
  plans: { id: string; name: string; price: number; description?: string; limits?: Record<string, number>; features?: Record<string, boolean> }[];
  currency: string;
  help: string[];
  assets?: KitAsset[];
  totals?: { workspaces?: number; documents?: number; activeMonth?: number };
  now?: string;
}

export function cleanProfile(raw: any): MarketingProfile {
  const d = DEFAULT_MARKETING_PROFILE;
  const str = (v: unknown, max: number, fallback: string) => typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback;
  const list = (v: unknown, fallback: string[], max = 30, len = 60) => Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, len)).slice(0, max) : fallback;
  const audiences = Array.isArray(raw?.audiences) ? raw.audiences.slice(0, 8).map((a: any, i: number) => ({
    id: String(a?.id || `audience-${i + 1}`).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40) || `audience-${i + 1}`,
    name: str(a?.name, 60, `Audience ${i + 1}`), who: str(a?.who, 300, ''), pain: str(a?.pain, 300, ''), promise: str(a?.promise, 300, '')
  })).filter((a: Audience) => a.name) : d.audiences;
  return {
    voice: str(raw?.voice, 800, d.voice),
    audiences: audiences.length ? audiences : d.audiences,
    wordsToUse: list(raw?.wordsToUse, d.wordsToUse),
    wordsToAvoid: list(raw?.wordsToAvoid, d.wordsToAvoid),
    hashtags: list(raw?.hashtags, d.hashtags, 20, 40).map(h => h.startsWith('#') ? h : `#${h}`),
    visualStyle: str(raw?.visualStyle, 800, d.visualStyle),
    languageNotes: str(raw?.languageNotes, 500, d.languageNotes),
    extraRules: list(raw?.extraRules, [], 20, 200)
  };
}

export function buildBrandKit(src: KitSources): BrandKit {
  const profile = cleanProfile(src.profile || {});
  const proof: BrandKit['proof'] = [];
  const add = (label: string, n?: number) => { const v = roundForClaim(n ?? 0); if (v) proof.push({ label, value: v }); };
  add('businesses and freelancers using it', src.totals?.workspaces);
  add('quotes, invoices and receipts made with it', src.totals?.documents);
  add('people active in the last 30 days', src.totals?.activeMonth);
  const state = src.featureState || EMPTY_FEATURE_STATE;
  const planLite: KitPlanLite[] = src.plans.map(p => ({ id: p.id, name: p.name, price: Number(p.price) || 0, limits: p.limits, features: p.features }));
  const promoted = kitFeatures(buildCatalog(featureLines(src.featuresMarkdown), state), state, planLite);
  const free = freePlanOf(planLite);
  return {
    kitVersion: KIT_VERSION,
    generatedAt: src.now || new Date().toISOString(),
    app: src.app,
    brand: src.brand,
    profile,
    features: groupByArea(promoted),
    featureIndex: promoted,
    ...(src.billing ? { billing: { paidPlansOn: src.billing.paidPlansOn === true } } : {}),
    releases: src.releases.slice(0, 6).map(r => ({
      version: r.version, date: r.date,
      highlights: r.sections.filter(s => /added|changed|fixed/i.test(s.heading)).flatMap(s => s.items).map(clean).slice(0, 6)
    })),
    plans: src.plans.map(p => ({
      id: p.id, name: p.name, price: Number(p.price) || 0, currency: src.currency, description: p.description || '',
      ...(p.limits ? { limits: p.limits } : {}), ...(p.features ? { features: p.features } : {}),
      highlights: [
        ...Object.entries(p.limits || {}).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k.replace(/^max/, '').replace(/([A-Z])/g, ' $1').trim().toLowerCase()}: ${v < 0 ? 'unlimited' : v}`),
        ...Object.entries(p.features || {}).filter(([, v]) => v === true).map(([k]) => k.replace(/^allow/, '').replace(/([A-Z])/g, ' $1').trim().toLowerCase())
      ].slice(0, 12)
    })),
    help: src.help.slice(0, 40),
    proof,
    rules: [...BUILT_IN_RULES, ...(src.billing?.paidPlansOn === false ? [`Paid plans are not on yet. Do not advertise paid plans, their prices or upgrades; the invitation to start is for ${free?.name || 'the free plan'}.`] : []), ...profile.extraRules],
    assets: src.assets || []
  };
}

// ---------- Campaigns ----------

export interface CampaignBrief {
  name: string;
  goal: Goal;
  audienceId: string;
  channels: Channel[];
  startDate: string;
  weeks: number;
  /** For goal "feature": the feature to push (text from the kit). */
  focus?: string;
  /** For goal "release": the version to announce. */
  releaseVersion?: string;
  /** A real offer, if there is one (e.g. "Pro free until 31 January" — only if true). */
  offer?: string;
  notes?: string;
  /** Ids of promoted features to show ("Features to show"). Posts draw only from these. Empty or unknown: features are picked by how well they fit the campaign. */
  features?: string[];
}

export interface PlannedPost {
  n: number;
  date: string;
  channel: Channel;
  format: { label: string; ratio: string };
  angle: string;
  angleBrief: string;
  feature: string;
  /** The plan the ask invites people to (an id from the kit), on ask posts only. */
  plan?: string;
  link: string;
  visualPrompt: string;
  videoPrompt?: string;
  /** A person changed this concept after it was planned. */
  edited?: boolean;
}

/** What a person changed on one planned post (its concept). Anything left out stays as planned. */
export interface ConceptEdit {
  date?: string; angle?: string; angleBrief?: string; feature?: string; visualPrompt?: string; videoPrompt?: string;
  editedAt?: string; editedBy?: string;
}
export const CONCEPT_FIELDS = ['date', 'angle', 'angleBrief', 'feature', 'visualPrompt', 'videoPrompt'] as const;
const CONCEPT_MAX: Record<(typeof CONCEPT_FIELDS)[number], number> = { date: 10, angle: 80, angleBrief: 400, feature: 300, visualPrompt: 3000, videoPrompt: 3000 };

/** Cleans the fields sent for a concept. Returns the edit, or what is wrong. Empty text is not allowed (use reset to go back to the plan). */
export function cleanConceptEdit(raw: any): ConceptEdit | string {
  const out: ConceptEdit = {};
  for (const k of CONCEPT_FIELDS) {
    if (raw?.[k] === undefined) continue;
    if (typeof raw[k] !== 'string') return `${k} must be text.`;
    const v = raw[k].replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, CONCEPT_MAX[k]);
    if (!v) return k === 'videoPrompt' ? 'Leave the video idea as it is, or write one.' : `The ${k === 'angleBrief' ? 'angle notes' : k === 'visualPrompt' ? 'visual prompt' : k} can't be empty.`;
    if (k === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return 'Choose a valid date.';
    out[k] = v;
  }
  return Object.keys(out).length ? out : 'Nothing to change.';
}

/** Whether a feature is something customers may be shown: a promoted feature, a release highlight, a proof point or the tagline. A kit without any features is not checked. */
export function isKnownFeature(kit: BrandKit, text: string) {
  if (!text.trim()) return true;
  const list = kitFeatureList(kit);
  if (!list.length) return true;
  return list.some(f => sameText(f.text, text)) || kit.releases.some(r => r.highlights.some(h => sameText(h, text))) || sameText(kit.app.tagline, text) || kit.proof.some(p => sameText(`${p.value} ${p.label}`, text));
}

const planMentioned = (text: string, name: string) => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text);

/** Problems with the plans a text names: a paid plan while paid plans are off, or a feature put on a plan that doesn't include it. `plan` is the plan the post is planned to invite people to. */
export function planFlags(kit: BrandKit, text: string, feature: string, plan?: string): string[] {
  const flags: string[] = [];
  const named = kit.plans.filter(p => planMentioned(text, p.name));
  const free = freePlanOf(kit.plans);
  if (kit.billing?.paidPlansOn === false) {
    for (const p of named.filter(x => x.price > 0)) flags.push(`Names the ${p.name} plan, but paid plans are not on yet.${free ? ` Use ${free.name}.` : ''}`);
  }
  const kf = kitFeatureList(kit).find(f => sameText(f.text, feature));
  if (kf?.minPlan) {
    const need = kit.plans.find(p => p.id === kf.minPlan);
    const on = [...named.map(p => p.id), ...(plan ? [plan] : [])];
    for (const id of new Set(on)) {
      const p = kit.plans.find(x => x.id === id);
      if (p && need && !planIncludes(kit, p.id, kf)) flags.push(`"${feature.slice(0, 60)}" needs ${need.name} or higher, but this puts it on ${p.name}.`);
    }
  }
  return flags;
}

/** The words in a concept a person (or Claude) wrote that break the kit's rules: avoided words, unknown numbers, guarantees, features that aren't promoted, developer wording and plans that don't fit. `post` is the planned post the concept belongs to. */
export function checkConcept(e: ConceptEdit, kit: BrandKit, offer?: string, post?: Pick<PlannedPost, 'feature' | 'plan'>): string[] {
  // Picture and video briefs are full of ratios, colours and timings that aren't claims.
  const text = [e.angle, e.angleBrief, e.feature, e.visualPrompt, e.videoPrompt].filter(Boolean).join('\n')
    .replace(/\b\d+:\d+\b/g, '').replace(/#[0-9a-f]{3,8}\b/gi, '').replace(/\b\d+(?:\s*[–-]\s*\d+)?\s*(?:seconds?|secs?|s|words?|fps)\b/gi, '');
  const flags = textFlags(text, kit, offer);
  const said = [e.angle, e.angleBrief, e.feature].filter(Boolean).join('\n');
  const internal = internalWording(said);
  if (internal) flags.push(`Uses developer wording ("${internal.slice(0, 40)}"). Customers never see file names, env vars, routes or Admin screens.`);
  if (e.feature && !isKnownFeature(kit, e.feature)) flags.push(`"${e.feature.slice(0, 70)}" isn't a promoted feature. Choose one from the list, or promote it in Brand kit → Features.`);
  flags.push(...planFlags(kit, said, e.feature || post?.feature || '', post?.plan));
  return flags;
}

export interface Campaign {
  slug: string;
  brief: CampaignBrief;
  audience: Audience;
  links: Record<string, string>;
  posts: PlannedPost[];
  /** Paste into Claude (with the kit) to write every post's copy and check it against the rules. */
  copyPrompt: string;
  /** For Claude with design or video tools connected (Higgsfield, Adobe Express, Canva): make the visuals. */
  creativePrompt: string;
}

export function campaignSlug(name: string, startDate: string) {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'campaign';
  return `${base}-${startDate.replace(/-/g, '').slice(2, 8)}`;
}

/** A link to the app that credits sign-ups to this campaign and channel. */
export function campaignLink(appUrl: string, slug: string, channel: string) {
  const u = new URL(appUrl);
  u.searchParams.set('utm_source', channel);
  u.searchParams.set('utm_medium', 'social');
  u.searchParams.set('utm_campaign', slug);
  return u.toString();
}

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};

export function checkBrief(b: Partial<CampaignBrief>, kit: BrandKit): string | null {
  if (!b.name || !b.name.trim()) return 'Give the campaign a name.';
  if (!b.goal || !(b.goal in GOALS)) return 'Choose a goal.';
  if (!kit.profile.audiences.some(a => a.id === b.audienceId)) return 'Choose an audience.';
  if (!b.channels?.length || b.channels.some(c => !(c in CHANNELS))) return 'Choose at least one channel.';
  if (!b.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(b.startDate)) return 'Choose a start date.';
  if (!b.weeks || b.weeks < 1 || b.weeks > 12) return 'A campaign runs 1 to 12 weeks.';
  if (b.goal === 'feature' && !b.focus) return 'Choose the feature to push.';
  if (b.goal === 'release' && !kit.releases.some(r => r.version === b.releaseVersion)) return 'Choose the version to announce.';
  return null;
}

const rgbName = (hex: string) => hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex.toUpperCase() : hex;

function visualPrompt(kit: BrandKit, post: Omit<PlannedPost, 'visualPrompt' | 'videoPrompt'>, audience: Audience) {
  const video = post.format.ratio === '9:16';
  return [
    `${video ? 'A short vertical video' : `A ${post.format.label.toLowerCase()} image`} (${post.format.ratio}) for ${kit.app.name}'s ${CHANNELS[post.channel].name}.`,
    `Idea: ${post.angle}. ${post.angleBrief}`,
    `Show: ${post.feature}`,
    `For: ${audience.who}.`,
    `Look: ${kit.profile.visualStyle}`,
    `Brand colours: primary ${rgbName(kit.brand.primaryColor)}, accent ${rgbName(kit.brand.accentColor)}. Use them as accents on a clean, light base.${kit.brand.logoUrl ? ` Logo: ${kit.brand.logoUrl} (small, in a corner).` : ''}`,
    video
      ? 'Structure: hook in the first 2 seconds, the moment of relief, the app doing the job, end card with the name and a short call to action. Captions on screen. 10–20 seconds.'
      : 'At most 7 words of headline text on the image, large and readable on a phone. Leave space for the logo.',
    'Do not show made-up numbers, fake reviews, real people\'s private data, or other brands\' logos. Any screen shown should look like the real app.'
  ].join('\n');
}

/** The free plan: the one with id "free", else the first that costs nothing. */
function freePlanOf<P extends { id: string; price: number }>(plans: P[]): P | undefined {
  return plans.find(p => p.id === 'free') ?? plansByPrice(plans).find(p => p.price === 0);
}

/** The promoted features of a kit with their ids. Kits from before features were curated carry the text only. */
export function kitFeatureList(kit: Pick<BrandKit, 'features' | 'featureIndex'>): KitFeature[] {
  return kit.featureIndex || kit.features.flatMap(g => g.items.map(text => ({ id: featureId(g.area, text), area: g.area, text, tags: tagsFor(text) })));
}

/** Whether a plan includes a feature (the feature's smallest plan or anything dearer). Unknown plans and features without a minimum are not restricted. */
export function planIncludes(kit: Pick<BrandKit, 'plans'>, planId: string, f: Pick<KitFeature, 'minPlan'>) {
  if (!f.minPlan) return true;
  const order = plansByPrice(kit.plans).map(p => p.id);
  const have = order.indexOf(planId), need = order.indexOf(f.minPlan);
  return have < 0 || need < 0 || have >= need;
}

/** The brief for the ask post: the plan it invites people to, and nothing about paid plans while they are off. */
function askBrief(kit: BrandKit, plan: BrandKit['plans'][number]) {
  return kit.billing?.paidPlansOn === false
    ? `A clear invitation to start on ${plan.name}. Do not mention paid plans or prices. One action, one link.`
    : `A clear invitation to start on ${plan.name}${plan.price ? ` (${plan.currency} ${plan.price} a month)` : ' (free)'}. Use only this plan and its real price. One action, one link.`;
}

const planLine = (kit: Pick<BrandKit, 'plans'> | undefined, p: Pick<PlannedPost, 'plan'>) => {
  const plan = kit?.plans.find(x => x.id === p.plan);
  return plan ? ` · Plan to invite them to: ${plan.name}` : '';
};

/** `opts.slug` keeps a saved campaign's links when it is renamed; `opts.edits` are the hand changes to its concepts (by post number). */
export function buildCampaign(kit: BrandKit, brief: CampaignBrief, opts: { slug?: string; edits?: Record<string, ConceptEdit> } = {}): Campaign {
  const problem = checkBrief(brief, kit);
  if (problem) throw new Error(problem);
  const audience = kit.profile.audiences.find(a => a.id === brief.audienceId)!;
  const slug = opts.slug || campaignSlug(brief.name, brief.startDate);
  const links = Object.fromEntries(brief.channels.map(c => [c, campaignLink(kit.app.url, slug, c)]));
  const release = kit.releases.find(r => r.version === brief.releaseVersion);
  const pool = kitFeatureList(kit);
  const free = freePlanOf(kit.plans);
  const freeOnly = kit.billing?.paidPlansOn === false && !!free;

  // The slots: each channel's posts spread evenly across each week, cycling the angles in order. They are sorted and
  // numbered before any feature is chosen, so a post's number (which edits and drafts hang on) never depends on features.
  const slots: { date: string; channel: Channel; format: { label: string; ratio: string }; angleId: string; angle: string; angleBrief: string; link: string }[] = [];
  for (const channel of brief.channels) {
    const spec = CHANNELS[channel];
    const per = spec.perWeek;
    for (let w = 0; w < brief.weeks; w++) {
      for (let i = 0; i < per; i++) {
        const k = w * per + i;
        const angle = ANGLES[k % ANGLES.length];
        slots.push({ date: addDays(brief.startDate, w * 7 + Math.floor((i * 7) / per)), channel, format: spec.formats[k % spec.formats.length], angleId: angle.id, angle: angle.name, angleBrief: angle.brief, link: links[channel] });
      }
    }
  }
  slots.sort((a, b) => a.date.localeCompare(b.date) || a.channel.localeCompare(b.channel));

  // The features: the one pushed, the release's customer-facing highlights, or the promoted features that fit this campaign.
  let picked: (KitFeature | undefined)[] = [];
  let texts: string[];
  if (brief.goal === 'feature' && brief.focus) texts = slots.map(() => brief.focus!);
  else if (brief.goal === 'release' && release) {
    const list = release.highlights.filter(marketable);
    texts = slots.map((_, i) => list.length ? list[i % list.length] : kit.app.tagline);
  } else {
    picked = pickFeatures(pool, { name: brief.name, notes: brief.notes, focus: brief.focus, offer: brief.offer, audience }, slots.map(sl => ({ date: sl.date, angleId: sl.angleId })), {
      chosen: brief.features,
      allowed: (i, f) => !(freeOnly && slots[i].angleId === 'offer') || planIncludes(kit, free!.id, f)
    });
    texts = picked.map(f => f?.text || kit.app.tagline);
  }

  const posts: PlannedPost[] = slots.map((sl, i) => {
    let planId: string | undefined;
    if (sl.angleId === 'offer') {
      const kf = picked[i] ?? pool.find(f => sameText(f.text, texts[i]));
      planId = freeOnly ? free!.id : kf?.minPlan || free?.id || plansByPrice(kit.plans)[0]?.id;
    }
    const plan = kit.plans.find(p => p.id === planId);
    const proof = kit.proof.length ? kit.proof[i % kit.proof.length] : undefined;
    const base = {
      n: i + 1, date: sl.date, channel: sl.channel, format: sl.format, angle: sl.angle,
      angleBrief: sl.angleId === 'offer' && plan ? askBrief(kit, plan) : sl.angleId === 'proof' && proof ? `${sl.angleBrief} Lead with this proof point: ${proof.value} ${proof.label}.` : sl.angleBrief,
      feature: texts[i], ...(plan ? { plan: plan.id } : {}), link: sl.link
    };
    return { ...base, visualPrompt: visualPrompt(kit, base, audience) };
  });
  // Hand changes: the concept fields first, the visual prompt rebuilt from them unless it was written by hand.
  for (const p of posts) {
    const e = opts.edits?.[String(p.n)];
    if (!e) continue;
    const { visualPrompt: vp, videoPrompt: vd, ...base } = e;
    for (const k of ['date', 'angle', 'angleBrief', 'feature'] as const) if (base[k]) p[k] = base[k]!;
    const { visualPrompt: _v, videoPrompt: _d, edited: _e, ...rest } = p;
    p.visualPrompt = vp || visualPrompt(kit, rest, audience);
    if (vd) p.videoPrompt = vd;
    p.edited = true;
  }

  const goalLine = brief.goal === 'release' && release ? `Announce version ${release.version} (${release.date}).`
    : brief.goal === 'feature' ? `Push this feature: ${brief.focus}.` : `${GOALS[brief.goal]}.`;
  const copyPrompt = [
    `You are the marketing lead for ${kit.app.name} (${kit.app.url}): ${kit.app.tagline}.`,
    `Write the copy for a ${brief.weeks}-week social media campaign called "${brief.name}". Goal: ${goalLine}`,
    '',
    `Audience: ${audience.name}: ${audience.who}. Their problem: ${audience.pain}. What ${kit.app.name} gives them: ${audience.promise}.`,
    `Voice: ${kit.profile.voice}`,
    `Language: ${kit.profile.languageNotes}`,
    `Words to use where natural: ${kit.profile.wordsToUse.join(', ')}. Never use: ${kit.profile.wordsToAvoid.join(', ')}.`,
    `Hashtags to choose from: ${kit.profile.hashtags.join(' ')}.`,
    brief.offer ? `Offer (true, approved): ${brief.offer}` : 'There is no special offer. Use the normal plans and prices only.',
    brief.notes ? `Notes from the team: ${brief.notes}` : '',
    '',
    'Rules (follow every one; if a post would break one, rewrite it):',
    ...kit.rules.map(r => `- ${r}`),
    '',
    'The posts to write (one each, in order). For each give: the hook (first line), the post copy within the channel limit, a call to action with the exact link given, 3–5 hashtags, and alt text for the visual:',
    ...posts.map(p => `${p.n}. ${p.date} · ${CHANNELS[p.channel].name} ${p.format.label} (${p.format.ratio}, up to ${CHANNELS[p.channel].copyLimit} characters) · Angle: ${p.angle} (${p.angleBrief}) · Feature: ${p.feature}${planLine(kit, p)} · Link: ${p.link}`),
    '',
    'Use the brand kit below as the only source of facts about the app.',
    'Finish with a short checklist confirming each rule was followed.'
  ].filter(l => l !== '').join('\n');

  const creativePrompt = [
    `Create the visuals for ${kit.app.name}'s "${brief.name}" campaign, one per post below, using the image and video tools you have (for example Higgsfield for video and images, Adobe Express or Canva for designed posts).`,
    `Keep every piece on brand: primary ${rgbName(kit.brand.primaryColor)}, accent ${rgbName(kit.brand.accentColor)}${kit.brand.logoUrl ? `, logo ${kit.brand.logoUrl}` : ''}. ${kit.profile.visualStyle}`,
    ...logoGuide(kit.assets),
    'Show me each draft before making the next, and never publish anything: a person approves every post.',
    '',
    ...posts.map(p => `--- Post ${p.n} (${p.date}, ${CHANNELS[p.channel].name}) ---\n${p.visualPrompt}`)
  ].join('\n');

  return { slug, brief, audience, links, posts, copyPrompt, creativePrompt };
}

/** The kit as text, to paste after a prompt. */
export function kitAsText(kit: BrandKit) {
  return [
    `# ${kit.app.name} brand kit (v${kit.kitVersion}, ${kit.generatedAt.slice(0, 10)})`,
    `${kit.app.tagline} · ${kit.app.url}`,
    '',
    '## Brand',
    `Primary colour ${kit.brand.primaryColor}, accent ${kit.brand.accentColor}${kit.brand.logoUrl ? `, logo ${kit.brand.logoUrl}` : ''}.`,
    `Voice: ${kit.profile.voice}`,
    `Look: ${kit.profile.visualStyle}`,
    '',
    '## Audiences',
    ...kit.profile.audiences.map(a => `- ${a.name}: ${a.who}. Problem: ${a.pain}. Promise: ${a.promise}.`),
    '',
    '## What it does (the only features to claim)',
    ...kit.features.flatMap(g => [`### ${g.area}`, ...g.items.map(i => `- ${i}`)]),
    '',
    '## Plans and prices',
    ...(kit.billing?.paidPlansOn === false ? kit.plans.filter(p => !p.price) : kit.plans).map(p => `- ${p.name}: ${p.price ? `${p.currency} ${p.price} a month` : 'free'}. ${p.description}${p.highlights.length ? ` (${p.highlights.join('; ')})` : ''}`),
    ...(kit.billing?.paidPlansOn === false ? ['- Paid plans are not on sale yet. Do not mention them, their prices or upgrades.'] : []),
    '',
    '## Recent releases',
    ...kit.releases.map(r => `- ${r.version} (${r.date}): ${r.highlights.join(' ')}`),
    '',
    '## Proof points (quote exactly as given)',
    ...(kit.proof.length ? kit.proof.map(p => `- ${p.value} ${p.label}`) : ['- None yet: do not quote any numbers.']),
    '',
    '## Rules',
    ...kit.rules.map(r => `- ${r}`),
    ...(kit.assets?.length ? ['', '## Brand files', ...logoGuide(kit.assets)] : [])
  ].join('\n');
}

// ---------- Stage 2: drafts written by Claude, checked, then approved by a person ----------
// The server asks Claude (server/marketing.ts) to write each planned post, at most DRAFT_BATCH at a time.
// Every draft is checked here, in code, against the kit and the rules; anything doubtful is flagged.
// A flagged post can only be approved once a person says they've checked it. Nothing is ever posted.

export const DRAFT_BATCH = 20;

export interface DraftPost {
  n: number;
  hook: string;
  copy: string;
  hashtags: string[];
  altText: string;
  status: 'draft' | 'approved' | 'rejected';
  flags: string[];
  /** Changed by a person after Claude wrote it. */
  edited: boolean;
  /** The feature this copy was written for, so a change of feature can say the copy is out of date. */
  feature?: string;
  updatedAt: string;
  approvedBy?: string;
  approvedAt?: string;
  /** Marked as posted by hand, when someone posted it themselves from the copied text. */
  postedAt?: string;
  postedBy?: string;
}

/** The JSON shape Claude must return (structured outputs). */
export const DRAFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['posts'],
  properties: {
    posts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['n', 'hook', 'copy', 'hashtags', 'altText'],
        properties: {
          n: { type: 'integer', description: 'The post number from the plan' },
          hook: { type: 'string', description: 'The first line, written to stop the scroll' },
          copy: { type: 'string', description: 'The whole post text including the hook, without the link and without hashtags' },
          hashtags: { type: 'array', items: { type: 'string' }, description: '3 to 5 hashtags' },
          altText: { type: 'string', description: 'A plain description of the visual, for people using screen readers' }
        }
      }
    }
  }
} as const;

/** The playbook, after the kit, as prompt lines. Empty without one. */
export function withPlaybook(playbook?: Playbook): string[] {
  const t = playbookAsText(playbook);
  return t ? ['', t] : [];
}

/** The stable part of the request (cached): who Claude is writing for, the rules, and the whole brand kit. */
export function draftSystemPrompt(kit: BrandKit, playbook?: Playbook) {
  return [
    `You write social media posts for ${kit.app.name} (${kit.app.url}), following its brand kit exactly.`,
    `Voice: ${kit.profile.voice}`,
    `Language: ${kit.profile.languageNotes}`,
    `Words to use where natural: ${kit.profile.wordsToUse.join(', ')}. Never use: ${kit.profile.wordsToAvoid.join(', ')}.`,
    '',
    'Rules. Follow every one; if a post would break one, write it differently:',
    ...kit.rules.map(r => `- ${r}`),
    '- Only use numbers that appear in the brand kit (prices, plan limits, proof points). Never estimate savings or results.',
    '- Do not put links or hashtags inside the copy; the link and hashtags are added separately.',
    '- Write for the channel: short and punchy on TikTok and X, a little fuller on Facebook, professional on LinkedIn.',
    '',
    'The brand kit is the only source of facts about the app:',
    '',
    kitAsText(kit),
    ...withPlaybook(playbook)
  ].join('\n');
}

/** The per-request part: the campaign and the posts to write now. */
export function draftUserPrompt(campaign: Campaign, ns: number[], note?: string, kit?: BrandKit) {
  const posts = campaign.posts.filter(p => ns.includes(p.n));
  const b = campaign.brief;
  return [
    `Campaign "${b.name}". Goal: ${GOALS[b.goal]}${b.goal === 'feature' && b.focus ? ` (${b.focus})` : ''}${b.goal === 'release' && b.releaseVersion ? ` (version ${b.releaseVersion})` : ''}.`,
    `Audience: ${campaign.audience.name}: ${campaign.audience.who}. Their problem: ${campaign.audience.pain}. What the app gives them: ${campaign.audience.promise}.`,
    b.offer ? `Offer (true, approved by the team): ${b.offer}` : 'There is no special offer: do not invent one.',
    b.notes ? `Notes from the team: ${b.notes}` : '',
    note ? `Change requested for this round: ${note}` : '',
    '',
    `Write these ${posts.length} posts. Return one entry per post, with its number:`,
    ...posts.map(p => `${p.n}. ${CHANNELS[p.channel].name} ${p.format.label} (${p.format.ratio}), up to ${CHANNELS[p.channel].copyLimit} characters of copy. Angle: ${p.angle}: ${p.angleBrief} Feature: ${p.feature}${planLine(kit, p)}`)
  ].filter(l => l !== '').join('\n');
}

const NUMBER_RE = /\d[\d,]*(?:\.\d+)?\+?%?/g;
const norm = (s: string) => s.replace(/[,+%]/g, '').replace(/\.0+$/, '');

/** What to check before approving a draft. Empty when nothing looks wrong. */
export function checkDraft(d: Pick<DraftPost, 'hook' | 'copy' | 'hashtags' | 'altText'>, p: PlannedPost, kit: BrandKit, offer?: string): string[] {
  const flags: string[] = [];
  const limit = CHANNELS[p.channel].copyLimit;
  if (!d.copy.trim()) flags.push('The copy is empty.');
  if (d.copy.length > limit) flags.push(`${d.copy.length} characters: longer than ${limit} for ${CHANNELS[p.channel].name}.`);
  const said = `${d.hook}\n${d.copy}`;
  flags.push(...textFlags(said, kit, offer));
  const internal = internalWording(said);
  if (internal) flags.push(`Uses developer wording ("${internal.slice(0, 40)}"). Customers never see file names, env vars, routes or Admin screens.`);
  if (!isKnownFeature(kit, p.feature)) flags.push(`This post is planned around "${p.feature.slice(0, 70)}", which isn't a promoted feature.`);
  flags.push(...planFlags(kit, said, p.feature, p.plan));
  if (d.hashtags.length > 8) flags.push('More than 8 hashtags.');
  return flags;
}

/** The checks that apply to any text we might publish or brief from: avoided words, claims, quotes, links, numbers not in the kit. */
export function textFlags(text: string, kit: BrandKit, offer?: string): string[] {
  const flags: string[] = [];
  for (const w of kit.profile.wordsToAvoid) if (w && new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)) flags.push(`Uses "${w}", which is on the avoid list.`);
  if (/\b(guarantee[ds]?|certified|endorsed|approved by|accredited)\b/i.test(text)) flags.push('Claims a guarantee, approval or endorsement. Check it is true and allowed.');
  if (/["“][^"”]{12,}["”]\s*(?:[-–—]|\bsays\b)/i.test(text)) flags.push('Looks like a quote from a person. Only use real, permitted quotes.');
  if (/https?:\/\/|www\./i.test(text)) flags.push('Has a link in the copy; the campaign link is added separately.');
  const known = new Set((`${kitAsText(kit)}\n${offer || ''}`.match(NUMBER_RE) || []).map(norm));
  const odd = [...new Set((text.match(NUMBER_RE) || []).filter(n => !known.has(norm(n)) && !(Number(norm(n)) <= 10 && !n.includes('%'))))];
  if (odd.length) flags.push(`Check ${odd.length === 1 ? 'this number' : 'these numbers'}: ${odd.join(', ')}. ${odd.length === 1 ? 'It isn\'t' : 'They aren\'t'} in the brand kit.`);
  return flags;
}

/** The JSON shape Claude returns when it improves one concept. */
export const CONCEPT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['angle', 'angleBrief', 'feature', 'visualPrompt', 'videoPrompt'],
  properties: {
    angle: { type: 'string', description: 'A short name for the idea, 2 to 6 words' },
    angleBrief: { type: 'string', description: 'One or two sentences on what the post says and why it lands with this audience' },
    feature: { type: 'string', description: 'The feature or fact from the brand kit the post is about, worded as in the kit' },
    visualPrompt: { type: 'string', description: 'The prompt for the picture or video, following the visual style' },
    videoPrompt: { type: 'string', description: 'For a 9:16 post, the shot-by-shot video idea; otherwise an empty string' }
  }
} as const;

export function conceptSystemPrompt(kit: BrandKit, playbook?: Playbook) {
  return [
    `You sharpen the planned ideas ("concepts") for ${kit.app.name}'s social posts, following its brand kit exactly. You do not write the post copy: you improve the idea, its angle, the feature it shows, and the brief for the picture or video.`,
    `Voice: ${kit.profile.voice}`,
    `Visual style: ${kit.profile.visualStyle}`,
    `Never use: ${kit.profile.wordsToAvoid.join(', ')}.`,
    '',
    'Rules. Follow every one:',
    ...kit.rules.map(r => `- ${r}`),
    '- Make it more specific and more useful to the audience, not longer. Keep what already works.',
    '- Only name features and numbers that are in the brand kit. Never invent results, quotes, customers or offers.',
    '',
    'The brand kit is the only source of facts about the app:',
    '',
    kitAsText(kit),
    ...withPlaybook(playbook)
  ].join('\n');
}

export function conceptUserPrompt(campaign: Campaign, p: PlannedPost, instruction?: string) {
  const b = campaign.brief;
  return [
    `Campaign "${b.name}". Goal: ${GOALS[b.goal]}. Audience: ${campaign.audience.name}: ${campaign.audience.who}. Their problem: ${campaign.audience.pain}.`,
    b.offer ? `Offer (true, approved): ${b.offer}` : 'There is no special offer: do not invent one.',
    b.notes ? `Notes from the team: ${b.notes}` : '',
    `The post: number ${p.n}, ${p.date}, ${CHANNELS[p.channel].name} ${p.format.label} (${p.format.ratio}).`,
    `Current angle: ${p.angle}. Notes: ${p.angleBrief}`,
    `Current feature: ${p.feature}`,
    `Current visual prompt:\n${p.visualPrompt}`,
    p.videoPrompt ? `Current video idea:\n${p.videoPrompt}` : '',
    instruction ? `The team asks: ${instruction}` : 'Improve this concept.',
    '',
    'Return the improved concept.'
  ].filter(l => l !== '').join('\n');
}

/** Cleans what Claude returned for one post. */
export function cleanDraft(raw: any, now: string): Omit<DraftPost, 'flags' | 'status' | 'edited'> | null {
  const n = Math.round(Number(raw?.n));
  if (!Number.isFinite(n) || n < 1) return null;
  const s = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : '';
  const tags = (Array.isArray(raw?.hashtags) ? raw.hashtags : []).map((h: unknown) => s(h, 40).replace(/\s+/g, '')).filter(Boolean).map((h: string) => h.startsWith('#') ? h : `#${h}`).slice(0, 10);
  return { n, hook: s(raw?.hook, 300), copy: s(raw?.copy, 3000), hashtags: [...new Set<string>(tags)], altText: s(raw?.altText, 500), updatedAt: now };
}

/** The finished post to paste into the channel: copy, the campaign link, hashtags. */
export function postText(d: Pick<DraftPost, 'copy' | 'hashtags'>, p: Pick<PlannedPost, 'link'>) {
  return [d.copy.trim(), p.link, d.hashtags.join(' ')].filter(Boolean).join('\n\n');
}

/** Whether a post's copy was written for an older idea: the concept was edited after it, or its feature has changed since (features are picked from the kit again each time a campaign opens). A draft that never recorded its feature is treated as old for campaigns that pick their own features, unless a hand edit set the feature. */
export function draftNeedsRewrite(draft: Pick<DraftPost, 'updatedAt' | 'feature'> | undefined, post: Pick<PlannedPost, 'feature'>, edit: Pick<ConceptEdit, 'editedAt' | 'feature'> | undefined, goal: Goal) {
  if (!draft) return false;
  if (edit?.editedAt && draft.updatedAt < edit.editedAt) return true;
  if (draft.feature !== undefined) return draft.feature !== post.feature;
  return goal !== 'feature' && goal !== 'release' && !edit?.feature;
}

/** The next batch of posts still without a draft (or, with `redo`, the given ones). */
export function nextDraftBatch(campaign: Campaign, drafts: DraftPost[], redo?: number[]) {
  if (redo?.length) return redo.filter(n => campaign.posts.some(p => p.n === n)).slice(0, DRAFT_BATCH);
  const done = new Set(drafts.map(d => d.n));
  return campaign.posts.map(p => p.n).filter(n => !done.has(n)).slice(0, DRAFT_BATCH);
}

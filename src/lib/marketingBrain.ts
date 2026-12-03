// The Marketing Brain: everything needed to market an app, assembled from the app itself, and campaign plans
// with ready-to-use prompts for Claude and for image and video tools (Higgsfield, Adobe Express, Canva).
//
// The brand kit is built live from the app's own sources (branding, docs/FEATURES.md, CHANGELOG.md, plans, help
// articles and aggregate usage counts), so it never goes stale. Only features marked done (✅) are offered as
// claims. Proof points are platform totals only, never anything about a person or business.
// The kit's shape is shared by every app that uses the module (see docs/MARKETING_BRAIN.md).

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
  /** Done features only, by area. */
  features: { area: string; items: string[] }[];
  releases: { version: string; date: string; highlights: string[] }[];
  plans: { id: string; name: string; price: number; currency: string; description: string; highlights: string[] }[];
  help: string[];
  /** Platform totals, rounded down ("1,000+"), safe to quote. Empty when too small to be worth quoting. */
  proof: { label: string; value: string }[];
  rules: string[];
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
  releases: { version: string; date: string; sections: { heading: string; items: string[] }[] }[];
  plans: { id: string; name: string; price: number; description?: string; limits?: Record<string, number>; features?: Record<string, boolean> }[];
  currency: string;
  help: string[];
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
  return {
    kitVersion: KIT_VERSION,
    generatedAt: src.now || new Date().toISOString(),
    app: src.app,
    brand: src.brand,
    profile,
    features: parseFeatures(src.featuresMarkdown),
    releases: src.releases.slice(0, 6).map(r => ({
      version: r.version, date: r.date,
      highlights: r.sections.filter(s => /added|changed|fixed/i.test(s.heading)).flatMap(s => s.items).map(clean).slice(0, 6)
    })),
    plans: src.plans.map(p => ({
      id: p.id, name: p.name, price: Number(p.price) || 0, currency: src.currency, description: p.description || '',
      highlights: [
        ...Object.entries(p.limits || {}).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k.replace(/^max/, '').replace(/([A-Z])/g, ' $1').trim().toLowerCase()}: ${v < 0 ? 'unlimited' : v}`),
        ...Object.entries(p.features || {}).filter(([, v]) => v === true).map(([k]) => k.replace(/^allow/, '').replace(/([A-Z])/g, ' $1').trim().toLowerCase())
      ].slice(0, 12)
    })),
    help: src.help.slice(0, 40),
    proof,
    rules: [...BUILT_IN_RULES, ...profile.extraRules]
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
}

export interface PlannedPost {
  n: number;
  date: string;
  channel: Channel;
  format: { label: string; ratio: string };
  angle: string;
  angleBrief: string;
  feature: string;
  link: string;
  visualPrompt: string;
  videoPrompt?: string;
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

export function buildCampaign(kit: BrandKit, brief: CampaignBrief): Campaign {
  const problem = checkBrief(brief, kit);
  if (problem) throw new Error(problem);
  const audience = kit.profile.audiences.find(a => a.id === brief.audienceId)!;
  const slug = campaignSlug(brief.name, brief.startDate);
  const links = Object.fromEntries(brief.channels.map(c => [c, campaignLink(kit.app.url, slug, c)]));
  const release = kit.releases.find(r => r.version === brief.releaseVersion);
  const pool = brief.goal === 'feature' && brief.focus ? [brief.focus]
    : brief.goal === 'release' && release ? release.highlights
    : kit.features.flatMap(g => g.items);
  const features = pool.length ? pool : [kit.app.tagline];

  // Spread each channel's posts evenly across each week, cycling the angles in order.
  const posts: PlannedPost[] = [];
  let n = 0;
  for (const channel of brief.channels) {
    const spec = CHANNELS[channel];
    const per = spec.perWeek;
    for (let w = 0; w < brief.weeks; w++) {
      for (let i = 0; i < per; i++) {
        const k = w * per + i;
        const angle = ANGLES[k % ANGLES.length];
        const format = spec.formats[k % spec.formats.length];
        const base = {
          n: 0, date: addDays(brief.startDate, w * 7 + Math.floor((i * 7) / per)), channel, format,
          angle: angle.name, angleBrief: angle.brief,
          feature: features[(k + brief.channels.indexOf(channel)) % features.length],
          link: links[channel]
        };
        posts.push({ ...base, visualPrompt: visualPrompt(kit, base, audience) });
      }
    }
  }
  posts.sort((a, b) => a.date.localeCompare(b.date) || a.channel.localeCompare(b.channel)).forEach(p => { p.n = ++n; });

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
    ...posts.map(p => `${p.n}. ${p.date} · ${CHANNELS[p.channel].name} ${p.format.label} (${p.format.ratio}, up to ${CHANNELS[p.channel].copyLimit} characters) · Angle: ${p.angle} (${p.angleBrief}) · Feature: ${p.feature} · Link: ${p.link}`),
    '',
    'Use the brand kit below as the only source of facts about the app.',
    'Finish with a short checklist confirming each rule was followed.'
  ].filter(l => l !== '').join('\n');

  const creativePrompt = [
    `Create the visuals for ${kit.app.name}'s "${brief.name}" campaign, one per post below, using the image and video tools you have (for example Higgsfield for video and images, Adobe Express or Canva for designed posts).`,
    `Keep every piece on brand: primary ${rgbName(kit.brand.primaryColor)}, accent ${rgbName(kit.brand.accentColor)}${kit.brand.logoUrl ? `, logo ${kit.brand.logoUrl}` : ''}. ${kit.profile.visualStyle}`,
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
    ...kit.plans.map(p => `- ${p.name}: ${p.price ? `${p.currency} ${p.price} a month` : 'free'}. ${p.description}${p.highlights.length ? ` (${p.highlights.join('; ')})` : ''}`),
    '',
    '## Recent releases',
    ...kit.releases.map(r => `- ${r.version} (${r.date}): ${r.highlights.join(' ')}`),
    '',
    '## Proof points (quote exactly as given)',
    ...(kit.proof.length ? kit.proof.map(p => `- ${p.value} ${p.label}`) : ['- None yet: do not quote any numbers.']),
    '',
    '## Rules',
    ...kit.rules.map(r => `- ${r}`)
  ].join('\n');
}

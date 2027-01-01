// Marketing Brain: ideas. The Brain "thinks" about what to say next (the calendar, the app's own features and
// releases, its audiences, rules and news that affect solo operators and small businesses) and suggests campaign
// ideas. A person decides: nothing is posted, and no campaign is made, without an admin choosing "Plan campaign".
// Everything Claude returns is checked here, in code, before it is shown: sources must be links the news search
// really found, regulation and tax claims without a source are flagged, sensitive topics are flagged.

import { CHANNELS, GOALS, kitAsText, kitFeatureList, withPlaybook, type BrandKit, type Channel, type Goal } from './marketingBrain';
import { sameText } from './marketingFeatures';
import type { Playbook } from './marketingPlaybook';

export const IDEA_TYPES = {
  season: 'Season or occasion',
  feature: 'App feature',
  experience: 'User experience',
  industry: 'Industry or service',
  compliance: 'Rules and compliance',
  trend: 'News or trend'
} as const;
export type IdeaType = keyof typeof IDEA_TYPES;

export const BOLDNESS = { safe: 'Safe', bold: 'Bold', outrageous: 'Out of the box' } as const;
export type Boldness = keyof typeof BOLDNESS;

export interface IdeaSource { title: string; url: string; date: string }

export interface Idea {
  id: string;
  createdAt: string;
  batch: string;
  title: string;
  type: IdeaType;
  boldness: Boldness;
  /** Why now, and why it fits the audience. */
  why: string;
  /** The line that would open the campaign. */
  hook: string;
  /** Three post ideas, in a sentence each. */
  postIdeas: string[];
  visualIdea: string;
  goal: Goal;
  audienceId: string;
  /** Ids of the promoted features the idea would show (matched to the kit when the idea was made). Ideas saved before this have none. */
  features?: string[];
  channels: Channel[];
  /** YYYY-MM-DD the campaign should start, if it is time-bound. */
  suggestedStart: string;
  weeks: number;
  source?: IdeaSource;
  /** What to check before using it (set in code, never by Claude). */
  flags: string[];
  /** Claude's own note on what could go wrong. */
  risk: string;
  status: 'new' | 'saved' | 'dismissed' | 'used';
  campaignSlug?: string;
  /** Whether current news was searched when this was made. */
  searched: boolean;
}

export interface IdeaSettings { autoSuggest: boolean; useNews: boolean; focus: string; lastAutoRun: string }
export const DEFAULT_IDEA_SETTINGS: IdeaSettings = { autoSuggest: false, useNews: true, focus: '', lastAutoRun: '' };

export function cleanIdeaSettings(raw: any): IdeaSettings {
  return {
    autoSuggest: raw?.autoSuggest === true,
    useNews: raw?.useNews !== false,
    focus: typeof raw?.focus === 'string' ? raw.focus.trim().slice(0, 300) : '',
    lastAutoRun: typeof raw?.lastAutoRun === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastAutoRun) ? raw.lastAutoRun : ''
  };
}

// ---------- The calendar ----------

export interface Occasion { date: string; name: string; note: string }

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const addDays = (date: string, n: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Easter Sunday (Gregorian), by the anonymous algorithm. */
export function easterSunday(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

/** The fourth Thursday of November (US Thanksgiving), so Black Friday is the day after. */
function blackFriday(year: number) {
  const first = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  return iso(year, 11, 1 + ((4 - first + 7) % 7) + 21 + 1);
}

/**
 * Dates worth a campaign in the next `days` days, for Fiji. Only dates that are fixed or can be worked out are
 * listed; moving festivals (Diwali, Eid, Hibiscus) and anything else Claude knows are left to its own judgement and
 * flagged for checking.
 */
export function upcomingOccasions(today: string, days = 120): Occasion[] {
  const end = addDays(today, days);
  const y = Number(today.slice(0, 4));
  const all: Occasion[] = [];
  for (const year of [y, y + 1]) {
    const easter = easterSunday(year);
    all.push(
      { date: iso(year, 1, 1), name: "New Year's Day", note: 'Fresh starts, goals, getting organised for the year.' },
      { date: iso(year, 2, 14), name: "Valentine's Day", note: 'Light-hearted; small businesses selling gifts.' },
      { date: iso(year, 3, 8), name: "International Women's Day", note: 'Women freelancers and business owners.' },
      { date: addDays(easter, -2), name: 'Good Friday', note: 'Public holiday long weekend: slow week for many businesses.' },
      { date: addDays(easter, 1), name: 'Easter Monday', note: 'Public holiday long weekend.' },
      { date: iso(year, 6, 27), name: 'Micro, Small and Medium-sized Enterprises Day (UN)', note: 'MSMEs: a natural day for the audience.' },
      { date: iso(year, 10, 10), name: 'Fiji Day', note: 'National day: pride in local business.' },
      { date: blackFriday(year), name: 'Black Friday', note: 'Offers everywhere: only join in with a real offer.' },
      { date: iso(year, 12, 25), name: 'Christmas Day', note: 'Holiday season; year-end invoicing and closing the books before the break.' },
      { date: iso(year, 12, 26), name: 'Boxing Day', note: 'Public holiday.' }
    );
  }
  const seasons: Occasion[] = [];
  const m = Number(today.slice(5, 7));
  if (m >= 11 || m <= 4) seasons.push({ date: today, name: 'Cyclone season (November to April)', note: 'Backing up records and keeping documents safe in the cloud; be careful and kind, never opportunistic.' });
  if (m === 12 || m <= 1) seasons.push({ date: today, name: 'Year-end', note: 'Chasing unpaid invoices and getting books ready for the new year.' });
  return [...all, ...seasons].filter(o => o.date >= today && o.date <= end).sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- Asking Claude ----------

export const IDEA_COUNT = 6;

export const IDEA_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ideas'],
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'type', 'boldness', 'why', 'hook', 'postIdeas', 'visualIdea', 'goal', 'audienceId', 'features', 'channels', 'suggestedStart', 'weeks', 'sourceTitle', 'sourceUrl', 'sourceDate', 'risk'],
        properties: {
          title: { type: 'string', description: 'A short campaign name' },
          type: { type: 'string', enum: Object.keys(IDEA_TYPES) },
          boldness: { type: 'string', enum: Object.keys(BOLDNESS) },
          why: { type: 'string', description: 'Why now and why it fits this audience, in two sentences; end with one clause saying why this audience and not another' },
          hook: { type: 'string', description: 'The line that would open the campaign' },
          postIdeas: { type: 'array', items: { type: 'string' }, description: 'Three post ideas, one sentence each' },
          visualIdea: { type: 'string', description: 'What the main picture or video would show' },
          goal: { type: 'string', enum: Object.keys(GOALS) },
          audienceId: { type: 'string', description: 'The id of the audience whose problem the idea is about, from the brand kit' },
          features: { type: 'array', items: { type: 'string' }, description: 'Up to 4 features from the brand kit that the campaign would show, worded exactly as the kit lists them. Empty if none fit. Never a feature that is not in the kit.' },
          channels: { type: 'array', items: { type: 'string', enum: Object.keys(CHANNELS) } },
          suggestedStart: { type: 'string', description: 'YYYY-MM-DD, or an empty string if it is not time-bound' },
          weeks: { type: 'integer', description: 'How many weeks the campaign should run, 1 to 8' },
          sourceTitle: { type: 'string', description: 'The headline of the news or rule behind the idea, or an empty string' },
          sourceUrl: { type: 'string', description: 'The exact link of a page you found, or an empty string. Never invent a link.' },
          sourceDate: { type: 'string', description: 'When it was published, or an empty string' },
          risk: { type: 'string', description: 'What could go wrong or what to check before using it' }
        }
      }
    }
  }
} as const;

const THEMES = [
  'The calendar: seasons, holidays and occasions coming up (the list below), including ones Fiji people care about that are not on it.',
  'Features of the app that are done (the kit) and what customers experience using them: real moments, not feature lists.',
  'Industry and service content for the audiences: what a photographer, consultant, contractor or shop owner needs this month.',
  'Rules, tax and compliance news that affects solo operators, freelancers and small businesses in Fiji and the Pacific. Only from sources you found; never from memory.',
  'News and trends of the moment (weather and climate such as El Niño and water supply, economy, platform changes, viral topics) and a useful, respectful way for a small-business app to join in.'
];

export function ideaSystemPrompt(kit: BrandKit, newsSearch: boolean, playbook?: Playbook) {
  return [
    `You are the marketing brain for ${kit.app.name} (${kit.app.url}). You suggest campaign ideas for its admin to choose from. You do not write final posts.`,
    `Voice: ${kit.profile.voice}`,
    `Language: ${kit.profile.languageNotes}`,
    '',
    'Think like a sharp, professional marketer who knows Fiji and the Pacific. Mix safe, bold and out-of-the-box ideas: the bold ones should be clever, useful or funny while staying kind and on brand. Never exploit a tragedy, a disaster, a death, politics, religion or anyone\'s hardship; for hard news (drought, cyclones, price rises) be helpful and calm, not opportunistic.',
    '',
    'Rules. Follow every one:',
    ...kit.rules.map(r => `- ${r}`),
    '- Only claim what the app does today (features in the brand kit). Never invent features, prices, numbers or results.',
    newsSearch
      ? '- You can search the web. Use it for the news, rules and trends themes. A source link must be a page your search actually returned; copy it exactly. If you found nothing reliable, leave the source empty and say what to check in "risk".'
      : '- You cannot search the web in this run. Do not state any news, date, rule or tax change as fact; for those themes give an idea to check and say so in "risk". Leave source fields empty.',
    '- Tax, VAT, payroll, licensing and regulation claims must come from a source you found, otherwise leave them out of the idea and say what to check.',
    '- Use only audience ids and channels from the brand kit.',
    '- Choose the audience whose problem the idea is about, not the first one in the list, and say why in one clause at the end of "why". If the idea is about a trade or group that is none of the kit\'s audiences (for example farmers or vendors), pick the closest and say so in "risk".',
    '- Name up to 4 features the campaign would show, exactly as the kit lists them. Choose the ones that do the job the idea talks about; never sign-in, security or admin features, and never a feature that is not in the kit.',
    '',
    'The brand kit is the only source of facts about the app:',
    '',
    kitAsText(kit),
    ...withPlaybook(playbook)
  ].join('\n');
}

export function ideaUserPrompt(opts: { today: string; occasions: Occasion[]; recentTitles: string[]; focus?: string; note?: string; count?: number }) {
  const n = opts.count ?? IDEA_COUNT;
  return [
    `Today is ${opts.today} (Fiji).`,
    '',
    'Coming up:',
    ...(opts.occasions.length ? opts.occasions.map(o => `- ${o.date} ${o.name}: ${o.note}`) : ['- Nothing fixed in the next few months.']),
    '',
    `Suggest ${n} campaign ideas, spread across these themes (at least one each where there is something real to say):`,
    ...THEMES.map((t, i) => `${i + 1}. ${t}`),
    opts.focus ? `\nThe admin wants extra attention on: ${opts.focus}` : '',
    opts.note ? `\nThe admin asks for this round: ${opts.note}` : '',
    opts.recentTitles.length ? `\nIdeas already suggested (do not repeat them or their angles):\n${opts.recentTitles.map(t => `- ${t}`).join('\n')}` : ''
  ].filter(l => l !== '').join('\n');
}

// ---------- Checking what comes back ----------

const SENSITIVE = /\b(el ni[nñ]o|water (?:supply|shortage)s?|dry spell|shortages?|death|died|dead|killed|funeral|tragedy|victims?|disaster|flood(?:s|ed|ing)?|drought|cyclone|election|politic\w*|coup|religio\w*|church|mosque|temple|racis\w*|lawsuit|scandal|fraud|arrest\w*)\b/i;
const CLAIM = /\b(vat|tax|fnpf|frcs|paye|payroll|regulation|law|act|licen[cs]e|compliance|penalt\w+|deadline|minimum wage)\b/i;
const GUARANTEE = /\b(guarantee[ds]?|certified|endorsed|approved by|accredited)\b/i;
const NUMBER_RE = /\d[\d,]*(?:\.\d+)?\+?%?/g;
const norm = (s: string) => s.replace(/[,+%]/g, '').replace(/\.0+$/, '');

export interface RawSearchResult { url: string; title?: string }

/** Makes a safe idea from what Claude returned, or null if it isn't usable. `found` is every link the search returned. */
export function cleanIdea(raw: any, kit: BrandKit, found: Set<string>, ctx: { id: string; now: string; batch: string; searched: boolean }): Idea | null {
  const s = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : '';
  const title = s(raw?.title, 120);
  const hook = s(raw?.hook, 300);
  const postIdeas: string[] = (Array.isArray(raw?.postIdeas) ? raw.postIdeas : []).map((p: unknown) => s(p, 300)).filter(Boolean).slice(0, 4);
  if (!title || !hook || postIdeas.length < 1) return null;
  const type: IdeaType = raw?.type in IDEA_TYPES ? raw.type : 'trend';
  const boldness: Boldness = raw?.boldness in BOLDNESS ? raw.boldness : 'safe';
  const goal: Goal = raw?.goal in GOALS ? raw.goal : 'signups';
  const audienceKnown = kit.profile.audiences.some(a => a.id === raw?.audienceId);
  const audienceId = audienceKnown ? raw.audienceId : (kit.profile.audiences[0]?.id || '');
  // Only features the kit promotes are kept; anything else Claude names is dropped.
  const promoted = kitFeatureList(kit);
  const features = [...new Set<string>((Array.isArray(raw?.features) ? raw.features : []).map((f: unknown) => promoted.find(k => typeof f === 'string' && sameText(k.text, f))?.id).filter((id: string | undefined): id is string => !!id))].slice(0, 4);
  const channels = [...new Set<Channel>((Array.isArray(raw?.channels) ? raw.channels : []).filter((c: string) => c in CHANNELS))];
  const start = /^\d{4}-\d{2}-\d{2}$/.test(s(raw?.suggestedStart, 10)) ? s(raw.suggestedStart, 10) : '';
  const weeks = Math.min(8, Math.max(1, Math.round(Number(raw?.weeks)) || 2));

  // A source counts only if its link is one the search returned.
  const url = s(raw?.sourceUrl, 500);
  const source: IdeaSource | undefined = url && /^https:\/\//.test(url) && found.has(url) ? { title: s(raw?.sourceTitle, 200) || url, url, date: s(raw?.sourceDate, 40) } : undefined;

  const idea: Idea = {
    id: ctx.id, createdAt: ctx.now, batch: ctx.batch, title, type, boldness, why: s(raw?.why, 600), hook, postIdeas, visualIdea: s(raw?.visualIdea, 400),
    goal, audienceId, features, channels: channels.length ? channels : ['facebook'], suggestedStart: start, weeks, ...(source ? { source } : {}),
    flags: [], risk: s(raw?.risk, 500), status: 'new', searched: ctx.searched
  };
  idea.flags = checkIdea(idea, kit, { claimedUrl: url, hadSource: !!source, audienceUnknown: !audienceKnown });
  return idea;
}

/** Trades and groups an idea can be about, and the words that show an audience is about them. The audience chosen must speak to the group the idea names. */
const GROUPS: { label: string; re: RegExp }[] = [
  { label: 'farmers and growers', re: /\b(kava|yaqona|farm\w*|growers?|cassava|dalo|copra|sugar ?cane|agricultur\w*)\b/i },
  { label: 'market vendors', re: /\b(market vendors?|vendors?|hawkers?|market stalls?)\b/i },
  { label: 'fishers', re: /\b(fishers?|fishermen|fishing)\b/i },
  { label: 'processors and exporters', re: /\b(exporters?|processors?|wholesalers?|manufactur\w*)\b/i },
  { label: 'drivers and carriers', re: /\b(taxi|taxis|bus drivers?|carriers?|truckers?|drivers?)\b/i },
  { label: 'tourism operators', re: /\b(tour operators?|resorts?|hotels?|dive shops?|tourism|homestays?)\b/i },
  { label: 'builders and trades', re: /\b(builders?|plumbers?|electricians?|carpenters?|tradespeople|tradies|contractors?)\b/i },
  { label: 'shops and retailers', re: /\b(retailers?|shop owners?|shopkeepers?|supermarkets?|grocery|boutiques?)\b/i },
  { label: 'cafés and restaurants', re: /\b(cafes?|cafés?|restaurants?|caterers?|bakeries|bakery)\b/i },
  { label: 'salons and beauty', re: /\b(salons?|barbers?|beauticians?|spas?)\b/i },
  { label: 'teachers and tutors', re: /\b(teachers?|tutors?)\b/i },
  { label: 'accountants and bookkeepers', re: /\b(accountants?|bookkeepers?)\b/i },
  { label: 'photographers and creatives', re: /\b(photograph\w*|videograph\w*|designers?|creatives?|artists?|musicians?)\b/i },
  { label: 'consultants and freelancers', re: /\b(consultants?|freelanc\w*)\b/i }
];

/** Flags when the idea is about a trade or group its audience doesn't speak to (for example farmers for "Freelancers and creatives"). Looks at the idea's title, why and hook, not its post ideas. */
export function audienceFlags(i: Pick<Idea, 'title' | 'why' | 'hook' | 'audienceId'>, kit: Pick<BrandKit, 'profile'>): string[] {
  const audience = kit.profile.audiences.find(a => a.id === i.audienceId);
  if (!audience) return ['Check the audience: it is not one of the audiences in the brand kit.'];
  const about = (a: { name: string; who: string; pain: string; promise: string }) => `${a.name} ${a.who} ${a.pain} ${a.promise}`;
  const said = [i.title, i.why, i.hook].join('\n');
  const flags: string[] = [];
  for (const g of GROUPS) {
    if (!g.re.test(said) || g.re.test(about(audience))) continue;
    const better = kit.profile.audiences.find(a => a.id !== audience.id && g.re.test(about(a)));
    flags.push(`Check the audience: the idea is about ${g.label}, but the audience is "${audience.name}".${better ? ` "${better.name}" may fit better.` : ' None of your audiences is about them: add one in Brand kit, or pick the closest.'}`);
  }
  return flags;
}

export function checkIdea(i: Idea, kit: BrandKit, extra: { claimedUrl?: string; hadSource?: boolean; audienceUnknown?: boolean } = {}): string[] {
  const flags: string[] = [];
  if (extra.audienceUnknown) flags.push('Check the audience: the one Claude chose is not in the brand kit, so the first audience was used.');
  else flags.push(...audienceFlags(i, kit));
  const text = [i.title, i.why, i.hook, i.visualIdea, ...i.postIdeas].join('\n');
  if (extra.claimedUrl && !extra.hadSource) flags.push('Its source link was not one the search found, so it was removed. Find the real source before using it.');
  if ((i.type === 'compliance' || i.type === 'trend' || CLAIM.test(text)) && !i.source) flags.push(i.type === 'compliance' || CLAIM.test(text) ? 'Mentions a rule, tax or deadline with no source. Check it with the official source (FRCS, FNPF, Ministry) before using it.' : 'Based on news but has no source. Check it is current and true.');
  if (SENSITIVE.test(text)) flags.push('Touches a sensitive topic (hardship, disaster, politics, religion or similar). Keep the tone helpful, never opportunistic.');
  if (GUARANTEE.test(text)) flags.push('Claims a guarantee, approval or endorsement. Check it is true and allowed.');
  if (i.boldness === 'outrageous') flags.push('Out-of-the-box idea: check it fits the brand and could not offend or mislead anyone.');
  const known = new Set((kitAsText(kit).match(NUMBER_RE) || []).map(norm));
  const odd = [...new Set((text.match(NUMBER_RE) || []).filter(n => !known.has(norm(n)) && !(Number(norm(n)) <= 10 && !n.includes('%')) && !/^(19|20)\d\d$/.test(norm(n))))];
  if (odd.length) flags.push(`Check ${odd.length === 1 ? 'this number' : 'these numbers'}: ${odd.join(', ')}. ${odd.length === 1 ? "It isn't" : "They aren't"} in the brand kit.`);
  if (!i.searched && (i.type === 'trend' || i.type === 'compliance')) flags.push('News was not searched for this idea, so nothing in it is confirmed current.');
  return flags;
}

/** The brief to prefill "New campaign" with, from an idea. */
export function briefFromIdea(i: Idea, kit: BrandKit, today: string) {
  const notes = [`Idea: ${i.title}. ${i.why}`, `Opening line: ${i.hook}`, `Post ideas: ${i.postIdeas.join(' | ')}`, i.visualIdea ? `Visual: ${i.visualIdea}` : '', i.source ? `Source (check before relying on it): ${i.source.title} ${i.source.url}` : '', i.risk ? `Check: ${i.risk}` : ''].filter(Boolean).join('\n').slice(0, 1000);
  const next = (() => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7)); return d.toISOString().slice(0, 10); })();
  return { name: i.title.slice(0, 80), goal: i.goal, audienceId: i.audienceId, channels: i.channels, startDate: i.suggestedStart && i.suggestedStart >= today ? i.suggestedStart : next, weeks: i.weeks, notes, ...(i.features?.length ? { features: i.features.filter(id => kitFeatureList(kit).some(f => f.id === id)) } : {}) };
}

/** Idea ids are stable per batch and position. */
export const ideaId = (batch: string, n: number) => `${batch}-${n + 1}`;
export const batchId = (now: Date) => now.toISOString().slice(0, 16).replace(/[-:T]/g, '');

// What Frilensa's AI calls use and cost (Admin → AI usage). Pure maths, no database, so it can be tested.
// Every AI call is turned into one AiEvent (tokens in and out, cached tokens, web searches), priced from a table the
// admin can edit, and added to a daily total. Prices are ESTIMATES from published list prices: they are the admin's
// to keep in line with the real bill, and a price change only affects calls made after it.

export type AiProvider = 'anthropic' | 'gemini' | 'openai';

export interface AiEvent {
  provider: AiProvider;
  model: string;
  /** What the call was for, e.g. "assistant", "receipt_ocr", "marketing_ideas". Names only, never content. */
  feature: string;
  /** Input tokens not served from a cache. */
  inTokens: number;
  outTokens: number;
  cacheRead: number;
  cacheWrite: number;
  /** Web searches the model ran. */
  searches: number;
  ok: boolean;
  ms: number;
}

/** US dollars per million tokens. */
export interface ModelPrice { in: number; out: number; cacheRead: number; cacheWrite: number }
export type PriceTable = Record<string, ModelPrice>;

/** Per 1,000 web searches (Anthropic's list price). */
export const SEARCH_PER_1000 = 10;

/** Matched by substring of the model id, most specific first. Estimates; edit them in Admin → AI usage. */
export const DEFAULT_PRICES: PriceTable = {
  opus: { in: 5, out: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  sonnet: { in: 3, out: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  haiku: { in: 1, out: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  // Image models bill each picture as output tokens (about 1,290 for one), so the output price is high.
  'flash-image': { in: 0.3, out: 30, cacheRead: 0.075, cacheWrite: 0 },
  // OpenAI (list prices, US$ per million tokens). The image models bill each picture as output tokens.
  luna: { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0 },
  terra: { in: 1, out: 5, cacheRead: 0.05, cacheWrite: 0 },
  sol: { in: 2, out: 10, cacheRead: 0.1, cacheWrite: 0 },
  astra: { in: 8, out: 40, cacheRead: 0.4, cacheWrite: 0 },
  flare: { in: 5, out: 30, cacheRead: 1.25, cacheWrite: 0 },
  sunburst: { in: 5, out: 30, cacheRead: 1.25, cacheWrite: 0 },
  'flash-lite': { in: 0.1, out: 0.4, cacheRead: 0.025, cacheWrite: 0 },
  flash: { in: 0.3, out: 2.5, cacheRead: 0.075, cacheWrite: 0 },
  pro: { in: 1.25, out: 10, cacheRead: 0.31, cacheWrite: 0 }
};
const ORDER = ['flash-image', 'flash-lite', 'flash', 'opus', 'sonnet', 'haiku', 'pro'];

/** The price row for a model id, or null when no row matches (its cost then counts as unpriced). */
export function priceFor(model: string, prices: PriceTable = DEFAULT_PRICES): { key: string; price: ModelPrice } | null {
  const m = model.toLowerCase();
  const keys = [...Object.keys(prices)].sort((a, b) => (ORDER.indexOf(a) === -1 ? 99 : ORDER.indexOf(a)) - (ORDER.indexOf(b) === -1 ? 99 : ORDER.indexOf(b)) || b.length - a.length);
  const key = keys.find(k => m.includes(k.toLowerCase()));
  return key ? { key, price: prices[key] } : null;
}

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };

/** Cost in millionths of a US dollar (an integer, so daily totals add up exactly). */
export function costMicro(e: Pick<AiEvent, 'model' | 'inTokens' | 'outTokens' | 'cacheRead' | 'cacheWrite' | 'searches'>, prices: PriceTable = DEFAULT_PRICES): number {
  const p = priceFor(e.model, prices)?.price;
  const tokens = p ? n(e.inTokens) * p.in + n(e.outTokens) * p.out + n(e.cacheRead) * p.cacheRead + n(e.cacheWrite) * p.cacheWrite : 0; // $/M tokens × tokens = micro-dollars
  return Math.round(tokens + n(e.searches) * SEARCH_PER_1000 * 1000);
}

export const dollars = (micro: number) => micro / 1_000_000;

/** Anthropic's usage block: input_tokens excludes cached tokens. */
export function fromAnthropicUsage(u: any): Pick<AiEvent, 'inTokens' | 'outTokens' | 'cacheRead' | 'cacheWrite' | 'searches'> {
  return { inTokens: n(u?.input_tokens), outTokens: n(u?.output_tokens), cacheRead: n(u?.cache_read_input_tokens), cacheWrite: n(u?.cache_creation_input_tokens), searches: n(u?.server_tool_use?.web_search_requests) };
}

/** OpenAI's usage block (chat and images): input_tokens or prompt_tokens include any cached tokens. */
export function fromOpenAiUsage(u: any): Pick<AiEvent, 'inTokens' | 'outTokens' | 'cacheRead' | 'cacheWrite' | 'searches'> {
  const cached = n(u?.prompt_tokens_details?.cached_tokens ?? u?.input_tokens_details?.cached_tokens);
  return { inTokens: Math.max(0, n(u?.prompt_tokens ?? u?.input_tokens) - cached), outTokens: n(u?.completion_tokens ?? u?.output_tokens), cacheRead: cached, cacheWrite: 0, searches: 0 };
}

/** Gemini's usageMetadata: the prompt count includes cached tokens, and thinking tokens are billed as output. */
export function fromGeminiUsage(u: any): Pick<AiEvent, 'inTokens' | 'outTokens' | 'cacheRead' | 'cacheWrite' | 'searches'> {
  const cached = n(u?.cachedContentTokenCount);
  return { inTokens: Math.max(0, n(u?.promptTokenCount) - cached), outTokens: n(u?.candidatesTokenCount) + n(u?.thoughtsTokenCount), cacheRead: cached, cacheWrite: 0, searches: 0 };
}

/** A key that is safe as a Firestore map key and in the UI. */
export const metricKey = (s: string) => String(s || 'unknown').toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 60) || 'unknown';

// ---------- Totals and reports ----------

export interface Tally { calls: number; errors: number; inTokens: number; outTokens: number; cacheRead: number; cacheWrite: number; searches: number; ms: number; costMicro: number }
export const emptyTally = (): Tally => ({ calls: 0, errors: 0, inTokens: 0, outTokens: 0, cacheRead: 0, cacheWrite: 0, searches: 0, ms: 0, costMicro: 0 });

export function addTally(a: Tally, b: Partial<Tally> | undefined): Tally {
  const o = emptyTally();
  (Object.keys(o) as (keyof Tally)[]).forEach(k => { o[k] = n(a[k]) + n(b?.[k]); });
  return o;
}

/** The tally for one event. */
export function tallyOf(e: AiEvent, prices: PriceTable = DEFAULT_PRICES): Tally {
  return { calls: 1, errors: e.ok ? 0 : 1, inTokens: n(e.inTokens), outTokens: n(e.outTokens), cacheRead: n(e.cacheRead), cacheWrite: n(e.cacheWrite), searches: n(e.searches), ms: n(e.ms), costMicro: costMicro(e, prices) };
}

export interface DayMeter extends Tally { date: string; models: Record<string, Partial<Tally>>; features: Record<string, Partial<Tally>> }

export interface MeterReport {
  days: { date: string; costMicro: number; calls: number; tokens: number; errors: number }[];
  total: Tally;
  byModel: ({ name: string } & Tally)[];
  byFeature: ({ name: string } & Tally)[];
  month: { month: string; costMicro: number; calls: number; projectedMicro: number; daysIn: number; daysInMonth: number };
}

const byCost = (a: Tally, b: Tally) => b.costMicro - a.costMicro || b.calls - a.calls;

/** Adds the stored daily totals up over the period shown, plus this month's spend and a straight-line projection. */
export function buildMeterReport(docs: DayMeter[], from: string, to: string, monthDocs: DayMeter[], today: string): MeterReport {
  const byDate = new Map(docs.map(d => [d.date, d]));
  const days: MeterReport['days'] = [];
  for (let d = from; d <= to; d = nextDay(d)) {
    const r = byDate.get(d);
    days.push({ date: d, costMicro: n(r?.costMicro), calls: n(r?.calls), tokens: n(r?.inTokens) + n(r?.outTokens) + n(r?.cacheRead) + n(r?.cacheWrite), errors: n(r?.errors) });
  }
  let total = emptyTally();
  const models = new Map<string, Tally>(), features = new Map<string, Tally>();
  for (const d of docs) {
    total = addTally(total, d);
    for (const [k, v] of Object.entries(d.models || {})) models.set(k, addTally(models.get(k) || emptyTally(), v));
    for (const [k, v] of Object.entries(d.features || {})) features.set(k, addTally(features.get(k) || emptyTally(), v));
  }
  const list = (m: Map<string, Tally>) => [...m.entries()].map(([name, t]) => ({ name, ...t })).sort(byCost);
  const month = today.slice(0, 7);
  const spent = monthDocs.reduce((s, d) => s + n(d.costMicro), 0);
  const calls = monthDocs.reduce((s, d) => s + n(d.calls), 0);
  const daysIn = Number(today.slice(8, 10));
  const daysInMonth = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
  return { days, total, byModel: list(models), byFeature: list(features), month: { month, costMicro: spent, calls, projectedMicro: daysIn > 0 ? Math.round(spent / daysIn * daysInMonth) : spent, daysIn, daysInMonth } };
}

function nextDay(date: string) { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }

// ---------- Per-person allowances, feature caps and model routing ----------
// Each person gets a monthly AI allowance (an estimate in US$, by plan) and each feature may have a monthly call cap.
// Past a share of the allowance, the assistant moves to a cheaper model; at 100% a person's AI calls stop until next
// month. These maths are pure; the server (server/aiMeter.ts) reads the person's month and enforces them.

export type AiPlan = 'free' | 'pro' | 'premium';
export const AI_PLANS: AiPlan[] = ['free', 'pro', 'premium'];

export interface AiLimits {
  /** Off = no per-person limits (the platform budget still applies). */
  enabled: boolean;
  /** US$ per person per month, by plan. 0 = no allowance, so that plan cannot use paid AI features. */
  allowanceUsd: Record<AiPlan, number>;
  /** Calls per person per month, by feature name. A feature with no entry has no cap of its own. */
  featureCaps: Record<string, number>;
  /** Share of the allowance (1 to 99) after which the assistant uses the cheaper model. 0 = never. */
  downshiftPercent: number;
}

export const DEFAULT_AI_LIMITS: AiLimits = {
  enabled: true,
  allowanceUsd: { free: 2, pro: 8, premium: 20 },
  featureCaps: { receipt_ocr: 100, bookkeeping_categorize: 200, suggest_category: 300, project_scope: 60 },
  downshiftPercent: 80
};

export function cleanLimits(raw: any): AiLimits {
  const d = DEFAULT_AI_LIMITS;
  const allowanceUsd = { ...d.allowanceUsd };
  for (const plan of AI_PLANS) {
    const v = Number(raw?.allowanceUsd?.[plan]);
    if (raw?.allowanceUsd?.[plan] !== undefined && Number.isFinite(v) && v >= 0 && v <= 10_000) allowanceUsd[plan] = Math.round(v * 100) / 100;
  }
  const featureCaps: Record<string, number> = {};
  const source = raw?.featureCaps && typeof raw.featureCaps === 'object' ? raw.featureCaps : d.featureCaps;
  for (const [k, v] of Object.entries(source)) {
    const key = metricKey(k), cap = Math.floor(Number(v));
    if (!Number.isFinite(cap) || cap <= 0 || cap > 1_000_000) continue; // 0 = no cap, so it is simply not stored
    featureCaps[key] = cap;
    if (Object.keys(featureCaps).length >= 40) break;
  }
  const dp = Math.round(Number(raw?.downshiftPercent));
  return {
    enabled: raw?.enabled !== false,
    allowanceUsd, featureCaps,
    downshiftPercent: raw?.downshiftPercent === undefined ? d.downshiftPercent : Number.isFinite(dp) && dp >= 1 && dp <= 99 ? dp : 0
  };
}

/** What a person has used this month: cost in micro-dollars and calls per feature. */
export interface PersonMonth { costMicro: number; features: Record<string, number> }

export type AllowanceCheck =
  | { ok: true; percent: number; downshift: boolean; allowanceUsd: number; usedUsd: number }
  | { ok: false; reason: 'allowance' | 'feature'; feature: string; cap: number; allowanceUsd: number; usedUsd: number };

export function checkAllowance(limits: AiLimits, plan: AiPlan, month: PersonMonth, feature: string): AllowanceCheck {
  const allowanceUsd = limits.allowanceUsd[plan] ?? 0, usedUsd = dollars(n(month.costMicro));
  if (!limits.enabled) return { ok: true, percent: 0, downshift: false, allowanceUsd, usedUsd };
  const key = metricKey(feature);
  const cap = limits.featureCaps[key] || 0;
  if (cap > 0 && n(month.features[key]) >= cap) return { ok: false, reason: 'feature', feature: key, cap, allowanceUsd, usedUsd };
  if (usedUsd >= allowanceUsd) return { ok: false, reason: 'allowance', feature: key, cap, allowanceUsd, usedUsd };
  const percent = Math.floor(usedUsd / allowanceUsd * 100);
  return { ok: true, percent, downshift: limits.downshiftPercent > 0 && percent >= limits.downshiftPercent, allowanceUsd, usedUsd };
}

/** The model a call should use: the cheaper one once the person is past the downshift point. */
export const pickModel = (wanted: string, cheaper: string, downshift: boolean) => downshift && cheaper ? cheaper : wanted;

/** For Gemini calls (a list of models tried in turn): the cheaper "lite" models first once the person is past the downshift point. */
export const routeModels = (models: string[], downshift: boolean) => downshift ? [...models].sort((a, b) => Number(/lite/i.test(b)) - Number(/lite/i.test(a))) : models;

/** The words a person sees when a limit stops an AI call. */
export function limitMessage(c: Extract<AllowanceCheck, { ok: false }>): string {
  return c.reason === 'feature'
    ? `You've used this month's ${c.cap} uses of this AI feature. It starts again at the start of next month.`
    : "You've used this month's AI allowance. It starts again at the start of next month.";
}

// ---------- Budget ----------

export interface AiSettings { monthlyBudgetUsd: number; pauseWhenOver: boolean; prices: PriceTable; alerted: { month: string; levels: number[] }; limits: AiLimits }
export const DEFAULT_AI_SETTINGS: AiSettings = { monthlyBudgetUsd: 0, pauseWhenOver: false, prices: {}, alerted: { month: '', levels: [] }, limits: DEFAULT_AI_LIMITS };

export function cleanAiSettings(raw: any): AiSettings {
  const prices: PriceTable = {};
  for (const [k, v] of Object.entries(raw?.prices || {})) {
    const key = metricKey(k).replace(/_/g, '-');
    const p = v as any;
    if (!key || typeof p !== 'object') continue;
    const num = (x: unknown) => { const y = Number(x); return Number.isFinite(y) && y >= 0 && y <= 1000 ? y : 0; };
    prices[key] = { in: num(p.in), out: num(p.out), cacheRead: num(p.cacheRead), cacheWrite: num(p.cacheWrite) };
    if (Object.keys(prices).length >= 20) break;
  }
  const budget = Number(raw?.monthlyBudgetUsd);
  const levels = Array.isArray(raw?.alerted?.levels) ? raw.alerted.levels.map(Number).filter((x: number) => [80, 100].includes(x)) : [];
  return {
    monthlyBudgetUsd: Number.isFinite(budget) && budget > 0 && budget <= 1_000_000 ? Math.round(budget * 100) / 100 : 0,
    pauseWhenOver: raw?.pauseWhenOver === true,
    prices,
    alerted: { month: /^\d{4}-\d{2}$/.test(String(raw?.alerted?.month || '')) ? raw.alerted.month : '', levels },
    limits: cleanLimits(raw?.limits)
  };
}

/** The prices in force: the defaults with the admin's own rows laid over them. */
export const effectivePrices = (s: Pick<AiSettings, 'prices'>): PriceTable => ({ ...DEFAULT_PRICES, ...s.prices });

/** Budget thresholds (80% and 100%) newly reached this month and not yet alerted. */
export function newAlertLevels(spentMicro: number, budgetUsd: number, alerted: { month: string; levels: number[] }, month: string): number[] {
  if (budgetUsd <= 0) return [];
  const done = alerted.month === month ? alerted.levels : [];
  const used = dollars(spentMicro) / budgetUsd * 100;
  return [80, 100].filter(l => used >= l && !done.includes(l));
}

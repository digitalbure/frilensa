// What Frilensa's AI calls use and cost (Admin → AI usage). Pure maths, no database, so it can be tested.
// Every AI call is turned into one AiEvent (tokens in and out, cached tokens, web searches), priced from a table the
// admin can edit, and added to a daily total. Prices are ESTIMATES from published list prices: they are the admin's
// to keep in line with the real bill, and a price change only affects calls made after it.

export type AiProvider = 'anthropic' | 'gemini';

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
  'flash-lite': { in: 0.1, out: 0.4, cacheRead: 0.025, cacheWrite: 0 },
  flash: { in: 0.3, out: 2.5, cacheRead: 0.075, cacheWrite: 0 },
  pro: { in: 1.25, out: 10, cacheRead: 0.31, cacheWrite: 0 }
};
const ORDER = ['flash-lite', 'flash', 'opus', 'sonnet', 'haiku', 'pro'];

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

// ---------- Budget ----------

export interface AiSettings { monthlyBudgetUsd: number; pauseWhenOver: boolean; prices: PriceTable; alerted: { month: string; levels: number[] } }
export const DEFAULT_AI_SETTINGS: AiSettings = { monthlyBudgetUsd: 0, pauseWhenOver: false, prices: {}, alerted: { month: '', levels: [] } };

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
    alerted: { month: /^\d{4}-\d{2}$/.test(String(raw?.alerted?.month || '')) ? raw.alerted.month : '', levels }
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

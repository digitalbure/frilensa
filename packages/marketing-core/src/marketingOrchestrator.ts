// The AI orchestrator: which provider makes which kind of thing (text, image, voice, video), what it may cost, and
// what gets recorded. Pure logic. It never calls a provider: the host does, through a `ProviderCall` it supplies, so
// keys, network and metering stay with the host (for Frilensa: `metered()` in server/aiMeter.ts).
//
// Rules the orchestrator enforces for every host:
// - A provider is used only if the admin switched it on, it is healthy, and it can make that kind of thing.
// - Every job has an estimated cost first; a job over the per-job cap, or one that would pass the monthly cap, is refused
//   before anything is called. Cost is in micro-dollars (1,000,000 = US$1) so sums stay exact.
// - Fallback only ever goes to another ENABLED provider of the same kind, never to a costlier one than the cap allows.
// - The audit entry records names and numbers only (kind, provider, model, cost, outcome), never the prompt or the result.
// - A person approves what is published. The orchestrator makes drafts; it has no way to publish.

export const KINDS = ['text', 'image', 'voice', 'video'] as const;
export type Kind = typeof KINDS[number];
export const KIND_NAMES: Record<Kind, string> = { text: 'Writing', image: 'Images', voice: 'Voice', video: 'Video' };

export interface ProviderSpec {
  /** Stable id, e.g. "claude", "openai", "google", "elevenlabs", "higgsfield", "seedance". */
  id: string;
  name: string;
  kinds: Kind[];
  /** Model ids per kind (a host fills these from its config; nothing here is hard-coded to a vendor's model names). */
  models: Partial<Record<Kind, string>>;
  /** Estimated cost in micro-dollars for one job of a kind. `units` is words, images, seconds of audio or video. */
  unitCostMicro: Partial<Record<Kind, number>>;
  /** Lower goes first when several can do the job. */
  priority?: number;
}

export interface ProviderSetting { enabled: boolean; healthy?: boolean }
export interface Caps { perJobMicro: number; monthMicro: number }
export const DEFAULT_CAPS: Caps = { perJobMicro: 2_000_000, monthMicro: 50_000_000 };

export interface Job { kind: Kind; units: number; /** Prefer this provider if it can do the job and is allowed. */ prefer?: string }

export interface Plan { ok: true; provider: string; model: string; estimateMicro: number; fallbacks: string[] }
export interface Refusal { ok: false; reason: 'no_provider' | 'too_costly' | 'over_month' | 'bad_job'; message: string }

export const estimateMicro = (spec: ProviderSpec, kind: Kind, units: number) => Math.ceil((spec.unitCostMicro[kind] ?? 0) * Math.max(0, units));

const dollars = (micro: number) => `US$${(micro / 1_000_000).toFixed(2)}`;

/** Chooses a provider for a job, or says why not. `spentMicro` is this month's spend so far. */
export function planJob(job: Job, specs: ProviderSpec[], settings: Record<string, ProviderSetting>, caps: Caps, spentMicro: number): Plan | Refusal {
  if (!KINDS.includes(job.kind) || !Number.isFinite(job.units) || job.units <= 0) return { ok: false, reason: 'bad_job', message: 'That job is not valid.' };
  const usable = specs
    .filter(s => s.kinds.includes(job.kind) && !!s.models[job.kind] && settings[s.id]?.enabled === true && settings[s.id]?.healthy !== false && s.unitCostMicro[job.kind] !== undefined)
    .sort((a, b) => (a.id === job.prefer ? -1 : b.id === job.prefer ? 1 : 0) || (a.priority ?? 100) - (b.priority ?? 100) || (a.unitCostMicro[job.kind]! - b.unitCostMicro[job.kind]!));
  if (!usable.length) return { ok: false, reason: 'no_provider', message: `No ${job.kind === 'image' ? 'picture' : KIND_NAMES[job.kind].toLowerCase()} provider is switched on.` };
  const within = usable.filter(s => estimateMicro(s, job.kind, job.units) <= caps.perJobMicro);
  if (!within.length) return { ok: false, reason: 'too_costly', message: `This would cost about ${dollars(estimateMicro(usable[0], job.kind, job.units))}, over the ${dollars(caps.perJobMicro)} limit for one job.` };
  const affordable = within.filter(s => spentMicro + estimateMicro(s, job.kind, job.units) <= caps.monthMicro);
  if (!affordable.length) return { ok: false, reason: 'over_month', message: `This would pass the ${dollars(caps.monthMicro)} monthly limit (${dollars(spentMicro)} used).` };
  const [first, ...rest] = affordable;
  return { ok: true, provider: first.id, model: first.models[job.kind]!, estimateMicro: estimateMicro(first, job.kind, job.units), fallbacks: rest.map(s => s.id) };
}

export interface AuditEntry { at: string; actor: string; kind: Kind; provider: string; model: string; units: number; estimateMicro: number; outcome: 'done' | 'failed' | 'refused'; note?: string }

/** A provider call the host supplies. It returns what was made (opaque to the orchestrator) and the real cost if known. */
export type ProviderCall<T> = (provider: string, model: string) => Promise<{ result: T; costMicro?: number }>;

/** Runs a job: plans it, calls the provider, falls back on failure, and returns the audit trail. Never throws for a refusal. */
export async function runJob<T>(job: Job, ctx: { specs: ProviderSpec[]; settings: Record<string, ProviderSetting>; caps: Caps; spentMicro: number; actor: string; now?: () => string }, call: ProviderCall<T>):
  Promise<{ ok: true; result: T; provider: string; costMicro: number; audit: AuditEntry[] } | { ok: false; message: string; audit: AuditEntry[] }> {
  const now = ctx.now || (() => new Date().toISOString());
  const audit: AuditEntry[] = [];
  const entry = (p: { provider: string; model: string; estimateMicro: number }, outcome: AuditEntry['outcome'], note?: string) =>
    audit.push({ at: now(), actor: ctx.actor, kind: job.kind, provider: p.provider, model: p.model, units: job.units, estimateMicro: p.estimateMicro, outcome, ...(note ? { note } : {}) });
  const plan = planJob(job, ctx.specs, ctx.settings, ctx.caps, ctx.spentMicro);
  if (plan.ok === false) { const no = plan as Refusal; entry({ provider: '', model: '', estimateMicro: 0 }, 'refused', no.reason); return { ok: false, message: no.message, audit }; }
  const yes = plan as Plan;
  const order = [yes.provider, ...yes.fallbacks];
  let spent = ctx.spentMicro;
  for (const id of order) {
    const spec = ctx.specs.find(s => s.id === id)!;
    const model = spec.models[job.kind]!, est = estimateMicro(spec, job.kind, job.units);
    if (est > ctx.caps.perJobMicro || spent + est > ctx.caps.monthMicro) continue;
    try {
      const out = await call(id, model);
      const cost = out.costMicro ?? est;
      entry({ provider: id, model, estimateMicro: est }, 'done');
      return { ok: true, result: out.result, provider: id, costMicro: cost, audit };
    } catch (err: any) {
      entry({ provider: id, model, estimateMicro: est }, 'failed', String(err?.message || 'failed').replace(/\s+/g, ' ').slice(0, 120));
      spent += 0; // a failed call is not billed by the orchestrator; the host records any real charge
    }
  }
  return { ok: false, message: 'Every switched-on provider failed. Try again shortly.', audit };
}

/** What the admin screen shows: each provider, what it can do, and whether it is usable right now. */
export function providerOverview(specs: ProviderSpec[], settings: Record<string, ProviderSetting>) {
  return specs.map(s => ({ id: s.id, name: s.name, kinds: s.kinds, enabled: settings[s.id]?.enabled === true, healthy: settings[s.id]?.healthy !== false,
    ready: s.kinds.filter(k => !!s.models[k] && s.unitCostMicro[k] !== undefined) }));
}

/** Cleans settings that came from a request: only known providers, only booleans. */
export function cleanProviderSettings(input: unknown, specs: ProviderSpec[]): Record<string, ProviderSetting> {
  const out: Record<string, ProviderSetting> = {};
  const raw = input && typeof input === 'object' ? input as Record<string, any> : {};
  for (const s of specs) out[s.id] = { enabled: raw[s.id]?.enabled === true };
  return out;
}

export function cleanCaps(input: unknown, fallback: Caps = DEFAULT_CAPS): Caps {
  const raw = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const n = (v: unknown, d: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), max) : d;
  const perJobMicro = n(raw.perJobMicro, fallback.perJobMicro, 100_000_000);
  return { perJobMicro, monthMicro: Math.max(perJobMicro, n(raw.monthMicro, fallback.monthMicro, 10_000_000_000)) };
}

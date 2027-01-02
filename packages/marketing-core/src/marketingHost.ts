import type { BrandKit } from './marketingBrain';

// The contract between the Marketing Brain and the app it is plugged into (its "host"). The Brain never reads a host's
// database, sign-in or settings itself: a host answers these four questions and the Brain does the same work on any
// platform. Frilensa's implementation is server/marketingHost.ts; a second platform writes its own.
//
// 1. Kit:      what is true about the product right now (name, tone, features, plans, releases, proof).
// 2. Results:  what a campaign has brought in (conversions), from the host's own events.
// 3. Store:    where the Brain keeps its records (campaigns, folders, drafts) in the host's storage.
// 4. Channels: how an approved post is sent to a channel the host has connected.
//
// Rules every host must keep (the Brain assumes them; hostProblems() checks what it can):
// - The kit holds only what may be said in public. Proof points are totals, never a person's or business's data.
// - Results are counts by campaign and channel only. No personal data crosses this line.
// - Store keys are plain ids; a host may prefix them per tenant, but the Brain never sees another tenant's records.
// - A channel sends only what a person approved, exactly as approved, and reports failure instead of retrying silently.

export interface HostIdentity {
  /** A short, stable id for the platform ("frilensa", "packer_tools"). Used in links and the kit. */
  id: string;
  /** Who is acting, for the audit trail (an email or id). Never used for access decisions: the host does those. */
  actor: string;
}

export interface CampaignResults { total: number; byChannel: Record<string, number> }

export interface StoredRecord { id: string; [field: string]: unknown }

export interface HostStore {
  get(kind: StoreKind, id: string): Promise<StoredRecord | null>;
  list(kind: StoreKind, limit?: number): Promise<StoredRecord[]>;
  put(kind: StoreKind, record: StoredRecord): Promise<void>;
  remove(kind: StoreKind, id: string): Promise<void>;
}
export const STORE_KINDS = ['campaigns', 'folders', 'drafts', 'ideas', 'schedule'] as const;
export type StoreKind = typeof STORE_KINDS[number];

export interface OutgoingPost {
  channel: string;
  /** Exactly the approved text. */
  text: string;
  imageUrl?: string;
  /** When to send; missing means now. */
  at?: string;
}
export interface SendResult { ok: boolean; externalId?: string; error?: string }

export interface MarketingHost {
  identity(): HostIdentity;
  /** The current brand kit, built from the host's own sources. */
  kit(): Promise<BrandKit>;
  /** What a campaign (its slug) brought in, by channel. */
  results(slug: string, channels: string[]): Promise<CampaignResults>;
  store: HostStore;
  /** Channels this host has connected and may send to. */
  channels(): Promise<string[]>;
  send(post: OutgoingPost): Promise<SendResult>;
}

/** What is wrong with a host implementation, from its shape alone (no network). Empty means it fits the contract. */
export function hostProblems(host: Partial<MarketingHost> | null | undefined): string[] {
  const out: string[] = [];
  if (!host) return ['No host given.'];
  for (const fn of ['identity', 'kit', 'results', 'channels', 'send'] as const) if (typeof host[fn] !== 'function') out.push(`Missing ${fn}().`);
  if (!host.store) out.push('Missing store.');
  else for (const fn of ['get', 'list', 'put', 'remove'] as const) if (typeof host.store[fn] !== 'function') out.push(`Missing store.${fn}().`);
  return out;
}

/** A kit a host may hand over: a version, an app, and nothing that looks like private data. */
export function kitProblems(kit: Partial<BrandKit> | null | undefined): string[] {
  const out: string[] = [];
  if (!kit) return ['No kit.'];
  if (!kit.app?.id || !kit.app?.name) out.push('The kit needs an app id and name.');
  if (!kit.app?.url || !/^https:\/\//.test(kit.app.url)) out.push('The app url must be https.');
  if (!kit.profile) out.push('The kit needs a marketing profile.');
  if (!Array.isArray(kit.features)) out.push('The kit needs its features list.');
  const text = JSON.stringify(kit);
  if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text.split(kit.app?.supportEmail || '\u0000').join(''))) out.push('The kit contains an email address other than the support address.');
  return out;
}

/** A host can't send on a channel it hasn't connected. */
export const canSend = (connected: string[], post: OutgoingPost) => connected.includes(post.channel) && !!post.text.trim();

/** A store that keeps everything in memory. For tests, demos and a second platform's first day. */
export function memoryStore(): HostStore {
  const data = new Map<StoreKind, Map<string, StoredRecord>>();
  const of = (k: StoreKind) => { if (!STORE_KINDS.includes(k)) throw new Error(`Unknown kind: ${k}`); let m = data.get(k); if (!m) data.set(k, m = new Map()); return m; };
  return {
    async get(k, id) { return of(k).get(id) ?? null; },
    async list(k, limit = 200) { return [...of(k).values()].slice(0, limit); },
    async put(k, r) { of(k).set(r.id, { ...r }); },
    async remove(k, id) { of(k).delete(id); }
  };
}

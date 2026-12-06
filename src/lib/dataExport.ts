// "Download everything" (Settings → Your account): one file with the person's workspace plus the records the server
// keeps for them (booking requests, bookings module, marketplace, rate cards). Pure helpers, so they can be tested.
// Secrets never go in: tokens, hashes, keys, PINs and passwords are removed, and so are other people's sign-in details.

export const EXPORT_FORMAT = 'frilensa-export';
export const EXPORT_VERSION = 1;

/** Server-held collections included in an export: [collection, field naming the owner, name in the file]. */
export const EXPORT_COLLECTIONS: [collection: string, field: string, name: string][] = [
  ['quote_requests', 'uid', 'bookingRequests'],
  ['be_resources', 'ownerUid', 'bookingsResources'],
  ['be_bookings', 'ownerUid', 'bookingsBookings'],
  ['be_waitlist', 'ownerUid', 'bookingsWaitlist'],
  ['marketplace_listings', 'ownerUid', 'marketplaceListings'],
  ['marketplace_bookings', 'ownerUid', 'marketplaceBookings'],
  ['marketplace_requests', 'ownerUid', 'marketplaceRequests'],
  ['rate_cards', 'uid', 'rateCards'],
  ['support_messages', 'consultantId', 'supportMessages'],
  ['subscription_payments', 'uid', 'planPayments']
];

const SECRET_KEY = /token|secret|hash|password|passcode|apikey|api_key|^pin$|^pinhash$|feedurl/i;
const MAX_DEPTH = 12;

/** A copy with every secret-looking field removed, at any depth. */
export function scrub<T>(value: T, depth = 0): T {
  if (depth > MAX_DEPTH) return undefined as unknown as T;
  if (Array.isArray(value)) return value.map(v => scrub(v, depth + 1)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(k)) continue;
      out[k] = scrub(v, depth + 1);
    }
    return out as T;
  }
  return value;
}

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  app: string;
  /** The workspace as the app holds it (clients, documents, expenses, transactions, services…). */
  workspace: Record<string, any>;
  /** Records the server keeps for the person, by name. */
  records: Record<string, any[]>;
  counts: Record<string, number>;
}

const countOf = (v: unknown) => Array.isArray(v) ? v.length : 0;

export function buildExport(workspace: Record<string, any>, records: Record<string, any[]>, now = new Date()): ExportFile {
  const ws = scrub(workspace) as Record<string, any>;
  const rec: Record<string, any[]> = {};
  for (const [name, list] of Object.entries(records)) rec[name] = (list || []).map(r => scrub(r));
  const counts: Record<string, number> = {};
  for (const k of ['businesses', 'clients', 'services', 'projects', 'documents', 'expenses', 'transactions', 'suppliers', 'payRuns']) counts[k] = countOf(ws[k]);
  for (const [k, list] of Object.entries(rec)) counts[k] = list.length;
  return { format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: now.toISOString(), app: 'frilensa.com', workspace: ws, records: rec, counts };
}

/**
 * The workspace inside a file someone chose to restore from: a new export, or an older plain backup (the workspace itself).
 * Returns null when the file isn't a Frilensa backup. Records the server keeps (bookings module and so on) are not restored
 * from a file; only the workspace is.
 */
export function workspaceFromFile(parsed: any): Record<string, any> | null {
  if (!parsed || typeof parsed !== 'object') return null;
  if (parsed.format === EXPORT_FORMAT) {
    if (!(Number(parsed.version) >= 1) || Number(parsed.version) > EXPORT_VERSION) return null;
    const ws = parsed.workspace;
    return ws && typeof ws === 'object' && Array.isArray(ws.businesses) ? ws : null;
  }
  return parsed.userProfile && Array.isArray(parsed.businesses) ? parsed : null;
}

/** Whole days since the last download, or null if there has never been one. */
export function daysSince(iso: string | null | undefined, now = new Date()): number | null {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? Math.max(0, Math.floor((now.getTime() - t) / 86_400_000)) : null;
}

/** Remind after this many days without a download. */
export const EXPORT_REMIND_DAYS = 30;
export const exportDue = (iso: string | null | undefined, now = new Date()) => { const d = daysSince(iso, now); return d === null || d >= EXPORT_REMIND_DAYS; };

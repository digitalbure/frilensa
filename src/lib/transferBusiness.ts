import type { CRMData } from '../types';
import { BUSINESS_LISTS, cannotRemove, mergeDeletedIds, removeBusiness, type DeletedIds } from './removeBusiness';

// Moving a business from one account to another (Settings → Businesses → Transfer). Pure planning, so it can be tested:
// the server (server/transfer.ts) loads both workspaces, applies this plan in one transaction, then repoints the
// records it keeps outside the workspace.
//
// What moves: the business, everything in BUSINESS_LISTS that carries its businessId, and the clients those records
// use (a client who also works with the sender's other businesses is copied, not moved). The sender keeps nothing of
// it and gets tombstones (deletedIds) so an old copy on a phone can't bring it back. What stays with each person: their
// own settings, PayPal connection, booking page and bookings module, API keys, marketplace listings and AI history.

type Items = any[];
const items = (data: any, list: string): Items => Array.isArray(data?.[list]) ? data[list] : [];

export interface TransferPlan {
  /** Fields of the sender's workspace that change (whole lists), ready for writeWorkspace. */
  fromSet: Record<string, unknown>;
  /** Fields of the recipient's workspace that change. */
  toSet: Record<string, unknown>;
  /** The business's id in the recipient's books (the same unless it clashed). */
  newBusinessId: string;
  /** Ids that clashed with something the recipient already has and were renamed. */
  idMap: Record<string, string>;
  /** Final ids of the documents that moved, as [old id, new id], for the records kept outside the workspace. */
  movedDocuments: [string, string][];
  /** Ids of the clients that moved to the recipient (not just copied), old to new, for client portal links. */
  movedClients: [string, string][];
  counts: { clients: number; documents: number; other: number };
}

/** Why this business can't be transferred, or null. */
export const cannotTransfer = (data: CRMData, businessId: string) => cannotRemove(data, businessId);

/** Replaces ids in fields that name another record (`clientId`, `expenseIds`...), at any depth. */
function remapRefs(value: any, map: Record<string, string>, key = ''): any {
  if (typeof value === 'string') return /(^id$|Id$)/.test(key) && map[value] ? map[value] : value;
  if (Array.isArray(value)) return value.map(v => remapRefs(v, map, /Ids$/.test(key) ? key.replace(/s$/, '') : key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remapRefs(v, map, k)]));
  return value;
}

export function planTransfer(from: CRMData, to: CRMData, businessId: string, newId: () => string): TransferPlan {
  const why = cannotTransfer(from, businessId);
  if (why) throw new Error(why);
  const business = from.businesses.find(b => b.id === businessId)!;

  const moving: Record<string, Items> = {};
  for (const l of BUSINESS_LISTS) moving[l] = items(from, l).filter(r => r?.businessId === businessId);

  // Clients these records use. Those used only here move; the rest are copied.
  const used = new Set<string>();
  for (const l of ['documents', 'projects', 'recurringInvoices'] as const) for (const r of moving[l]) if (r.clientId) used.add(r.clientId);
  const clientsCopied = from.clients.filter(c => used.has(c.id));

  // Ids that clash with what the recipient already has are renamed.
  const idMap: Record<string, string> = {};
  const taken = (list: string) => new Set(items(to, list).map(r => r?.id));
  const clash = (list: string, rows: Items) => { const t = taken(list); for (const r of rows) if (r?.id && t.has(r.id) && !idMap[r.id]) idMap[r.id] = newId(); };
  clash('businesses', [business]); clash('clients', clientsCopied);
  for (const l of BUSINESS_LISTS) clash(l, moving[l]);
  const newBusinessId = idMap[businessId] || businessId;
  const fix = (r: any) => { const o = remapRefs(r, idMap); return { ...o, id: idMap[r.id] || r.id, ...(r.businessId === businessId ? { businessId: newBusinessId } : {}) }; };

  // The recipient's books: the business is added (never as their main one) with its records and clients.
  const toSet: Record<string, unknown> = {
    businesses: [...to.businesses, { ...fix(business), isPrimary: false }],
    clients: [...to.clients, ...clientsCopied.map(fix)]
  };
  const arriving = new Map<string, string[]>([['businesses', [newBusinessId]], ['clients', clientsCopied.map(c => idMap[c.id] || c.id)]]);
  for (const l of BUSINESS_LISTS) {
    if (!moving[l].length) continue;
    toSet[l] = [...items(to, l), ...moving[l].map(fix)];
    arriving.set(l, moving[l].map(r => idMap[r.id] || r.id));
  }
  // Nothing arriving is treated as deleted because of an older tombstone on the recipient's side.
  const toDeleted: DeletedIds = { ...((to as any).deletedIds || {}) };
  for (const [l, ids] of arriving) { const gone = new Set(ids); if ((toDeleted as any)[l]) (toDeleted as any)[l] = (toDeleted as any)[l].filter((id: string) => !gone.has(id)); }
  toSet.deletedIds = mergeDeletedIds(toDeleted, undefined);

  // The sender's books without it.
  const after: any = removeBusiness(from, businessId);
  const fromSet: Record<string, unknown> = {};
  for (const k of ['businesses', 'clients', 'activeBusinessId', 'deletedIds', ...BUSINESS_LISTS]) {
    if (JSON.stringify(after[k]) !== JSON.stringify((from as any)[k])) fromSet[k] = after[k];
  }

  const keptClients = new Set(after.clients.map((c: any) => c.id));
  return {
    fromSet, toSet, newBusinessId, idMap,
    movedDocuments: moving.documents.map(d => [d.id, idMap[d.id] || d.id] as [string, string]),
    movedClients: clientsCopied.filter(c => !keptClients.has(c.id)).map(c => [c.id, idMap[c.id] || c.id] as [string, string]),
    counts: { clients: clientsCopied.length, documents: moving.documents.length, other: BUSINESS_LISTS.filter(l => l !== 'documents').reduce((n, l) => n + moving[l].length, 0) }
  };
}

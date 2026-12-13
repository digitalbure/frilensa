import type { CRMData } from '../types';

// Deleting a business: the business, every record that belongs to it (by businessId), and the clients
// only it worked with. Removed ids are kept in the workspace head (`deletedIds`) so a phone or browser
// still holding an older copy can't bring them back when it next merges with the cloud.

/** Lists whose items carry a businessId and go with their business. */
export const BUSINESS_LISTS = [
  'documents', 'services', 'projects', 'transactions', 'expenses', 'recurringInvoices',
  'businessTaxes', 'businessFees', 'contractors', 'ptRemittances', 'employees', 'payRuns',
  'payrollPayments', 'suppliers', 'bankAccounts', 'escrowContracts', 'statementMatches'
] as const;
type BusinessList = typeof BUSINESS_LISTS[number];

/** Lists a tombstone can apply to. */
const TOMBSTONE_LISTS = ['businesses', 'clients', ...BUSINESS_LISTS] as const;
type TombstoneList = typeof TOMBSTONE_LISTS[number];
export type DeletedIds = Partial<Record<TombstoneList, string[]>>;

/** Most ids kept per list; the oldest drop off (by then every device has long since synced). */
const KEEP = 2000;

const items = (data: Partial<CRMData>, list: string): any[] => {
  const v = (data as any)[list];
  return Array.isArray(v) ? v : [];
};

/** Clients whose documents and projects all belong to this business (and who have at least one). */
function clientsOnlyOf(data: CRMData, businessId: string): Set<string> {
  const mine = new Set<string>();
  const elsewhere = new Set<string>();
  for (const list of ['documents', 'projects', 'recurringInvoices'] as const) {
    for (const r of items(data, list)) {
      if (!r?.clientId) continue;
      (r.businessId === businessId ? mine : elsewhere).add(r.clientId);
    }
  }
  return new Set([...mine].filter(id => !elsewhere.has(id)));
}

export interface BusinessFootprint {
  clients: number;
  documents: number;
  /** Everything else (services, expenses, payments, suppliers, staff and so on). */
  other: number;
  /** Issued invoices, receipts and the like: real records an accountant may need. */
  issued: number;
}

export function businessFootprint(data: CRMData, businessId: string): BusinessFootprint {
  const documents = items(data, 'documents').filter(d => d?.businessId === businessId);
  const other = BUSINESS_LISTS.filter(l => l !== 'documents')
    .reduce((n, l) => n + items(data, l).filter(r => r?.businessId === businessId).length, 0);
  return {
    clients: clientsOnlyOf(data, businessId).size,
    documents: documents.length,
    other,
    issued: documents.filter(d => d.status && d.status !== 'draft').length
  };
}

/** Why a business can't be deleted, or null. */
export function cannotRemove(data: CRMData, businessId: string): string | null {
  if (!data.businesses.some(b => b.id === businessId)) return 'That business no longer exists.';
  if (data.businesses.length <= 1) return 'This is your only business. Add another one before deleting this one.';
  return null;
}

const addIds = (deleted: DeletedIds, list: TombstoneList, ids: string[]) => {
  if (!ids.length) return;
  deleted[list] = [...new Set([...(deleted[list] || []), ...ids])].slice(-KEEP);
};

/** The workspace without the business and everything that belongs only to it. */
export function removeBusiness(data: CRMData, businessId: string): CRMData {
  const why = cannotRemove(data, businessId);
  if (why) throw new Error(why);
  const deleted: DeletedIds = { ...((data as any).deletedIds || {}) };
  const next: any = { ...data };

  const clientIds = clientsOnlyOf(data, businessId);
  next.clients = data.clients.filter(c => !clientIds.has(c.id));
  addIds(deleted, 'clients', [...clientIds]);

  for (const list of BUSINESS_LISTS) {
    const all = items(data, list);
    if (!all.length) continue;
    const gone = all.filter(r => r?.businessId === businessId);
    if (!gone.length) continue;
    next[list] = all.filter(r => r?.businessId !== businessId);
    addIds(deleted, list, gone.map(r => r.id).filter(Boolean));
  }

  const wasPrimary = data.businesses.find(b => b.id === businessId)?.isPrimary;
  let businesses = data.businesses.filter(b => b.id !== businessId);
  if (wasPrimary || !businesses.some(b => b.isPrimary)) {
    businesses = businesses.map((b, i) => ({ ...b, isPrimary: i === 0 }));
  }
  next.businesses = businesses;
  addIds(deleted, 'businesses', [businessId]);

  if (data.activeBusinessId === businessId || !businesses.some(b => b.id === data.activeBusinessId)) {
    next.activeBusinessId = (businesses.find(b => b.isPrimary) || businesses[0]).id;
  }
  next.deletedIds = deleted;
  return next as CRMData;
}

/** Both devices' tombstones together. */
export function mergeDeletedIds(a?: DeletedIds, b?: DeletedIds): DeletedIds {
  const out: DeletedIds = {};
  for (const list of TOMBSTONE_LISTS) addIds(out, list, [...(a?.[list] || []), ...(b?.[list] || [])]);
  return out;
}

/** Drops anything that was deleted (on this or another device). */
export function applyDeletedIds<T extends Partial<CRMData>>(data: T, deleted?: DeletedIds): T {
  if (!deleted) return data;
  const next: any = { ...data };
  for (const list of TOMBSTONE_LISTS) {
    const ids = deleted[list];
    if (!ids?.length || !Array.isArray(next[list])) continue;
    const gone = new Set(ids);
    next[list] = next[list].filter((r: any) => !gone.has(r?.id));
  }
  return next;
}

/**
 * Records every deletion the person just made. `removeBusiness` was the only thing leaving a marker,
 * so a line deleted on its own (a Ledger entry, an expense, an invoice) was brought back by the next
 * merge with the cloud copy, which still held it for a moment. Compare the workspace before and after an
 * edit: an id that was in a list and is gone gets a marker; an id that is back (an undo) loses its marker.
 */
export function withDeletionMarkers(before: Partial<CRMData> | null | undefined, after: CRMData): CRMData {
  if (!before) return after;
  let deleted: DeletedIds | null = null;
  const ensure = () => (deleted ||= { ...((after as any).deletedIds || {}) });
  for (const list of TOMBSTONE_LISTS) {
    const was = items(before, list);
    const now = items(after, list);
    if (!was.length && !(((after as any).deletedIds?.[list] || []).length)) continue;
    const nowIds = new Set(now.map(r => r?.id));
    const gone = was.map(r => r?.id).filter(id => id && !nowIds.has(id));
    if (gone.length) addIds(ensure(), list, gone);
    const marked = ((after as any).deletedIds?.[list] || []) as string[];
    const back = marked.filter(id => nowIds.has(id));
    if (back.length) {
      const d = ensure();
      const undone = new Set(back);
      d[list] = (d[list] || []).filter(id => !undone.has(id));
    }
  }
  return deleted ? ({ ...after, deletedIds: deleted } as CRMData) : after;
}

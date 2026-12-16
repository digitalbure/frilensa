import type { CRMData, CreatedVia } from '../types';
import { PACK_TIME_ZONE } from './countryPack';

// Who made a record, kept on the record itself: every record an assistant asked for and the owner approved (a payment, receipt,
// expense, Ledger line, transfer, rate card item, attachment) carries `createdVia`. Stamped by the server when a pending change is
// approved (server/pendingChanges.ts); shown as "Added by Claude, approved by Jone, 12 Dec 2026 6:40 PM". Pure.

const LISTS = ['transactions', 'expenses', 'documents', 'services', 'clients'] as const;

/** Marks every record the change created, and every payment or attachment it added to an existing invoice or Ledger line. */
export function stampCreatedVia(before: CRMData, after: CRMData, via: CreatedVia): CRMData {
  const out: CRMData = { ...after };
  for (const list of LISTS) {
    const was = new Map<string, any>(((before as any)[list] || []).map((r: any) => [r.id, r]));
    const arr = (((after as any)[list] || []) as any[]).map(r => {
      const old = was.get(r.id);
      if (!old) return r.createdVia ? r : { ...r, createdVia: via };
      let next = r;
      const oldIds = (k: string) => new Set(((old[k] || []) as any[]).map(x => x.id));
      for (const k of ['payments', 'paymentAttachments']) {
        if (!Array.isArray(r[k])) continue;
        const had = oldIds(k);
        if (r[k].some((x: any) => !had.has(x.id) && !x.createdVia)) next = { ...next, [k]: r[k].map((x: any) => had.has(x.id) || x.createdVia ? x : { ...x, createdVia: via }) };
      }
      return next;
    });
    (out as any)[list] = arr;
  }
  return out;
}

const whenOf = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: PACK_TIME_ZONE }).replace(' at ', ' ').replace(/(\d{4}),/, '$1').replace(/\s?(am|pm)/i, (_m, x) => ` ${x.toUpperCase()}`);
};

/** "Added by Claude, approved by Jone, 12 Dec 2026 6:40 PM". */
export function describeCreatedVia(v: CreatedVia | undefined): string {
  if (!v) return '';
  const when = whenOf(v.approvedAt);
  return `Added by ${v.name || (v.kind === 'oauth' ? 'an AI assistant' : 'a connected key')}, approved by ${v.approvedBy || 'you'}${when ? `, ${when}` : ''}`;
}

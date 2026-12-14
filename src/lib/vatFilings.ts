import type { CRMData, CRMDocument } from '../types';
import { vatPeriod } from './vatReturn';
import { paymentsOf } from './documentPayments';

// Which VAT periods the person has marked as filed with FRCS. Marking is by hand (the app never files for you);
// it only decides which period the VAT return opens on and what Books health reminds about.

export interface VatFiling { id: string; businessId: string; from: string; to: string; filedAt: string; reopened?: boolean; updatedAt?: string }

export type VatPeriodKind = 'month' | 'quarter';

/** Calendar periods that ended before `today`, newest first, going back `count`. */
export function recentPeriods(today: string, kind: VatPeriodKind, count = 12): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  let ref = today;
  for (let i = 0; i < count; i++) {
    const p = vatPeriod(kind === 'month' ? 'last_month' : 'last_quarter', ref);
    out.push(p);
    ref = p.from; // the day before-period's first day sits in the earlier period
  }
  return out;
}

export const isFiled = (data: Pick<CRMData, 'vatFilings'>, businessId: string, p: { from: string; to: string }) =>
  (data.vatFilings || []).some(f => f.businessId === businessId && f.from === p.from && f.to === p.to && !f.reopened);

/**
 * The most recent finished period that is not marked filed, or null when all are (or the business has no records yet).
 * Looks back at most 12 periods, and only as far as the business's first invoice or expense.
 */
export function latestUnfiledPeriod(data: CRMData, businessId: string, today: string, kind: VatPeriodKind = 'month'): { from: string; to: string } | null {
  const dates = [
    ...(data.documents || []).filter(d => d.businessId === businessId && d.type === 'invoice' && d.status !== 'draft').map(d => d.issueDate),
    ...(data.expenses || []).filter(e => e.businessId === businessId).map(e => e.date),
  ].filter(Boolean).sort();
  if (!dates.length) return null;
  const first = dates[0];
  const periods = recentPeriods(today, kind).filter(p => p.to >= first);
  return periods.find(p => !isFiled(data, businessId, p)) || null;
}

const filingId = (businessId: string, p: { from: string; to: string }) => `vf_${businessId}_${p.from}_${p.to}`;

export function markFiled(data: CRMData, businessId: string, p: { from: string; to: string }, now = new Date().toISOString()): CRMData {
  const id = filingId(businessId, p);
  const rest = (data.vatFilings || []).filter(f => f.id !== id);
  return { ...data, vatFilings: [{ id, businessId, from: p.from, to: p.to, filedAt: now, updatedAt: now }, ...rest] };
}

/** Keeps the record (so a sync can't bring the old "filed" back) but marks it reopened. */
export function unmarkFiled(data: CRMData, businessId: string, p: { from: string; to: string }, now = new Date().toISOString()): CRMData {
  const id = filingId(businessId, p);
  return { ...data, vatFilings: (data.vatFilings || []).map(f => f.id === id ? { ...f, reopened: true, updatedAt: now } : f) };
}

/** Documents dated before this are in filed years (2025 is with FRCS) and are never recoded, with or without a filing on record. */
export const FILED_BEFORE = '2026-01-01';

const day = (s?: string) => (s || '').slice(0, 10);

/** True when `date` sits inside a filing for the business that has not been reopened. Checked by range: filings can be months or quarters. */
export const dateInFiledPeriod = (data: Pick<CRMData, 'vatFilings'>, businessId: string | undefined, date: string) =>
  (data.vatFilings || []).some(f => !f.reopened && (!businessId || f.businessId === businessId) && f.from <= date && date <= f.to);

/**
 * Every date a document counts on in a VAT return: its issue date (invoice basis) and each payment's date (payments basis).
 * A credit note counts on its own issue date, a stand-alone receipt on its issue date.
 */
export function vatDatesOf(doc: Pick<CRMDocument, 'type' | 'status' | 'total' | 'payments' | 'partiallyPaidAmount' | 'partialLoggedAmount' | 'paymentDate' | 'issueDate' | 'paymentMethod' | 'id'>): string[] {
  const issued = day(doc.issueDate);
  const dates = [issued, ...paymentsOf(doc).map(p => day(p.date) || issued)].filter(Boolean);
  return Array.from(new Set(dates));
}

export type FiledReason = 'before_2026' | 'filed_period';

/**
 * Why a document's VAT code must not change, or null. Any date it counts on before 2026 (or no date at all) always counts as filed;
 * otherwise any of its dates inside a filing for the business that is not reopened counts too, whichever basis the owner files on.
 * A reopened filing stops protecting its period: that is how the owner deliberately corrects a return.
 */
export function filedReason(data: Pick<CRMData, 'vatFilings'>, doc: Parameters<typeof vatDatesOf>[0] & { businessId?: string }, businessId?: string): FiledReason | null {
  const dates = vatDatesOf(doc);
  if (!dates.length || dates.some(d => d < FILED_BEFORE)) return 'before_2026';
  const bid = businessId || doc.businessId;
  return dates.some(d => dateInFiledPeriod(data, bid, d)) ? 'filed_period' : null;
}

/** True when the document counts in a VAT period that is filed, or in 2025 or earlier. */
export const docInFiledPeriod = (data: Pick<CRMData, 'vatFilings'>, doc: Parameters<typeof filedReason>[1], businessId?: string) =>
  filedReason(data, doc, businessId) !== null;

/** The refusal to show (or throw) when a code change is attempted on a document in a filed period; null when the change may go ahead. */
export function vatCodeChangeRefusal(data: Pick<CRMData, 'vatFilings'>, doc: Parameters<typeof filedReason>[1] & { status?: string; documentNumber?: string; type?: string }, businessId?: string): string | null {
  if (doc.status === 'draft') return null; // a draft hasn't been issued, so it is on no return yet
  const r = filedReason(data, doc, businessId);
  if (!r) return null;
  const what = doc.type === 'quote' ? 'quote' : doc.type === 'credit_note' ? 'credit note' : doc.type === 'receipt' ? 'receipt' : 'invoice';
  return r === 'before_2026'
    ? `This ${what} is dated before 2026, which is filed with FRCS, so its VAT code can't be changed.`
    : `This ${what} is in a VAT period you've marked as filed. Reopen the period on the VAT return page to change its code.`;
}

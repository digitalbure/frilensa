import type { CRMData } from '../types';
import { vatPeriod } from './vatReturn';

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

import type { CRMData } from '../types';
import { stableJson } from './workspaceRecords';

// Period locks: a business (or '*' for every business) can be locked through a date. Nothing dated on or
// before that day can be added, changed or removed, by the app, by the server or by an assistant.
// Stored on the workspace head as `periodLocks: { [businessId | '*']: 'YYYY-MM-DD' }`. firestore.rules
// mirror the check for the split lists (transactions, expenses, documents), so keep them in step.

export type PeriodLocks = Record<string, string>;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function cleanLocks(raw: unknown): PeriodLocks {
  const out: PeriodLocks = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (k && typeof v === 'string' && DATE.test(v)) out[k] = v;
    }
  }
  return out;
}

/** The last locked day for a business, or '' when nothing is locked. */
export function lockedThrough(locks: PeriodLocks | undefined, businessId?: string): string {
  const l = locks || {};
  const a = businessId ? l[businessId] || '' : '';
  const b = l['*'] || '';
  return a > b ? a : b;
}

export const isLocked = (locks: PeriodLocks | undefined, businessId: string | undefined, date: string | undefined) =>
  Boolean(date) && DATE.test(String(date).slice(0, 10)) && String(date).slice(0, 10) <= lockedThrough(locks, businessId) && lockedThrough(locks, businessId) !== '';

export function lockMessage(locks: PeriodLocks | undefined, businessId: string | undefined, date: string): string {
  return `${date} is in a locked period (locked through ${lockedThrough(locks, businessId)}). Unlock it in Settings → Books first.`;
}

type Rec = { id: string; [k: string]: any };
const dateOf = (list: 'transactions' | 'expenses' | 'documents', r: Rec): string => String(list === 'documents' ? r.issueDate || '' : r.date || '').slice(0, 10);

/**
 * Compares the books before and after a change and returns a plain-words problem for each record that would
 * touch a locked period (added, changed or removed, in either its old or its new date), and for each posted
 * record that would be deleted outright (corrections are voids or reversing entries, never deletes).
 */
export function changeProblems(locks: PeriodLocks | undefined, before: CRMData, after: CRMData, opts: { noHardDeletes?: boolean } = { noHardDeletes: true }): string[] {
  const problems: string[] = [];
  for (const list of ['transactions', 'expenses', 'documents'] as const) {
    const was = new Map<string, Rec>(((before as any)[list] || []).map((r: Rec) => [r.id, r]));
    const now = new Map<string, Rec>(((after as any)[list] || []).map((r: Rec) => [r.id, r]));
    const ids = new Set([...was.keys(), ...now.keys()]);
    for (const id of ids) {
      const a = was.get(id), b = now.get(id);
      if (a && b && stableJson(a) === stableJson(b)) continue;
      const label = list === 'documents' ? (a || b)!.documentNumber || id : (a || b)!.description || id;
      if (a && !b) {
        const draft = list === 'documents' && a.status === 'draft';
        if (!draft && opts.noHardDeletes !== false) problems.push(`"${label}" can't be deleted once it is posted. Void it or add a reversing entry instead.`);
      }
      for (const r of [a, b]) {
        if (!r) continue;
        const d = dateOf(list, r);
        if (d && isLocked(locks, r.businessId, d)) { problems.push(`"${label}": ${lockMessage(locks, r.businessId, d)}`); break; }
      }
      // A payment on an invoice has its own date.
      if (list === 'documents') {
        const pa = new Map<string, Rec>(((a?.payments || []) as Rec[]).map(p => [p.id, p]));
        const pb = new Map<string, Rec>(((b?.payments || []) as Rec[]).map(p => [p.id, p]));
        for (const pid of new Set([...pa.keys(), ...pb.keys()])) {
          if (stableJson(pa.get(pid)) === stableJson(pb.get(pid))) continue;
          for (const p of [pa.get(pid), pb.get(pid)]) {
            const d = String(p?.date || '').slice(0, 10);
            if (d && isLocked(locks, (a || b)!.businessId, d)) { problems.push(`Payment on "${label}": ${lockMessage(locks, (a || b)!.businessId, d)}`); break; }
          }
        }
      }
    }
  }
  return [...new Set(problems)];
}

// "Saved. Undo": every save that changes money can be undone for 10 seconds. Undo is a reversal, not a rewind:
// it puts back exactly the records this save changed, on top of the latest data, and leaves a record in History.
// A record that has changed again since (for example by a cloud sync) is left alone and reported.
import type { CRMData, CRMDocument, ExpenseRecord, Transaction } from '../types';

type Kind = 'documents' | 'transactions' | 'expenses';
interface Change { kind: Kind; id: string; before?: any; after?: any }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The parts of a document that move money. Editing a draft's wording is not a money change. */
const docMoney = (d: CRMDocument) => ({ total: d.total, currency: d.currency, payments: d.payments || [], status: ['paid', 'partial', 'cancelled'].includes(d.status) ? d.status : 'open', paidAmountHome: (d as any).paidAmountHome, receiptId: d.receiptId });
const expenseMoney = (e: ExpenseRecord) => ({ amount: e.amount, vatAmount: (e as any).vatAmount, bill: (e as any).bill, date: e.date });

const isMoneyDoc = (d: CRMDocument) => d.type === 'receipt' || ['paid', 'partial'].includes(d.status) || (d.payments || []).length > 0;

/** What a save changed in the records that hold money (payments and receipts, Ledger lines, expenses and bills). */
export function moneyChanges(prev: CRMData, next: CRMData): Change[] {
  const out: Change[] = [];
  const diff = <T extends { id: string }>(kind: Kind, a: T[] = [], b: T[] = [], moneyOf: (x: T) => unknown, counts: (x: T) => boolean) => {
    if (a === b) return;
    const am = new Map(a.map(x => [x.id, x])), bm = new Map(b.map(x => [x.id, x]));
    for (const [id, x] of bm) {
      const old = am.get(id);
      if (!old) { if (counts(x)) out.push({ kind, id, after: x }); }
      else if (old !== x && !same(moneyOf(old), moneyOf(x))) out.push({ kind, id, before: old, after: x });
    }
    for (const [id, x] of am) if (!bm.has(id) && counts(x)) out.push({ kind, id, before: x });
  };
  diff<CRMDocument>('documents', prev.documents, next.documents, docMoney, isMoneyDoc);
  diff<Transaction>('transactions', prev.transactions, next.transactions, t => t, () => true);
  diff<ExpenseRecord>('expenses', prev.expenses, next.expenses, expenseMoney, () => true);
  return out;
}

/** A short plain description, "1 payment record, 1 Ledger line", for the History entry. */
export function describeChanges(changes: Change[]): string {
  const n = (k: Kind) => changes.filter(c => c.kind === k).length;
  const parts: string[] = [];
  if (n('documents')) parts.push(`${n('documents')} invoice or receipt`);
  if (n('transactions')) parts.push(`${n('transactions')} Ledger line${n('transactions') === 1 ? '' : 's'}`);
  if (n('expenses')) parts.push(`${n('expenses')} expense${n('expenses') === 1 ? '' : 's'}`);
  return parts.join(', ');
}

export interface Reversal { data: CRMData; reversed: number; skipped: number }

/** Reverses `changes` on top of `current`. Records changed again since are skipped, never overwritten. */
export function reverseChanges(current: CRMData, changes: Change[]): Reversal {
  let data = current, reversed = 0, skipped = 0;
  for (const c of changes) {
    const list: any[] = (data as any)[c.kind] || [];
    const now = list.find(x => x.id === c.id);
    if (c.before && c.after) {
      // Changed: put the old version back only if it is still the version this save wrote.
      if (!now || !same(now, c.after)) { skipped++; continue; }
      data = { ...data, [c.kind]: list.map(x => x.id === c.id ? c.before : x) };
    } else if (c.after) {
      // Added: take it out again, only if untouched since.
      if (!now) { reversed++; continue; }
      if (!same(now, c.after)) { skipped++; continue; }
      data = { ...data, [c.kind]: list.filter(x => x.id !== c.id) };
    } else {
      // Removed: bring it back unless it is already there.
      if (now) { continue; }
      data = { ...data, [c.kind]: [c.before, ...list] };
    }
    reversed++;
  }
  return { data, reversed, skipped };
}

let ownUndo = false;
/** A caller that shows its own Undo (deleting a document or expense) calls this just before saving, so no second toast appears. */
export function markOwnUndo() { ownUndo = true; }
export function consumeOwnUndo(): boolean { const v = ownUndo; ownUndo = false; return v; }

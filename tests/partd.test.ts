import assert from 'node:assert/strict';
import { planChange } from '../src/lib/pendingChanges';
import { changeProblems, isLocked, lockedThrough, cleanLocks } from '../src/lib/periodLocks';
import { suggestMatches, unmatched, reconciliationStatus } from '../src/lib/reconciliation';

const base: any = {
  userProfile: { defaultCurrency: 'FJD' }, businesses: [{ id: 'b1', name: 'B' }], activeBusinessId: 'b1', clients: [], services: [], projects: [], expenses: [],
  documents: [{ id: 'inv1', type: 'invoice', documentNumber: 'INV-1', businessId: 'b1', clientId: 'c', issueDate: '2026-03-01', status: 'sent', total: 500, subtotal: 500, vatAmount: 0, vatRate: 0, items: [], currency: 'FJD', payments: [] }],
  transactions: [
    { id: 't25', date: '2025-06-10', description: 'Old sale', amount: 300, category: 'Consulting Revenue', status: 'pending', bankName: 'BSP', businessId: 'b1' },
    { id: 't26', date: '2026-04-10', description: 'New sale', amount: 200, category: 'Consulting Revenue', status: 'pending', bankName: 'BSP', businessId: 'b1' }
  ]
};
const locks = { '*': '2025-12-31' };

// Locks
assert.equal(lockedThrough(locks, 'b1'), '2025-12-31');
assert.ok(isLocked(locks, 'b1', '2025-12-31') && !isLocked(locks, 'b1', '2026-01-01'));
assert.deepEqual(cleanLocks({ a: 'x', b: '2025-01-01', c: 5 }), { b: '2025-01-01' });
assert.ok(lockedThrough({ b1: '2026-06-30', '*': '2025-12-31' }, 'b1') === '2026-06-30');

// A change in a locked period is refused with a plain message; later changes are fine.
let p = planChange(base, 'ledger_edit', { transactionId: 't25', amount: 310 }, locks);
assert.equal(p.ok, false); assert.ok(/locked period/.test(p.error || ''), p.error);
p = planChange(base, 'ledger_edit', { transactionId: 't26', category: 'Other Income' }, locks);
assert.equal(p.ok, true); assert.equal(p.diffs.length, 1); assert.equal(p.diffs[0].before.category, 'Consulting Revenue'); assert.equal(p.diffs[0].after.category, 'Other Income');
// Moving a line into a locked period is refused too.
assert.equal(planChange(base, 'ledger_edit', { transactionId: 't26', date: '2025-05-05' }, locks).ok, false);

// No hard deletes of posted records; drafts may go.
const del = { ...base, transactions: base.transactions.filter((t: any) => t.id !== 't26') };
assert.ok(changeProblems(undefined, base, del).some(x => /can't be deleted/.test(x)));
assert.equal(changeProblems(undefined, base, del, { noHardDeletes: false }).length, 0);
const draftGone = { ...base, documents: [{ ...base.documents[0], status: 'draft' }] };
assert.equal(changeProblems(undefined, draftGone, { ...base, documents: [] }).length, 0);

// Reversal: an opposite line, original kept and marked; reversing twice is refused; the Ledger total returns to what it was.
p = planChange(base, 'ledger_reversal', { transactionId: 't26', date: '2026-05-01', reason: 'typo' }, locks);
assert.equal(p.ok, true);
assert.equal(p.effects.ledgerNet.before, 500);
assert.equal(p.effects.ledgerNet.after, 300);
const after: any = p.data;
assert.equal(after.transactions.length, 3); assert.equal(after.transactions.find((t: any) => t.id === 't26').reversedBy, 't26-rev');
assert.equal(planChange(after, 'ledger_reversal', { transactionId: 't26' }, locks).ok, false);
assert.equal(planChange(after, 'ledger_reversal', { transactionId: 't26-rev' }, locks).ok, false);
// A reversal dated in a locked period is refused.
assert.equal(planChange(base, 'ledger_reversal', { transactionId: 't26', date: '2025-12-01' }, locks).ok, false);

// Owner's account entry: stable id from the change id, so a second approval can't add a second line.
p = planChange(base, 'owner_entry', { kind: 'funding', amount: 1000, date: '2026-05-02', note: 'Put in', changeId: 'abc' }, locks);
assert.equal(p.ok, true); assert.equal(p.effects.ledgerNet.after, 1500);
const again = planChange(p.data!, 'owner_entry', { kind: 'funding', amount: 1000, date: '2026-05-02', changeId: 'abc' }, locks);
assert.equal(again.ok, false);
assert.equal(planChange(base, 'owner_entry', { kind: 'gift', amount: 1, date: '2026-05-02' }, locks).ok, false);

// Bank statement import: skips lines already there, dedupes within the file, and refuses locked dates.
p = planChange(base, 'statement_import', { changeId: 'z', rows: [{ date: '2026-04-10', description: 'New sale', amount: 200 }, { date: '2026-05-01', description: 'Fuel', amount: -50 }, { date: '2026-05-01', description: 'Fuel', amount: -50 }] }, locks);
assert.equal(p.ok, true); assert.equal(p.diffs.length, 1); assert.equal(p.effects.ledgerNet.after, 450);
assert.equal(planChange(base, 'statement_import', { rows: [{ date: '2025-03-01', description: 'Old', amount: 5 }] }, locks).ok, false);
assert.equal(planChange(base, 'statement_import', { rows: [{ date: 'bad', description: 'x', amount: 5 }] }, locks).ok, false);

// Payment link: a payment on the invoice linked to its Ledger line, invoice amounts unchanged.
const paid: any = { ...base, documents: [{ ...base.documents[0], status: 'partial', amountPaid: 200, balanceDue: 300, payments: [{ id: 'p1', date: '2026-04-10', amount: 200 }] }] };
p = planChange(paid, 'payment_link', { documentId: 'inv1', paymentId: 'p1', transactionId: 't26' }, locks);
assert.equal(p.ok, true); assert.equal((p.data as any).transactions.find((t: any) => t.id === 't26').paymentId, 'p1');
assert.equal(p.effects.ledgerNet.before, p.effects.ledgerNet.after);

// Unknown kinds and a missing record are plain errors, not crashes.
assert.equal(planChange(base, 'nope' as any, {}, locks).ok, false);
assert.equal(planChange(base, 'ledger_edit', { transactionId: 'missing', amount: 1 }, locks).ok, false);

// Reconciliation: statement lines matched to Ledger lines, never twice.
const m = suggestMatches(base, [
  { date: '2026-04-10', description: 'x', amount: 200 }, { date: '2026-04-10', description: 'again', amount: 200 },
  { date: '2026-04-12', description: 'y', amount: 500 }, { date: '2026-04-12', description: 'z', amount: 77 }
]);
assert.equal(m[0].kind, 'in_ledger'); assert.equal((m[0] as any).transactionId, 't26');
assert.equal(m[1].kind, 'none');
assert.equal(m[2].kind, 'open_invoice'); assert.equal((m[2] as any).documentNumber, 'INV-1');
assert.equal(unmatched(m).length, 3);
const st = reconciliationStatus(base);
assert.equal(st.ledgerLines, 2); assert.equal(st.waitingToReconcile, 2); assert.equal(st.oldestWaiting, '2025-06-10');

console.log('partd tests passed');

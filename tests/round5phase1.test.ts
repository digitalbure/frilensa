import assert from 'node:assert/strict';
import { unlinkPaymentFromLedger, keepPaymentAccounts, paymentAccountId, findHomeAmountDifferences, fixHomeAmounts, syncPaymentHomeFromLedger,
  previewMissingLedgerLines, addMissingLedgerEntries, findLedgerGaps, findPaymentLinkProposals, applyPaymentLinks } from '../src/lib/ledgerGaps';
import { docHomeTotal } from '../src/lib/currencies';
import { noEnterSubmit } from '../src/lib/enterGuard';
import { rememberReturn, takeReturn, setOpenDialog, setPendingDialog, takePendingDialog } from '../src/lib/returnTo';

const base = (): any => ({
  activeBusinessId: 'b1', clients: [{ id: 'c1', name: 'Client' }], projects: [], services: [], expenses: [],
  userProfile: { defaultCurrency: 'FJD', defaultVatRate: 12.5 }, businesses: [{ id: 'b1', name: 'Test biz' }],
  bankAccounts: [{ id: 'acct1', name: 'BSP', kind: 'bank', businessId: 'b1', openingBalance: 0 }],
  documents: [], transactions: [],
});
const inv = (extra: any = {}): any => ({ id: 'i1', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-1', issueDate: '2026-09-01', currency: 'FJD', items: [], total: 1000, vatAmount: 0, payments: [{ id: 'p1', date: '2026-09-10', amount: 1000, amountHome: 1000, ledgered: true }], ...extra });
const line = (extra: any = {}): any => ({ id: 't1', date: '2026-09-10', amount: 1000, category: 'Consulting Revenue', description: 'Payment for INVOICE #INV-1', status: 'reconciled', confidence: 100, businessId: 'b1', ...extra });

// 3. Unlink works on a line matched only by amount and date, and the payment keeps its account
{
  const d = base();
  d.documents = [inv()];
  d.transactions = [line({ documentId: 'i1', accountId: 'acct1' })]; // no paymentId, payment has no transactionId
  const r = unlinkPaymentFromLedger(d, 'i1', 'p1');
  assert.equal(r.transactions[0].documentId, undefined, 'the line is no longer tied to the invoice');
  assert.equal(r.documents[0].payments[0].accountId, 'acct1', 'the payment keeps its account');
  assert.equal(paymentAccountId(r, r.documents[0], r.documents[0].payments[0]), 'acct1');
  assert.equal(r.transactions.length, 1, 'the line stays');
}

// 3. Deleting a Ledger line keeps the account on its payment
{
  const d = base();
  d.documents = [inv({ payments: [{ id: 'p1', date: '2026-09-10', amount: 1000, amountHome: 1000, transactionId: 't1' }] })];
  d.transactions = [line({ documentId: 'i1', paymentId: 'p1', accountId: 'acct1' })];
  const kept = keepPaymentAccounts(d, ['t1']);
  const after = { ...kept, transactions: [] };
  assert.equal(paymentAccountId(after, after.documents[0], after.documents[0].payments[0]), 'acct1');
  assert.equal(keepPaymentAccounts(d, ['nothing']), d, 'nothing changes when no listed line belongs to a payment');
}

// 4. The Ledger figure wins: differences are found, fixed on confirm, and client totals use the Ledger
{
  const d = base();
  d.userProfile.defaultCurrency = 'FJD';
  d.documents = [inv({ id: 'i2', documentNumber: 'INV-1002', currency: 'AUD', total: 5500, payments: [{ id: 'p2', date: '2026-09-04', amount: 5500, amountHome: 8167.5, transactionId: 't2' }] })];
  d.transactions = [line({ id: 't2', date: '2026-09-04', amount: 8607.35, originalAmount: 5500, currency: 'AUD', documentId: 'i2', paymentId: 'p2' })];
  const diffs = findHomeAmountDifferences(d, 'b1');
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].onPayment, 8167.5);
  assert.equal(diffs[0].inLedger, 8607.35);
  assert.equal(docHomeTotal(d, d.documents[0]), 8607.35, 'client totals read the Ledger figure');
  assert.equal(findHomeAmountDifferences(d, 'b1').length, 1, 'finding changes nothing');
  const fixed = fixHomeAmounts(d);
  assert.equal(fixed.fixed, 1);
  assert.equal(fixed.data.documents[0].payments[0].amountHome, 8607.35);
  assert.equal(fixed.data.transactions[0].amount, 8607.35, 'the Ledger line is untouched');
  assert.equal(findHomeAmountDifferences(fixed.data, 'b1').length, 0);
  // Editing a Ledger line brings its payment along
  const edited = { ...fixed.data, transactions: [{ ...fixed.data.transactions[0], amount: 8600 }] };
  assert.equal(syncPaymentHomeFromLedger(edited, ['t2']).documents[0].payments[0].amountHome, 8600);
  // A line shared by several invoices is left alone
  const shared = { ...d, transactions: [{ ...d.transactions[0], documentId: 'i2,i3' }] };
  assert.equal(findHomeAmountDifferences(shared, 'b1').length, 0);
}

// 1. The preview of "Add a Ledger line" lists the lines and changes nothing
{
  const d = base();
  d.documents = [inv({ payments: [{ id: 'p1', date: '2026-09-10', amount: 1000 }] })];
  const before = JSON.stringify(d);
  const pv = previewMissingLedgerLines(d);
  assert.equal(pv.length, 1);
  assert.equal(pv[0].amount, 1000);
  assert.equal(pv[0].number, 'INV-1');
  assert.equal(JSON.stringify(d), before, 'the preview does not change the data');
  assert.equal(addMissingLedgerEntries(d, ['i1']).added, 1);
  assert.equal(previewMissingLedgerLines(d).length, 1);
  // A foreign line made from the app's own rate is flagged
  const f = base();
  f.documents = [inv({ currency: 'AUD', total: 500, payments: [{ id: 'p1', date: '2026-09-10', amount: 500 }] })];
  assert.equal(previewMissingLedgerLines(f)[0].estimated, true);
}

// 5. The missing-amount check and the payment-link check agree
{
  const d = base();
  d.documents = [inv({ payments: [{ id: 'p1', date: '2026-09-10', amount: 1000, transactionId: 't1' }] })];
  d.transactions = [line({ id: 't1' })]; // the payment points at it but the line does not name the invoice
  assert.equal(findLedgerGaps(d, 'b1').length, 0, 'a payment that points at its line is covered');
  // Linking a proposed line never changes whether an invoice is flagged
  const e = base();
  e.documents = [inv({ payments: [{ id: 'p1', date: '2026-09-10', amount: 1000 }] })];
  e.transactions = [line({ id: 't1', documentId: 'i1' })];
  const gapsBefore = findLedgerGaps(e, 'b1').length;
  const linked = applyPaymentLinks(e).data;
  assert.equal(findLedgerGaps(linked, 'b1').length, gapsBefore);
  assert.equal(findPaymentLinkProposals(linked, 'b1').length, 0);
  // A real shortfall is still flagged
  const g = base();
  g.documents = [inv({ payments: [{ id: 'p1', date: '2026-09-10', amount: 1500, transactionId: 't1' }], total: 1500 })];
  g.transactions = [line({ id: 't1', documentId: 'i1', amount: 1000 })];
  assert.equal(findLedgerGaps(g, 'b1').length, 1);
}

// 2. Enter in a single field does not submit; buttons and multi-line notes keep their Enter
{
  const calls: string[] = [];
  const mk = (target: any, key = 'Enter') => ({ key, target, preventDefault: () => calls.push('prevented') } as any);
  (globalThis as any).HTMLInputElement = class { type = 'text'; };
  (globalThis as any).HTMLTextAreaElement = class {};
  (globalThis as any).HTMLButtonElement = class {};
  noEnterSubmit(mk(new (globalThis as any).HTMLInputElement()));
  assert.deepEqual(calls, ['prevented']);
  noEnterSubmit(mk(new (globalThis as any).HTMLTextAreaElement()));
  noEnterSubmit(mk(new (globalThis as any).HTMLButtonElement()));
  noEnterSubmit(mk(new (globalThis as any).HTMLInputElement(), 'a'));
  assert.deepEqual(calls, ['prevented']);
}

// 8. Back to where the person was after a session ends
{
  const store: Record<string, string> = {};
  (globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
  setOpenDialog('payments:i1');
  rememberReturn('billing', 'i1', 1000);
  const p = takeReturn(2000);
  assert.deepEqual(p, { tab: 'billing', docId: 'i1', dialog: 'payments:i1', at: 1000 });
  assert.equal(takeReturn(2000), null, 'taken once');
  rememberReturn('billing', 'i1', 1000);
  assert.equal(takeReturn(1000 + 25 * 3600_000), null, 'old points are dropped');
  setPendingDialog('payments:i1');
  assert.equal(takePendingDialog('record:'), null);
  assert.equal(takePendingDialog('payments:'), 'payments:i1');
  assert.equal(takePendingDialog('payments:'), null);
}
console.log('round5 phase 1 tests passed');

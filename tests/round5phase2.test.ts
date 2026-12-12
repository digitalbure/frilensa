import assert from 'node:assert/strict';
import { editLedgerLine } from '../src/lib/ledgerEdit';
import { parseTypedDate } from '../src/lib/typedDate';
import { findReceiptMismatches, regenerateReceipts } from '../src/lib/paymentEdits';
import { effectiveStatus, isOpenQuote, declineQuote } from '../src/lib/quoteStatus';
import { calculateBusinessFinancialStats } from '../src/lib/currencies';

const base = (): any => ({
  activeBusinessId: 'b1', clients: [{ id: 'c1', name: 'Client' }], projects: [], services: [], expenses: [],
  userProfile: { defaultCurrency: 'FJD', defaultVatRate: 12.5 }, businesses: [{ id: 'b1', name: 'Biz' }], bankAccounts: [{ id: 'a1', name: 'BSP', kind: 'bank', businessId: 'b1' }],
  documents: [], transactions: [],
});

// 21. Edit a Ledger line
{
  const d = base();
  d.transactions = [{ id: 't1', date: '2026-10-01', amount: -112.5, category: 'Office Supplies', description: 'Paper', status: 'reconciled', bankName: 'Cash', businessId: 'b1', vatAmount: 12.5, vatTreatment: 'standard', isVatClaimable: true }];
  const r = editLedgerLine(d, 't1', { date: '2026-10-02', amount: -225, category: 'Software', accountId: 'a1', description: 'Paper and ink' }, 12.5);
  assert.equal(r.error, undefined);
  const t = r.data.transactions[0];
  assert.equal(t.amount, -225);
  assert.equal(t.vatAmount, 25, 'VAT worked out again from the new amount');
  assert.equal(t.accountId, 'a1');
  assert.ok(r.changes.length >= 5 && r.changes.some((c: string) => c.startsWith('amount')));
  assert.equal(editLedgerLine(d, 't1', { amount: 50 }, 12.5).error?.includes('direction'), true, 'money out cannot become money in');
  assert.equal(editLedgerLine(d, 't1', { date: 'tomorrow' }, 12.5).error, 'Enter a real date.');
  assert.equal(editLedgerLine(d, 't1', {}, 12.5).changes.length, 0);
  // VAT treatment
  const z = editLedgerLine(d, 't1', { vatTreatment: 'zero_rated' }, 12.5).data.transactions[0];
  assert.equal(z.vatAmount, 0);
  // A payment line brings its payment's home amount along
  const p = base();
  p.documents = [{ id: 'i1', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-1', currency: 'AUD', total: 500, vatAmount: 0, items: [], payments: [{ id: 'p1', date: '2026-10-01', amount: 500, amountHome: 700, transactionId: 't2' }] }];
  p.transactions = [{ id: 't2', date: '2026-10-01', amount: 700, originalAmount: 500, currency: 'AUD', category: 'Consulting Revenue', description: 'Payment', status: 'reconciled', bankName: 'BSP', businessId: 'b1', documentId: 'i1', paymentId: 'p1' }];
  const q = editLedgerLine(p, 't2', { amount: 730 }, 12.5);
  assert.equal(q.data.documents[0].payments[0].amountHome, 730);
  assert.equal(q.data.transactions[0].documentId, 'i1', 'link kept');
}

// 22. Typed dates
assert.equal(parseTypedDate('12/11/2026'), '2026-11-12');
assert.equal(parseTypedDate('12 Nov 2026'), '2026-11-12');
assert.equal(parseTypedDate('12 November 2026'), '2026-11-12');
assert.equal(parseTypedDate('12-Nov-26'), '2026-11-12');
assert.equal(parseTypedDate('Nov 12, 2026'), '2026-11-12');
assert.equal(parseTypedDate('31 Feb 2026'), null);
assert.equal(parseTypedDate('12 Foo 2026'), null);

// 24. Receipts that no longer match their payment are found and rewritten, numbers kept
{
  const d = base();
  d.documents = [
    { id: 'i1', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-1', issueDate: '2026-09-01', currency: 'FJD', total: 1000, vatAmount: 0, items: [], payments: [{ id: 'p1', date: '2026-09-10', amount: 1000, receiptId: 'r1' }] },
    { id: 'r1', type: 'receipt', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'REC-1', issueDate: '2026-09-10', currency: 'FJD', total: 900, vatAmount: 0, subtotal: 900, items: [], originalInvoiceId: 'i1' },
  ];
  const m = findReceiptMismatches(d, 'b1');
  assert.equal(m.length, 1);
  assert.equal(m[0].receiptTotal, 900);
  const f = regenerateReceipts(d);
  assert.equal(f.fixed, 1);
  const r = f.data.documents.find((x: any) => x.id === 'r1');
  assert.equal(r.total, 1000);
  assert.equal(r.documentNumber, 'REC-1');
  assert.equal(findReceiptMismatches(f.data, 'b1').length, 0);
}

// Quote statuses
{
  const q: any = { type: 'quote', status: 'sent', dueDate: '2026-11-01' };
  assert.equal(effectiveStatus(q, '2026-11-02'), 'expired');
  assert.equal(effectiveStatus(q, '2026-11-01'), 'sent', 'valid through the valid-until date');
  assert.equal(effectiveStatus({ ...q, status: 'accepted' }, '2026-12-01'), 'accepted');
  assert.equal(effectiveStatus({ type: 'invoice', status: 'sent', dueDate: '2020-01-01' } as any, '2026-12-01'), 'sent');
  assert.equal(isOpenQuote(q, '2026-10-30'), true);
  assert.equal(isOpenQuote(q, '2026-11-02'), false);
  assert.equal(isOpenQuote({ ...q, status: 'declined' }, '2026-10-30'), false);
  assert.equal(isOpenQuote({ ...q, convertedToInvoiceId: 'x' }, '2026-10-30'), false);
  const dq = declineQuote({ ...q, id: 'q1' } as any, ' too dear ', '2026-10-31T00:00:00.000Z');
  assert.equal(dq.status, 'declined');
  assert.equal(dq.declineReason, 'too dear');
  assert.equal(declineQuote(q, '').declineReason, undefined);
  // Excluded from the pipeline total
  const d = base();
  const today = new Date().toISOString().slice(0, 10);
  const doc = (id: string, status: string, dueDate: string) => ({ id, type: 'quote', status, dueDate, issueDate: '2026-01-01', businessId: 'b1', clientId: 'c1', documentNumber: id, currency: 'FJD', total: 100, vatAmount: 0, items: [] });
  d.documents = [doc('q-open', 'sent', '2999-01-01'), doc('q-old', 'sent', '2020-01-01'), doc('q-dec', 'declined', '2999-01-01'), doc('q-acc', 'accepted', '2999-01-01')];
  const stats = calculateBusinessFinancialStats(d.documents, d.transactions, 'b1', 'FJD');
  assert.equal(stats.totalQuotes, 100, `only the open quote counts (${today})`);
}
console.log('round5 phase 2 tests passed');

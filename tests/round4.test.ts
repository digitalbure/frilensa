import assert from 'node:assert/strict';
import { applyConfirmedPayment } from '../src/lib/payments';
import { lineVat } from '../src/lib/vatTreatment';
import { taxStateForDoc, totalChangeMessage } from '../src/lib/invoiceTotals';
import { findPaymentVatMismatches, fixPaymentLineVat, splitLedgerDifference, findLedgerMismatches } from '../src/lib/ledgerGaps';

const base = (): any => ({
  activeBusinessId: 'b1', clients: [{ id: 'c1', name: 'Client' }], projects: [], services: [], expenses: [],
  userProfile: { defaultCurrency: 'FJD', defaultVatRate: 12.5 }, businesses: [{ id: 'b1', name: 'Test biz' }], bankAccounts: [],
  documents: [], transactions: [],
});

// 10. Reference typed on Record payment is kept on the payment itself
{
  const d = base();
  d.documents = [{ id: 'i1', type: 'invoice', status: 'sent', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-T1', issueDate: '2026-09-01', currency: 'FJD', items: [], total: 1000, vatAmount: 0, payments: [] }];
  const r = applyConfirmedPayment(d, 'i1', { paymentMethod: 'Bank Transfer', paidAmountForeign: 500, paymentDate: '2026-09-10', reference: 'Second half' });
  assert.equal(r.documents[0].payments[0].reference, 'Second half');
  const none = applyConfirmedPayment(d, 'i1', { paymentMethod: 'Cash', paidAmountForeign: 500, paymentDate: '2026-09-10' });
  assert.equal(none.documents[0].payments[0].reference, undefined);
}

// 11. A line set to Exempt carries no VAT, whatever amount an old edit left on it
assert.equal(lineVat({ vatTreatment: 'exempt', vatAmount: 973.13 }), 0);
assert.equal(lineVat({ vatTreatment: 'standard', vatAmount: 97.31 }), 97.31);
assert.equal(lineVat({ vatAmount: 12 }), 12, 'no treatment saved: the amount stands');

// 12. A document saved without tax opens without tax; one that charged VAT opens with it
assert.deepEqual(taxStateForDoc({ appliedTaxes: undefined, vatAmount: 0, total: 7785 }, true), { exempt: true, taxIds: [] });
assert.deepEqual(taxStateForDoc({ appliedTaxes: undefined, vatAmount: 125, total: 1125 }, true), { exempt: false, taxIds: ['ptax-1'] });
assert.deepEqual(taxStateForDoc({ isTaxExempt: true, vatAmount: 0, total: 1 } as any, true), { exempt: true, taxIds: [] });
assert.equal(taxStateForDoc({ vatAmount: 125, total: 1125 } as any, false).exempt, true, 'VAT setting off');

// 27. Warning text for a changed total
assert.equal(totalChangeMessage(7785, 8758.13, 'FJD'), 'Total will change from FJD 7,785.00 to FJD 8,758.13.');
assert.equal(totalChangeMessage(100, 100, 'FJD'), '');

// 9. VAT fix is capped at the invoice's VAT and flags lines it would raise
{
  const d = base();
  d.documents = [{ id: 'i6', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-2026-1006', issueDate: '2026-08-01', currency: 'FJD', items: [], total: 5600, vatAmount: 622.23, payments: [{ id: 'p', date: '2026-08-10', amount: 5600 }] }];
  d.transactions = [{ id: 'x', date: '2026-08-10', amount: 5791.78, category: 'Consulting Revenue', description: 'Payment', documentId: 'i6', paymentId: 'p', businessId: 'b1', vatAmount: 622.23, vatTreatment: 'standard', status: 'reconciled', confidence: 100 }];
  assert.equal(findPaymentVatMismatches(d).length, 0, 'the line already carries the invoice VAT: the old fix would have raised it to 643.53');
  d.transactions[0].vatAmount = 700;
  const m = findPaymentVatMismatches(d);
  assert.equal(m.length, 1);
  assert.equal(m[0].correct, 622.23, 'never above the invoice VAT');
  assert.equal(m[0].review, 'over_invoice');
  assert.equal(fixPaymentLineVat(d).fixed, 0, 'review lines are not changed unless named');
}

// 6. Split the difference: the invoice keeps its amount, the extra is its own line with no VAT
{
  const d = base();
  d.documents = [{ id: 'i6', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-2026-1006', issueDate: '2026-08-01', currency: 'FJD', items: [], total: 5600, vatAmount: 622.23, payments: [{ id: 'p', date: '2026-08-10', amount: 5600, transactionId: 'x' }] }];
  d.transactions = [{ id: 'x', date: '2026-08-10', amount: 5791.78, category: 'Consulting Revenue', description: 'Payment', documentId: 'i6', paymentId: 'p', businessId: 'b1', clientId: 'c1', vatAmount: 622.23, vatTreatment: 'standard', status: 'reconciled', confidence: 100 }];
  const r = splitLedgerDifference(d, 'i6', 'expense_refund');
  assert.equal(r.error, undefined);
  assert.equal(r.difference, 191.78);
  const kept = r.data.transactions.find((t: any) => t.id === 'x');
  const extra = r.data.transactions.find((t: any) => t.id === 'x-extra');
  assert.equal(kept.amount, 5600); assert.equal(kept.vatAmount, 622.23);
  assert.equal(extra.amount, 191.78); assert.equal(extra.vatAmount, 0); assert.equal(extra.documentId, undefined);
  assert.equal(r.data.transactions.reduce((s: number, t: any) => s + t.amount, 0), 5791.78, 'total money unchanged');
  assert.equal(findLedgerMismatches(r.data, 'b1').length, 0, 'no mismatch after the split');
  assert.ok(splitLedgerDifference(r.data, 'i6').error, 'nothing left to split');
}
console.log('round4 tests passed');

// 1. A manual line that names the invoice is offered as the payment even when entered weeks later
{
  const d = base();
  d.documents = [{ id: 'i9', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-2026-1009', issueDate: '2026-09-01', currency: 'FJD', items: [], total: 4218.75, vatAmount: 0, payments: [{ id: 'p', date: '2026-10-06', amount: 4218.75 }] }];
  d.transactions = [{ id: 'm', date: '2026-11-15', amount: 4218.75, category: 'Consulting Revenue', description: 'Payment INV-2026-1009', businessId: 'b1', status: 'reconciled', confidence: 100 }];
  const { findLedgerCandidates } = await import('../src/lib/ledgerGaps');
  assert.equal(findLedgerCandidates(d, d.documents[0], d.documents[0].payments[0]).length, 1);
  d.transactions[0].description = 'Transfer';
  assert.equal(findLedgerCandidates(d, d.documents[0], d.documents[0].payments[0]).length, 0, 'without the number, 40 days apart is not a match');
}
console.log('round4 tests (matching) passed');

// 28. Money above the invoice: the invoice is paid in full and the extra is its own line
{
  const d = base();
  d.documents = [{ id: 'i1', type: 'invoice', status: 'sent', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-X', issueDate: '2026-09-01', currency: 'FJD', items: [], total: 1000, vatAmount: 0, payments: [] }];
  const r = applyConfirmedPayment(d, 'i1', { paymentMethod: 'Bank Transfer', paidAmountForeign: 1000, paymentDate: '2026-09-10', extra: { amount: 191.78, kind: 'expense_refund' } });
  const doc = r.documents[0];
  assert.equal(doc.status, 'paid'); assert.equal(doc.amountPaid, 1000);
  const extra = r.transactions.find((t: any) => String(t.id).startsWith('tx-extra-'));
  assert.equal(extra.amount, 191.78); assert.equal(extra.documentId, undefined); assert.equal(extra.vatAmount, 0);
  const inv = r.transactions.find((t: any) => t.documentId === 'i1');
  assert.equal(inv.amount, 1000, 'the invoice line is exactly the invoice');
  assert.equal(findLedgerMismatches(r, 'b1').length, 0);
}

// 2. A payment whose Ledger line exists but was never linked gets linked, and only linked
{
  const { findPaymentLinkProposals, applyPaymentLinks } = await import('../src/lib/ledgerGaps');
  const d = base();
  d.documents = [{ id: 'i9', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-2026-1009', issueDate: '2026-09-01', currency: 'FJD', items: [], total: 4218.75, vatAmount: 0, payments: [{ id: 'p', date: '2026-09-24', amount: 4218.75, method: 'Bank Transfer' }] }];
  d.transactions = [{ id: 'auto', date: '2026-09-24', amount: 4218.75, category: 'Consulting Revenue', description: 'Payment received for INVOICE #INV-2026-1009', documentId: 'i9', businessId: 'b1', status: 'reconciled', confidence: 100 }];
  const props = findPaymentLinkProposals(d, 'b1');
  assert.equal(props.length, 1); assert.equal(props[0].txId, 'auto');
  const r = applyPaymentLinks(d);
  assert.equal(r.linked, 1);
  assert.equal(r.data.documents[0].payments[0].transactionId, 'auto');
  assert.equal(r.data.transactions[0].paymentId, 'p');
  assert.equal(r.data.transactions[0].amount, 4218.75, 'no amount changed');
  assert.equal(findPaymentLinkProposals(r.data, 'b1').length, 0, 'nothing left to link');
  assert.equal(findPaymentLinkProposals({ ...d, documents: [{ ...d.documents[0], payments: [{ ...d.documents[0].payments[0], transactionId: 'auto' }] }] }, 'b1').length, 0);
}
console.log('round4 tests (28, 2) passed');

// Item 29: the fee and what was received are shown as a note only; nothing is computed from it.
{
  const { feeNote } = await import('../src/lib/paymentFee');
  const note = feeNote({ bankFee: 25, netReceived: 7760, exchangeRate: 1.485, currency: 'AUD' } as any);
  assert.ok(note.includes('FJD 7,760.00 received') && note.includes('bank fee FJD 25.00') && note.includes('rate 1.485'), note);
  assert.equal(feeNote({ amount: 100 } as any), '');
  assert.equal(feeNote(undefined), '');
  console.log('round4: fee note ok');
}

// New: one bank deposit pays several invoices, foreign ones at the bank's actual rate; each part links to its own Ledger line.
{
  const { planDeposit, applyDeposit } = await import('../src/lib/depositSplit');
  const inv = (id: string, n: string, cur: string, total: number): any => ({ id, type: 'invoice', documentNumber: n, businessId: 'b1', clientId: 'c1', currency: cur, issueDate: '2026-08-01', status: 'sent', total, subtotal: total, vatAmount: 0, vatRate: 0, items: [], payments: [], amountPaid: 0, balanceDue: total });
  const d: any = { userProfile: { defaultCurrency: 'FJD' }, businesses: [{ id: 'b1', name: 'B' }], activeBusinessId: 'b1', clients: [], services: [], projects: [], expenses: [], transactions: [], documents: [inv('a', 'INV #1002', 'AUD', 5500), inv('b', 'INV #1003', 'AUD', 5000), inv('h', 'INV-H', 'FJD', 1000)] };
  const plan = planDeposit(d, { receivedHome: 16432.22, date: '2026-09-04', method: 'Bank Transfer', items: [{ documentId: 'a', amount: 5500 }, { documentId: 'b', amount: 5000 }] });
  assert.equal(plan.error, undefined);
  assert.equal(plan.parts[0].home, 8607.35, String(plan.parts[0].home));
  assert.equal(Math.round((plan.parts[0].home + plan.parts[1].home) * 100) / 100, 16432.22, 'the parts add up to the deposit exactly (rounding on the last)');
  const done = applyDeposit(d, { receivedHome: 16432.22, date: '2026-09-04', method: 'Bank Transfer', reference: 'TT 123', accountId: 'acct1', items: [{ documentId: 'a', amount: 5500 }, { documentId: 'b', amount: 5000 }] });
  assert.equal(done.error, undefined);
  const txs = done.data.transactions!;
  assert.equal(txs.length, 2); assert.equal(txs.reduce((s, t) => s + t.amount, 0), 16432.22);
  for (const doc of done.data.documents.filter((x: any) => x.id !== 'h')) {
    assert.equal(doc.status, 'paid');
    const p = doc.payments![0]; const t = txs.find(x => x.documentId === doc.id)!;
    assert.equal(p.transactionId, t.id); assert.equal(t.accountId, 'acct1'); assert.equal(t.originalAmount, doc.total);
  }
  // A home-currency invoice counts at face value; the rest is shared over the foreign ones.
  const mixed = planDeposit(d, { receivedHome: 9000, date: '2026-09-04', method: 'Bank Transfer', items: [{ documentId: 'h', amount: 1000 }, { documentId: 'a', amount: 5500 }] });
  assert.equal(mixed.parts.find(p => p.documentId === 'h')!.home, 1000); assert.equal(mixed.parts.find(p => p.documentId === 'a')!.home, 8000);
  // Refusals: one invoice, over the balance, two foreign currencies, home invoices that don't add up.
  assert.ok(planDeposit(d, { receivedHome: 1, date: '2026-09-04', method: 'x', items: [{ documentId: 'a', amount: 1 }] }).error);
  assert.ok(planDeposit(d, { receivedHome: 100, date: '2026-09-04', method: 'x', items: [{ documentId: 'a', amount: 6000 }, { documentId: 'b', amount: 1 }] }).error);
  const d2: any = { ...d, documents: [...d.documents, inv('u', 'INV-USD', 'USD', 100)] };
  assert.ok(/share a currency/.test(planDeposit(d2, { receivedHome: 5000, date: '2026-09-04', method: 'x', items: [{ documentId: 'a', amount: 100 }, { documentId: 'u', amount: 100 }] }).error || ''));
  assert.ok(planDeposit(d, { receivedHome: 5, date: '2026-09-04', method: 'x', items: [{ documentId: 'h', amount: 1000 }, { documentId: 'h', amount: 1 }] }).error);
  console.log('round4: split deposit ok');
}

// An FJD invoice paid in full whose Ledger lines fall short is not a bank fee: the rest waits as "not assigned to an account".
{
  const { buildJournal, balances } = await import('../src/lib/journal');
  const doc: any = { id: 'd1', type: 'invoice', documentNumber: 'INV-X', businessId: 'b1', clientId: 'c1', currency: 'FJD', issueDate: '2026-07-01', status: 'paid', total: 7785, subtotal: 7785, vatAmount: 0, vatRate: 0, items: [], amountPaid: 7785, balanceDue: 0, payments: [{ id: 'p1', date: '2026-07-03', amount: 7785, ledgered: true }] };
  const tx: any = { id: 't1', date: '2026-07-03', description: 'Payment', amount: 6041.56, category: 'Consulting Revenue', status: 'reconciled', bankName: 'BSP', documentId: 'd1', businessId: 'b1' };
  const j = buildJournal({ userProfile: { defaultCurrency: 'FJD' }, businesses: [{ id: 'b1', name: 'B' }], activeBusinessId: 'b1', clients: [], services: [], projects: [], expenses: [], documents: [doc], transactions: [tx] } as any, { businessId: 'b1' });
  const b = balances(j);
  assert.equal(b.get('fx_fees')?.balance || 0, 0, 'not written off as a fee');
  const e = j.entries.find((x: any) => x.id === 'unassigned:d1')!;
  assert.ok(e, 'a "paid but not in an account" entry');
  assert.equal(e.lines.find((l: any) => l.account === 'cash:unassigned')!.debit, 1743.44);
  console.log('round4: unassigned balance ok');
}

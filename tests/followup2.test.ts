import assert from 'node:assert/strict';
import { findLedgerGaps, addMissingLedgerEntries, findLedgerCandidates, linkPaymentToLedger, unlinkPaymentFromLedger, findLedgerMismatches, findPaymentVatMismatches, fixPaymentLineVat } from '../src/lib/ledgerGaps';
import { ledgerEntryFor } from '../src/lib/paymentEdits';
import { ownerAccountOf } from '../src/lib/expenseUse';
import { buildJournal } from '../src/lib/journal';
import { booksHealth } from '../src/lib/booksHealth';

const base = (): any => ({
  activeBusinessId: 'b1', clients: [{ id: 'c1', name: 'Client One' }], projects: [],
  userProfile: { defaultCurrency: 'FJD', defaultVatRate: 12.5 },
  businesses: [{ id: 'b1', name: 'Biz', address: 'Suva', tin: '1' }],
  bankAccounts: [], expenses: [],
  documents: [{
    id: 'inv1009', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-2026-1009', issueDate: '2026-09-01', dueDate: '2026-09-30', currency: 'FJD',
    total: 8437.5, vatAmount: 0, amountPaid: 8437.5, balanceDue: 0,
    payments: [
      { id: 'p1', date: '2026-09-24', amount: 4218.75, method: 'Bank Transfer' },
      { id: 'p2', date: '2026-10-06', amount: 4218.75, method: 'Bank Transfer' },
    ],
  }],
  transactions: [
    // Sep 24: entered by hand against the invoice, but the payment never learned of it.
    { id: 't-sep', date: '2026-09-24', amount: 4218.75, category: 'Other Income', description: 'Client One transfer', documentId: 'inv1009', businessId: 'b1', clientId: 'c1', status: 'reconciled', confidence: 100 },
    // Oct 6: entered by hand, no invoice link at all.
    { id: 't-oct', date: '2026-10-06', amount: 4218.75, category: 'Consulting Revenue', description: 'Transfer from Client One', businessId: 'b1', clientId: 'c1', status: 'reconciled', confidence: 100 },
  ],
});

// ---- 1. "Add all" never double counts a hand-entered line
{
  const d = base();
  const gaps = findLedgerGaps(d, 'b1');
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].matches.length, 1, 'the Oct 6 line is offered as a possible match');
  assert.equal(gaps[0].matches[0].txId, 't-oct');
  const before = d.transactions.length;
  const r = addMissingLedgerEntries(d);
  assert.equal(r.added, 0, 'nothing added on top of a possible match');
  assert.equal(r.data.transactions.length, before);
  assert.equal(r.skippedForReview, 1);
  // The client must agree: a line for another client is not a match.
  const other = base(); other.transactions[1].clientId = 'c2';
  assert.equal(findLedgerCandidates(other, other.documents[0], other.documents[0].payments[1]).length, 0);
  // Nor an amount or date that is far off.
  const far = base(); far.transactions[1].date = '2026-11-20';
  assert.equal(findLedgerCandidates(far, far.documents[0], far.documents[0].payments[1]).length, 0);
  // Choosing "it is a different payment" adds it.
  const forced = addMissingLedgerEntries(d, ['inv1009'], { addAnyway: ['p2'] });
  assert.equal(forced.added, 1);
  // Health: reported as a possible match, not as a plain gap.
  const ids = booksHealth(d, 'b1', '2026-12-12').map(g => g.id);
  assert.ok(ids.includes('ledgerMatch') && !ids.includes('ledger'));
}

// ---- 2. link a payment to an existing line, both ways
{
  const d = base();
  const doc = d.documents[0];
  // The Sep 24 line is found even though the payment didn't point to it.
  assert.equal(ledgerEntryFor(d, doc, doc.payments[0])?.id, 't-sep');
  // Link Oct 6.
  const r = linkPaymentToLedger(d, 'inv1009', 'p2', 't-oct');
  assert.equal(r.error, undefined);
  const doc2 = r.data.documents[0];
  assert.equal(doc2.payments[1].transactionId, 't-oct');
  const tx = r.data.transactions.find((t: any) => t.id === 't-oct');
  assert.equal(tx.documentId, 'inv1009'); assert.equal(tx.paymentId, 'p2');
  assert.equal(tx.amount, 4218.75, 'no amount changed');
  assert.equal(ledgerEntryFor(r.data, doc2, doc2.payments[1])?.id, 't-oct');
  assert.equal(r.data.transactions.length, d.transactions.length, 'nothing added');
  // A line already linked elsewhere is refused.
  const taken = linkPaymentToLedger(r.data, 'inv1009', 'p1', 't-oct');
  assert.ok(taken.error);
  // Unlink restores both sides.
  const un = unlinkPaymentFromLedger(r.data, 'inv1009', 'p2');
  assert.equal(un.documents[0].payments[1].transactionId, undefined);
  assert.equal(un.transactions.find((t: any) => t.id === 't-oct').documentId, undefined);
  // After linking, the gap is gone.
  assert.equal(findLedgerGaps(linkPaymentToLedger(linkPaymentToLedger(d, 'inv1009', 'p1', 't-sep').data, 'inv1009', 'p2', 't-oct').data, 'b1').length, 0);
}

// ---- 4. the Ledger must add up to what was received
{
  const d = base();
  d.documents = [{ id: 'inv1006', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-2026-1006', issueDate: '2026-08-01', currency: 'FJD', total: 5600, vatAmount: 0, amountPaid: 5600, balanceDue: 0, payments: [{ id: 'q1', date: '2026-08-10', amount: 5600, transactionId: 'x1' }] }];
  d.transactions = [{ id: 'x1', date: '2026-08-10', amount: 5791.78, category: 'Consulting Revenue', description: 'Payment', documentId: 'inv1006', businessId: 'b1', status: 'reconciled', confidence: 100 }];
  const m = findLedgerMismatches(d, 'b1');
  assert.equal(m.length, 1);
  assert.equal(m[0].number, 'INV-2026-1006'); assert.equal(m[0].kind, 'over'); assert.equal(m[0].difference, 191.78);
  assert.ok(booksHealth(d, 'b1', '2026-12-12').some(g => g.id === 'mismatch'));
  d.transactions[0].amount = 5600;
  assert.equal(findLedgerMismatches(d, 'b1').length, 0);
}

// ---- 9. VAT lines: only the ticked ones change
{
  const d: any = base();
  d.documents = [{ id: 'iv', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-V', issueDate: '2026-08-01', currency: 'FJD', total: 1125, vatAmount: 125, payments: [] }];
  d.transactions = [
    { id: 'a', date: '2026-08-02', amount: 562.5, documentId: 'iv', vatAmount: 125, category: 'Consulting Revenue', businessId: 'b1', description: 'half', status: 'reconciled', confidence: 100 },
    { id: 'b', date: '2026-08-09', amount: 562.5, documentId: 'iv', vatAmount: 125, category: 'Consulting Revenue', businessId: 'b1', description: 'half', status: 'reconciled', confidence: 100 },
  ];
  const lines = findPaymentVatMismatches(d);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].recorded, 125); assert.equal(lines[0].correct, 62.5);
  const r = fixPaymentLineVat(d, ['a']);
  assert.equal(r.fixed, 1);
  assert.equal(r.data.transactions.find((t: any) => t.id === 'a').vatAmount, 62.5);
  assert.equal(r.data.transactions.find((t: any) => t.id === 'b').vatAmount, 125, 'the unticked line is untouched');
  assert.equal(fixPaymentLineVat(d, []).fixed, 0);
}

// ---- 3. the owner's own account feeds the Owner's account
{
  const d: any = base();
  d.documents = []; d.transactions = [];
  d.bankAccounts = [
    { id: 'bank', businessId: 'b1', name: 'Business bank', kind: 'bank', openingBalance: 0, openingDate: '2026-01-01', matchWords: ['BSP'], isDefault: true, createdAt: '' },
    { id: 'me', businessId: 'b1', name: 'Paid or received by Jone personally', kind: 'cash', openingBalance: 0, openingDate: '2026-01-01', matchWords: [], personal: true, createdAt: '' },
  ];
  d.expenses = [
    { id: 'e1', businessId: 'b1', vendor: 'Starlink', description: 'x', amount: 8000, date: '2026-03-01', category: 'Internet & Utilities', paymentMethod: 'Cash', accountId: 'me', isVatClaimable: false, isTaxDeductible: true },
    { id: 'e2', businessId: 'b1', vendor: 'Courts', description: 'y', amount: 713.68, date: '2026-04-01', category: 'Office Supplies', paymentMethod: 'Cash', accountId: 'me', isVatClaimable: false, isTaxDeductible: true },
    { id: 'e3', businessId: 'b1', vendor: 'Paid by business', description: 'z', amount: 100, date: '2026-04-02', category: 'Office Supplies', paymentMethod: 'BSP', accountId: 'bank', isVatClaimable: false, isTaxDeductible: true },
  ];
  const o = ownerAccountOf(d, 'b1');
  assert.equal(o.paidPersonally, 8713.68);
  assert.equal(o.balance, 8713.68, 'the business owes the owner');
  // The journal agrees: owner_account is credited with the same amount and the personal account holds no business balance.
  const j = buildJournal(d, { businessId: 'b1' });
  const owner = j.entries.flatMap(e => e.lines).filter(l => l.account === 'owner_account').reduce((s, l) => s + l.credit - l.debit, 0);
  assert.equal(Math.round(owner * 100) / 100, 8713.68);
  assert.ok(j.entries.every(e => Math.abs(e.lines.reduce((s, l) => s + l.debit - l.credit, 0)) < 0.005), 'every entry balances');
  // Without the flag, nothing reaches the Owner's account (the bug).
  d.bankAccounts[1].personal = false;
  assert.equal(ownerAccountOf(d, 'b1').balance, 0);
  // Money received into the personal account is business money the owner holds.
  d.bankAccounts[1].personal = true;
  d.transactions = [{ id: 't', date: '2026-05-01', amount: 1000, category: 'Consulting Revenue', description: 'Paid to Jone', accountId: 'me', businessId: 'b1', status: 'reconciled', confidence: 100 }];
  const o2 = ownerAccountOf(d, 'b1');
  assert.equal(o2.receivedPersonally, 1000); assert.equal(o2.balance, 7713.68);
}
console.log('followup2 tests passed');

// ---- review fixes: foreign link keeps the invoice-currency amount; personal bill payments reach the Owner's account
{
  const d: any = base();
  d.documents = [{ id: 'usd', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-USD', issueDate: '2026-08-01', currency: 'USD', total: 1000, vatAmount: 0, payments: [{ id: 'u1', date: '2026-08-10', amount: 1000, amountHome: 2200 }] }];
  d.transactions = [{ id: 'fx', date: '2026-08-10', amount: 2200, category: 'Consulting Revenue', description: 'USD in', businessId: 'b1', clientId: 'c1', status: 'reconciled', confidence: 100 }];
  const r = linkPaymentToLedger(d, 'usd', 'u1', 'fx');
  assert.equal(r.data.transactions[0].originalAmount, 1000);
  assert.equal(findLedgerMismatches(r.data, 'b1').length, 0, 'no false mismatch after linking');
}
{
  const d: any = base();
  d.documents = []; d.transactions = [];
  d.bankAccounts = [{ id: 'me', businessId: 'b1', name: 'Personal', kind: 'cash', openingBalance: 0, openingDate: '2026-01-01', matchWords: [], personal: true, createdAt: '' }];
  d.expenses = [{ id: 'bill1', businessId: 'b1', vendor: 'Supplier', description: 'b', amount: 500, date: '2026-05-01', category: 'Office Supplies', paymentMethod: 'Cash', isVatClaimable: false, isTaxDeductible: true,
    bill: { number: 'B1', dueDate: '2026-06-01', payments: [{ id: 'bp1', date: '2026-05-10', amount: 300, method: 'Cash', accountId: 'me' }] } }];
  d.transactions = [{ id: 'bill1-pay-bp1', date: '2026-05-10', amount: -300, category: 'Office Supplies', description: 'Paid', expenseId: 'bill1', accountId: 'me', businessId: 'b1', status: 'reconciled', confidence: 100 }];
  assert.equal(ownerAccountOf(d, 'b1').balance, 300);
}
console.log('review-fix tests passed');

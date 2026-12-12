import assert from 'node:assert/strict';
import { stampChanged } from '../src/lib/stampUpdates';
import { mergeCRMData } from '../src/lib/db';
import { applyPaymentLinks, findPaymentLinkProposals } from '../src/lib/ledgerGaps';

const base = (): any => ({
  activeBusinessId: 'b1', clients: [{ id: 'c1', name: 'Client' }], projects: [], services: [], expenses: [],
  userProfile: { defaultCurrency: 'FJD', defaultVatRate: 12.5 }, businesses: [{ id: 'b1', name: 'Test biz' }], bankAccounts: [],
  documents: [{ id: 'i1', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-1', issueDate: '2026-09-01', currency: 'FJD', items: [], total: 1000, vatAmount: 0,
    payments: [{ id: 'p1', date: '2026-09-10', amount: 1000, amountHome: 1000 }] }],
  transactions: [{ id: 't1', date: '2026-09-10', amount: 1000, category: 'Consulting Revenue', description: 'Payment for INVOICE #INV-1', status: 'reconciled', confidence: 100, businessId: 'b1', documentId: 'i1' }],
});

// The cloud has the unlinked records. "Link them" changes the device copy; the next merge must not undo it.
const cloud = base();
assert.equal(findPaymentLinkProposals(cloud, 'b1').length, 1);
const linked = applyPaymentLinks(cloud).data;
assert.equal(linked.documents[0].payments[0].transactionId, 't1');

// Without stamping, the cloud copy wins the merge and the link disappears (the bug).
const lost = mergeCRMData(linked, cloud);
assert.equal(lost.documents[0].payments[0].transactionId, undefined, 'unstamped edit is lost by the merge');

// With stamping, the edit survives, and untouched records are not marked.
const stamped = stampChanged(cloud, linked, '2026-12-12T10:00:00.000Z');
const kept = mergeCRMData(stamped, cloud);
assert.equal(kept.documents[0].payments[0].transactionId, 't1', 'the link survives the merge');
assert.equal(kept.transactions[0].paymentId, 'p1');
assert.equal(findPaymentLinkProposals(kept, 'b1').length, 0);
const more = base(); more.clients.push({ id: 'c2', name: 'Other' });
const s2: any = stampChanged(more, { ...more, transactions: more.transactions.map((t: any) => ({ ...t, amount: 5 })) }, 'X');
assert.equal(s2.clients[0].updatedAt, undefined, 'a record that did not change is not stamped');
assert.equal(s2.transactions[0].updatedAt, 'X');
// A screen that stamped the record itself keeps its own stamp.
const own: any = stampChanged(more, { ...more, clients: [{ ...more.clients[0], name: 'New', updatedAt: 'MINE' }, more.clients[1]] }, 'X');
assert.equal(own.clients[0].updatedAt, 'MINE');
console.log('stampUpdates ok');

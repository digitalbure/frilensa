import assert from 'node:assert/strict';
import { booksHealth } from '../src/lib/booksHealth';

const base: any = {
  activeBusinessId: 'b1', clients: [], transactions: [], bankAccounts: [],
  userProfile: { defaultVatRate: 12.5, defaultCurrency: 'FJD' },
  businesses: [{ id: 'b1', name: 'Acme', address: 'Suva', tin: '123' }],
  documents: [{ id: 'd1', businessId: 'b1', type: 'invoice', status: 'sent', issueDate: '2026-10-01', dueDate: '2026-10-15', documentNumber: 'INV-1' }],
  expenses: [{ id: 'e1', businessId: 'b1', amount: 250, isVatClaimable: true, date: '2026-10-02' }],
};
const ids = (d: any) => booksHealth(d, 'b1', '2026-12-12').map(g => g.id).sort();
assert.deepEqual(ids(base), ['accounts', 'overdue', 'receipts', 'vat']);
assert.deepEqual(booksHealth(base, undefined, '2026-12-12'), []);
const noVat = { ...base, userProfile: { ...base.userProfile, defaultVatRate: 0 } };
assert.ok(!ids(noVat).includes('vat'));
const noTin = { ...base, businesses: [{ id: 'b1', name: 'Acme', address: '', tin: '' }] };
assert.ok(ids(noTin).includes('details'));
// A sale marked "VAT was missed" is a reminder on Home; nothing about it is changed
const missed = { ...base, documents: [{ ...base.documents[0], vatMissed: { at: '2026-12-01T00:00:00Z' } }] };
assert.ok(ids(missed).includes('vatMissed'));
assert.match(booksHealth(missed, 'b1', '2026-12-12').find(g => g.id === 'vatMissed')!.detail, /credit note/);
assert.ok(!ids(base).includes('vatMissed'));
console.log('booksHealth tests passed');

// Grouped by urgency: figures that look wrong first, then missing links, then reminders. Empty groups are left out.
{
  const { groupByUrgency, urgencyOf } = await import("../src/lib/booksHealth");
  const groups = groupByUrgency([{ id: "overdue" }, { id: "paymentLinks" }, { id: "homeAmounts" }, { id: "mismatch" }, { id: "vat" }]);
  assert.deepEqual(groups.map(g => g.urgency), ["wrong", "links", "warning"]);
  assert.deepEqual(groups[0].gaps.map(g => g.id), ["homeAmounts", "mismatch"]);
  assert.deepEqual(groupByUrgency([{ id: "overdue" }]).map(g => g.urgency), ["warning"]);
  assert.equal(urgencyOf("something-new"), "warning");
  console.log("booksHealth urgency ok");
}

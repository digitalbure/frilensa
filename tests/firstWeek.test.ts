import assert from 'node:assert/strict';
import { firstWeek, firstWeekItems, FIRST_WEEK_DAYS } from '../src/lib/firstWeek';
import { finishFocus } from '../src/lib/focusProfile';

const biz: any = { id: 'b1', name: 'Reef Films', address: '', tin: '' };
const base = (extra: any = {}): any => ({ userProfile: { name: 'Mere', tin: '' }, businesses: [biz], activeBusinessId: 'b1', clients: [], services: [], documents: [], expenses: [], ...extra });

// Nothing done: all steps open, the first one is next, and the card starts today.
let s = firstWeek(base(), undefined, '2030-01-01');
assert.equal(s.items.length, 7); assert.equal(s.done, 0); assert.equal(s.next!.id, 'business');
assert.equal(s.show, true); assert.equal(s.start, true); assert.equal(s.dismiss, false);

// Steps tick from the books, not by hand.
const d = base({
  businesses: [{ ...biz, address: 'Suva', tin: '50-1', bankDetails: 'BSP 123' }], clients: [{ id: 'c' }], services: [{ id: 's' }],
  documents: [{ type: 'invoice', status: 'sent' }, { type: 'quote', status: 'paid' }], expenses: [{ id: 'e' }]
});
const ticks = Object.fromEntries(firstWeekItems(d).map(i => [i.id, i.done]));
assert.deepEqual(ticks, { business: true, client: true, service: true, payment: true, invoice: true, paid: false, expense: true });
assert.equal(firstWeekItems(base({ documents: [{ type: 'invoice', status: 'draft' }] })).find(i => i.id === 'invoice')!.done, false, 'a draft is not sent');
assert.equal(firstWeekItems(base({ businesses: [{ ...biz, payNow: { paypal: true } }] })).find(i => i.id === 'payment')!.done, true);

// Someone who already has the basics done is not new: dismissed on first sight.
s = firstWeek(d, undefined, '2030-01-01');
assert.equal(s.dismiss, true); assert.equal(s.show, false);

// Later: shown inside the window, hidden after it, when dismissed, or when finished.
const started = { startedAt: '2030-01-01T00:00:00.000Z' };
assert.equal(firstWeek(base(), started, '2030-01-10').show, true);
assert.equal(firstWeek(base(), started, `2030-01-${String(1 + FIRST_WEEK_DAYS + 1).padStart(2, '0')}`).show, false, 'after three weeks');
assert.equal(firstWeek(base(), { ...started, dismissed: true }, '2030-01-02').show, false);
const all = base({ businesses: [{ ...biz, address: 'Suva', tin: '1', bankDetails: 'x' }], clients: [{}], services: [{}], documents: [{ type: 'invoice', status: 'paid' }], expenses: [{}] });
assert.equal(firstWeek(all, started, '2030-01-03').complete, true); assert.equal(firstWeek(all, started, '2030-01-03').show, false);

// Only steps for the chosen parts of the app are listed.
const focused = base({ userProfile: { name: 'M', focus: finishFocus({ role: 'freelancer', goals: [], features: ['invoices'], mode: 'focused' }) } });
const ids = firstWeekItems(focused).map(i => i.id);
assert.deepEqual(ids, ['business', 'payment', 'invoice', 'paid']);
console.log('first week tests passed');

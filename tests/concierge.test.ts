import assert from 'node:assert/strict';
import { ACTIONS, CONCIERGE_KIND_IDS, accessExpired, accessExpiry, canDo, cleanQuote, cleanRequest, isOpen } from '../src/lib/concierge';

assert.deepEqual(CONCIERGE_KIND_IDS, ['bookkeeping', 'invoicing', 'vat', 'payroll', 'catalogue', 'bookings']);
// Requests
assert.match(cleanRequest({}) as string, /Choose/); assert.match(cleanRequest({ kind: 'hacking', title: 'x', details: 'long enough details' }) as string, /Choose/);
assert.match(cleanRequest({ kind: 'vat', title: ' ', details: 'long enough details' }) as string, /title/); assert.match(cleanRequest({ kind: 'vat', title: 'VAT', details: 'short' }) as string, /more/);
assert.match(cleanRequest({ kind: 'vat', title: 'VAT', details: 'long enough details', from: '2026-10-01', to: '2026-09-01' }) as string, /before/);
const r = cleanRequest({ kind: 'vat', title: '  Q3 VAT  ', details: ' Please prepare my return ', from: '2026-07-01', to: '2026-09-30', urgency: 'soon', junk: 1 }) as any;
assert.deepEqual(r, { kind: 'vat', title: 'Q3 VAT', details: 'Please prepare my return', from: '2026-07-01', to: '2026-09-30', urgency: 'soon' });
assert.equal((cleanRequest({ kind: 'payroll', title: 'Pay', details: 'weekly pay run for 4', from: 'soon' }) as any).from, undefined, 'a bad date is dropped');
assert.equal((cleanRequest({ kind: 'payroll', title: 'x'.repeat(300), details: 'weekly pay run for 4' }) as any).title.length, 100);
// Quotes
const now = '2026-12-06T00:00:00.000Z';
for (const bad of [{}, { amount: 0, etaDays: 3, note: 'n' }, { amount: -5, etaDays: 3, note: 'n' }, { amount: 5, etaDays: 0, note: 'n' }, { amount: 5, etaDays: 500, note: 'n' }, { amount: 5, etaDays: 3, note: ' ' }, { amount: 'x', etaDays: 3, note: 'n' }, { amount: 2_000_000, etaDays: 3, note: 'n' }])
  assert.equal(typeof cleanQuote(bad, 'FJD', now), 'string', JSON.stringify(bad));
assert.deepEqual(cleanQuote({ amount: '150.456', etaDays: '3', note: ' Includes review. Pay by bank. ' }, 'FJD', now), { amount: 150.46, currency: 'FJD', etaDays: 3, note: 'Includes review. Pay by bank.', quotedAt: now });
// Who may do what, from where
assert.ok(canDo('quote', 'requested', 'team') && canDo('quote', 'quoted', 'team') && !canDo('quote', 'accepted', 'team') && !canDo('quote', 'requested', 'customer'));
assert.ok(canDo('accept', 'quoted', 'customer') && !canDo('accept', 'quoted', 'team') && !canDo('accept', 'requested', 'customer'), 'a customer accepted without a quote');
assert.ok(canDo('start', 'accepted', 'team') && !canDo('start', 'quoted', 'team'), 'work started without acceptance');
assert.ok(canDo('deliver', 'in_progress', 'team') && !canDo('deliver', 'accepted', 'team'));
assert.ok(canDo('complete', 'delivered', 'customer') && !canDo('complete', 'in_progress', 'customer') && !canDo('complete', 'delivered', 'team'));
for (const done of ['completed', 'declined', 'cancelled'] as const) for (const a of Object.keys(ACTIONS)) for (const by of ['customer', 'team'] as const) assert.ok(!canDo(a, done, by), `${a} allowed from ${done}`);
assert.ok(isOpen('in_progress') && !isOpen('completed') && !isOpen('cancelled'));
// Access time
const t0 = Date.parse(now);
assert.equal(accessExpiry(t0, 30), '2027-01-05T00:00:00.000Z'); assert.equal(accessExpiry(t0, 0), '2027-01-05T00:00:00.000Z', 'no days means the default'); assert.equal(accessExpiry(t0, 500), '2027-03-06T00:00:00.000Z', 'capped at 90 days');
assert.ok(accessExpired('2026-12-05T00:00:00.000Z', t0) && !accessExpired('2026-12-07T00:00:00.000Z', t0) && !accessExpired(undefined, t0));
console.log('concierge tests passed');

import assert from 'node:assert/strict';
import { blocksFromGear, gearBookable, resourceFromGear } from '../src/lib/bookingGear';
import { cleanResource } from '../src/lib/bookingEngine';
import type { SyncedGear } from '../src/lib/gearSync';

const gear = (over: Partial<SyncedGear> = {}): SyncedGear => ({
  id: 'u_rent_abc', source: 'rent_app', sourceName: 'Rent App', externalId: 'abc', name: 'FX3 Kit', brand: 'Sony', model: 'FX3', category: 'cameras', description: 'Full frame.',
  serialNumber: '', quantity: 2, dayRate: 250, weekRate: 1200, currency: 'FJD', replacementValue: 0, condition: 'good', status: 'available',
  kit: [{ name: 'Battery', quantity: 3 }, { name: 'Strap', quantity: 1 }], unavailable: [{ from: '2030-03-01', to: '2030-03-03', reason: 'Shoot' }, { from: '2020-01-01', to: '2020-01-02' }],
  externalUrl: '', removed: false, updatedAt: '', syncedAt: '', links: {}, ...over
});

// A gear item becomes a normal resource: price, units, kit, and the link back.
const raw = resourceFromGear(gear());
const r = cleanResource(raw);
assert.ok(typeof r !== 'string', String(r));
if (typeof r !== 'string') {
  assert.equal(r.name, 'Sony FX3 Kit'); assert.equal(r.kind, 'equipment'); assert.equal(r.mode, 'daily');
  assert.equal(r.rate.amount, 250); assert.equal(r.rate.unit, 'day'); assert.equal(r.rental.quantity, 2);
  assert.deepEqual(r.rental.included, ['3 × Battery', 'Strap']);
  assert.deepEqual(r.gear, { source: 'rent_app', externalId: 'abc' }); assert.equal(r.active, true);
}
// Week rate only: a day rate worked out from it.
assert.equal(resourceFromGear(gear({ dayRate: 0, weekRate: 700 })).rate.amount, 100);
// A bad link from the browser is dropped.
const bad = cleanResource({ ...raw, gear: { source: '', externalId: 5 } });
assert.ok(typeof bad !== 'string' && !bad.gear);

// Not bookable when the other app has lost or retired it, or it was removed.
assert.equal(gearBookable(gear()), true);
assert.equal(gearBookable(gear({ status: 'retired' })), false);
assert.equal(gearBookable(gear({ status: 'missing' })), false);
assert.equal(gearBookable(gear({ removed: true })), false);
assert.equal(resourceFromGear(gear({ status: 'retired' })).active, false);
assert.equal(gearBookable(gear({ status: 'maintenance' })), true, 'away dates handle maintenance');

// Away dates become blocks (past ones are skipped), one unit each.
const blocks = blocksFromGear(gear(), 'res1', '2030-01-01');
assert.equal(blocks.length, 1);
assert.equal(blocks[0].from, '2030-03-01'); assert.equal(blocks[0].to, '2030-03-03'); assert.equal(blocks[0].quantity, 1);
assert.ok(blocks[0].block && blocks[0].source === 'import' && blocks[0].resourceId === 'res1');
assert.equal(blocksFromGear(gear(), 'res1', '2030-06-01').length, 0, 'ended before today');
assert.equal(blocksFromGear(gear({ unavailable: [{ from: '2033-01-01', to: '2033-01-02' }] }), 'res1', '2030-01-01').length, 0, 'too far ahead');

console.log('bookingStage4: ok');

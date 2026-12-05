import assert from 'node:assert/strict';
import { cleanResource, quoteBooking, dayCells, slotsOn, unitsFree, holdsFor, planProblem, engineLimits, weekOf, KINDS, kindInfo, DEFAULT_ENGINE, type Resource, type EngineBooking } from '../src/lib/bookingEngine';

const res = (raw: any) => { const r = cleanResource({ name: 'X', rate: 100, ...raw }); assert.equal(typeof r, 'object', String(r)); return r as Resource; };
const book = (o: Partial<EngineBooking>): EngineBooking => ({ id: 'b', resourceId: 'r1', status: 'confirmed', from: '2030-03-04', to: '2030-03-04', quantity: 1, ...o });

// Cleaning.
assert.equal(cleanResource({ rate: 10 }), 'Give it a name.');
assert.equal(cleanResource({ name: 'A' }), 'Enter the price.');
assert.equal(cleanResource({ name: 'A', rate: 5, week: weekOf('08:00', '17:00', [0, 1, 2, 3, 4, 5, 6]) }), 'Open on at least one day of the week.');
const car = res({ id: 'r1', kind: 'vehicle', name: '<b>Corolla</b>', rate: { amount: 120, unit: 'day' }, rental: { quantity: 2, places: [{ id: 'nan', name: 'Nadi Airport', address: 'Arrivals' }, { id: 'sv', name: 'Suva depot', address: '' }], returnElsewhere: true } });
assert.equal(car.mode, 'daily'); assert.equal(car.rental.quantity, 2); assert.equal(car.rental.places.length, 2);
const room = res({ id: 'r2', kind: 'stay', name: 'Bure 1', rate: { amount: 150, unit: 'night' }, rental: { places: [{ name: 'x' }], delivery: { offered: true } } });
assert.equal(room.mode, 'nightly'); assert.equal(room.rental.places.length, 0, 'stays have no pick-up places'); assert.equal(room.rental.delivery.offered, false);
assert.equal(res({ kind: 'venue', mode: 'slot' }).mode, 'slot');
assert.equal(res({ kind: 'vehicle', mode: 'slot' }).mode, 'daily', 'only venues may change mode');
assert.equal(res({ rate: { amount: 5, unit: 'fortnight' } }).rate.unit, 'day', 'unknown unit falls back');
assert.ok(KINDS.every(k => kindInfo(k.id).label));

// Opening hours.
const noSunday = res({ id: 'r1', kind: 'vehicle', week: weekOf('08:00', '17:00', [0]), rental: { quantity: 1, places: [{ id: 'p', name: 'Depot', address: '' }] } });
assert.match(quoteBooking(noSunday, { from: '2030-03-03', to: '2030-03-04' }) as string, /Closed on Sundays/); // 2030-03-03 is a Sunday
assert.match(quoteBooking(noSunday, { from: '2030-03-04', to: '2030-03-05', pickupTime: '06:00', returnTime: '10:00' }) as string, /hours are 08:00 to 17:00/);

// Day-based quote: by the day, with a minimum hire, add-ons and a deposit.
const rental = res({ id: 'r1', kind: 'vehicle', name: 'Corolla', rate: { amount: 120, unit: 'day' }, rental: { quantity: 2, minHire: 2, deposit: { kind: 'bond', type: 'fixed', amount: 300 }, addOns: [{ id: 'seat', name: 'Child seat', price: 10, per: 'period', max: 2 }], places: [{ id: 'p', name: 'Depot', address: 'Main St' }] } });
const q = quoteBooking(rental, { from: '2030-03-04', to: '2030-03-06', addOns: { seat: 1 }, pickup: 'p' }) as any;
assert.equal(q.periods, 3); assert.equal(q.total, 120 * 3 + 10 * 3); assert.equal(q.deposit.amount, 300);
assert.equal((quoteBooking(rental, { from: '2030-03-04', to: '2030-03-04', pickup: 'p' }) as any).periods, 2, 'minimum hire');
assert.match(quoteBooking(rental, { from: '2030-03-04', to: '2030-03-06', quantity: 3, pickup: 'p' }) as string, /Only 2/);
assert.match(quoteBooking(rental, { from: '2020-01-01', to: '2020-01-02' }, '2030-01-01') as string, /today on/);
assert.match(quoteBooking({ ...rental, leadDays: 3 }, { from: '2030-01-02', to: '2030-01-03', pickup: 'p' }, '2030-01-01') as string, /at least 3 days ahead/);
assert.match(quoteBooking({ ...rental, active: false }, { from: '2030-03-04', to: '2030-03-05' }) as string, /not available/);

// Accommodation: nights, and the check-out day is free for the next guest.
const stay = res({ id: 'r2', kind: 'stay', name: 'Bure 1', rate: { amount: 150, unit: 'night' } });
const sq = quoteBooking(stay, { from: '2030-03-04', to: '2030-03-07' }) as any;
assert.equal(sq.periods, 3); assert.equal(sq.total, 450); assert.equal(sq.to, '2030-03-07');
assert.match(quoteBooking(stay, { from: '2030-03-04', to: '2030-03-04' }) as string, /Check-out must be after check-in/);
const stayBooked = [book({ resourceId: 'r2', from: '2030-03-04', to: '2030-03-07' })];
assert.equal(unitsFree(stay, stayBooked, '2030-03-07', '2030-03-09'), 1, 'same-day turnover');
assert.equal(unitsFree(stay, stayBooked, '2030-03-06', '2030-03-08'), 0, 'night of the 6th is taken');

// Availability: confirmed and blocks hold units, requests and cancelled don't.
const bookings = [book({ from: '2030-03-04', to: '2030-03-05' }), book({ id: 'c', status: 'cancelled', from: '2030-03-04', to: '2030-03-05' }), book({ id: 'p', status: 'pending', from: '2030-03-04', to: '2030-03-05', quantity: 2 }), book({ id: 'blk', block: true, from: '2030-03-05', to: '2030-03-05' })];
assert.equal(holdsFor(rental, bookings).length, 2);
assert.equal(unitsFree(rental, bookings, '2030-03-04', '2030-03-04'), 1);
assert.equal(unitsFree(rental, bookings, '2030-03-04', '2030-03-05'), 0);
const cells = dayCells(rental, bookings, '2030-03-03', '2030-03-06', '2030-03-01');
assert.deepEqual(cells.map(c => c.free), [2, 1, 0, 2]);
assert.equal(dayCells(noSunday, [], '2030-03-03', '2030-03-04')[0].open, false);

// Slots: start times from the hours, seats left.
const tour = res({ id: 'r3', kind: 'ride', name: 'Reef tour', rate: 50, week: weekOf('09:00', '13:00'), slot: { minutes: 120, every: 120 }, rental: { quantity: 8 } });
const slots = slotsOn(tour, '2030-03-04', [book({ resourceId: 'r3', startTime: '09:00', quantity: 3 }), book({ id: 'p2', resourceId: 'r3', startTime: '09:00', quantity: 2, status: 'pending' })]);
assert.deepEqual(slots.map(s => [s.start, s.end, s.free]), [['09:00', '11:00', 5], ['11:00', '13:00', 8]]);
const tq = quoteBooking(tour, { from: '2030-03-04', to: '2030-03-04', pickupTime: '11:00', quantity: 4 }) as any;
assert.equal(tq.total, 200); assert.equal(tq.quantity, 4);
assert.match(quoteBooking(tour, { from: '2030-03-04', to: '2030-03-04', pickupTime: '10:00' }) as string, /not offered/);
assert.match(quoteBooking(tour, { from: '2030-03-04', to: '2030-03-04' }) as string, /start time/);

// Plans: Free is the lite version.
assert.equal(planProblem(rental, 'free', 0), 'Deposits and bonds is part of the Pro plan.');
assert.equal(planProblem(rental, 'pro', 0), null);
assert.match(planProblem(stay, 'free', 0) as string, /Accommodation/);
assert.equal(planProblem(tour, 'free', 0), null); assert.match(planProblem(tour, 'free', 1) as string, /More than 1/);
assert.equal(planProblem(res({ kind: 'item', rental: { places: [{ name: 'A' }, { name: 'B' }], returnElsewhere: true } }), 'free', 0), 'Drop-off at a different place is part of the Pro plan.');
assert.equal(planProblem(res({ kind: 'item' }), 'free', 0), null, 'a plain day-based item is fine on Free');
assert.deepEqual(engineLimits('free'), { resources: 3, bookingsPerMonth: 15 });
assert.equal(engineLimits('premium').resources, -1);
assert.equal(DEFAULT_ENGINE.enabled, false, 'off by default');
console.log('bookingEngine tests passed');
// Blocks are inclusive of their last day in every mode, and a block with no time closes every slot that day.
assert.equal(unitsFree(stay, [book({ resourceId: 'r2', block: true, from: '2030-03-10', to: '2030-03-10' })], '2030-03-10', '2030-03-11'), 0);
assert.deepEqual(slotsOn(tour, '2030-03-04', [book({ resourceId: 'r3', block: true, from: '2030-03-04', to: '2030-03-05' })]).map(s => s.free), [0, 0]);
console.log('bookingEngine block tests passed');

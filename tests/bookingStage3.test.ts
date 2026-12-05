import assert from 'node:assert/strict';
import { buildIcal, parseIcal } from '../src/lib/bookingIcal';
import { engineReport, reportCsv } from '../src/lib/bookingReport';
import { cleanResource } from '../src/lib/bookingEngine';

// ---- iCal out: all-day events with an exclusive end, escaping and folding.
const feed = buildIcal('Reef, Hire', [{ uid: 'b1@frilensa', summary: 'Hilux; Mere', from: '2030-03-04', to: '2030-03-06', description: 'Line one\nLine two' }, { uid: 'b2', summary: 'x'.repeat(120), from: '2030-12-30', to: '2030-12-31' }], new Date('2030-01-01T00:00:00Z'));
assert.ok(feed.startsWith('BEGIN:VCALENDAR\r\n') && feed.endsWith('END:VCALENDAR\r\n'));
assert.ok(feed.includes('DTSTART;VALUE=DATE:20300304') && feed.includes('DTEND;VALUE=DATE:20300307'), 'end is the day after the last day');
assert.ok(feed.includes('DTEND;VALUE=DATE:20310101'), 'across a year end');
assert.ok(feed.includes('X-WR-CALNAME:Reef\\, Hire') && feed.includes('SUMMARY:Hilux\; Mere') && feed.includes('Line one\\nLine two'));
assert.ok(feed.split('\r\n').every(l => Buffer.byteLength(l) <= 75), 'lines folded to 75 octets');

// ---- iCal in: round trip, all-day exclusive end, timed events, cancelled and recurring skipped, folded lines.
assert.deepEqual(parseIcal(feed).map(e => [e.from, e.to]), [['2030-03-04', '2030-03-06'], ['2030-12-30', '2030-12-31']]);
assert.equal(parseIcal(feed)[1].summary, 'x'.repeat(120).slice(0, 120));
const ext = [
  'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:a1', 'DTSTART;VALUE=DATE:20300510', 'DTEND;VALUE=DATE:20300513', 'SUMMARY:Reserved', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a2', 'DTSTART:20300601T140000Z', 'DTEND:20300602T100000Z', 'SUMMARY:Guest', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a3', 'DTSTART;VALUE=DATE:20300701', 'DTEND;VALUE=DATE:20300702', 'STATUS:CANCELLED', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a4', 'DTSTART;VALUE=DATE:20300801', 'RRULE:FREQ=WEEKLY', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a5', 'DTSTART;VALUE=DATE:20300901', 'SUMMARY:Long', ' name', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART:garbage', 'END:VEVENT', 'END:VCALENDAR'
].join('\n');
const got = parseIcal(ext);
assert.deepEqual(got.map(e => [e.uid, e.from, e.to]), [['a1', '2030-05-10', '2030-05-12'], ['a2', '2030-06-01', '2030-06-02'], ['a5', '2030-09-01', '2030-09-01']]);
assert.equal(got[2].summary, 'Longname');
assert.equal(parseIcal('not a calendar').length, 0);
assert.equal(parseIcal(ext, 1).length, 1, 'capped');

// ---- Reports.
const car = cleanResource({ kind: 'vehicle', name: 'Corolla', rate: { amount: 100, unit: 'day' }, rental: { quantity: 2 } }, 'r1') as any;
car.week = [null, ...Array(6).fill({ open: '08:00', close: '17:00' })]; // closed Sundays
const ride = cleanResource({ kind: 'ride', name: 'Reef trip', rate: { amount: 50, unit: 'person' }, rental: { quantity: 4 }, slot: { minutes: 120, every: 240 } }, 'r2') as any;
ride.week = [null, ...Array(6).fill({ open: '08:00', close: '16:00' })];
const b = (o: any) => ({ id: Math.random().toString(36), quantity: 1, status: 'confirmed', ...o });
const bookings = [
  b({ resourceId: 'r1', from: '2030-03-04', to: '2030-03-06', total: 300 }),               // Mon-Wed, 3 unit-days
  b({ resourceId: 'r1', from: '2030-03-05', to: '2030-03-05', total: 100, quantity: 2 }),   // 2 more on Tuesday
  b({ resourceId: 'r1', from: '2030-03-07', to: '2030-03-07', total: 100, status: 'pending' }),
  b({ resourceId: 'r1', from: '2030-03-08', to: '2030-03-08', total: 100, status: 'cancelled' }),
  b({ resourceId: 'r1', from: '2030-03-09', to: '2030-03-09', block: true }),               // not a booking
  b({ resourceId: 'r1', from: '2030-02-27', to: '2030-03-02', total: 400 }),                // starts before the range
  b({ resourceId: 'r2', from: '2030-03-04', to: '2030-03-04', startTime: '08:00', quantity: 3, total: 150 }),
  b({ resourceId: 'r2', from: '2030-03-05', to: '2030-03-05', startTime: '12:00', quantity: 2, total: 100, status: 'completed' })
];
const rep = engineReport([car, ride], bookings, '2030-03-01', '2030-03-10');
const r1 = rep.resources[0], r2 = rep.resources[1];
assert.equal(r1.bookings, 2); assert.equal(r1.pending, 1); assert.equal(r1.cancelled, 1); assert.equal(r1.revenue, 400);
assert.equal(r1.booked, 3 + 2 + 2, 'Mon-Wed (3) + 2 extra on Tuesday + the earlier booking’s Fri-Sat (2) inside the range');
assert.equal(r1.capacity, 8 * 2, 'eight open days (Sundays closed) x two units');
assert.equal(r1.unit, 'days');
assert.equal(r2.bookings, 2); assert.equal(r2.booked, 5); assert.equal(r2.unit, 'seats'); assert.equal(r2.revenue, 250);
assert.equal(r2.capacity, 8 * 2 * 4, 'two trips a day (08:00 and 12:00) on eight open days, four seats each');
assert.equal(rep.totals.bookings, 4); assert.equal(rep.totals.revenue, 650);
assert.ok(r1.utilisation > 0 && r1.utilisation <= 1);
assert.equal(engineReport([car], [], '2030-03-01', '2030-03-10').resources[0].utilisation, 0);

// CSV: header, total row, and formula injection is neutralised.
const csv = reportCsv({ ...rep, resources: [{ ...r1, name: '=HYPERLINK("x")' }, r2] });
assert.ok(csv.startsWith('Thing,Bookings,Waiting,Cancelled,Booked,Available,Used %,Revenue\r\n'));
assert.ok(csv.includes("\"'=HYPERLINK(\"\"x\"\")\"") || csv.includes("'=HYPERLINK"), 'formula cell is prefixed');
assert.ok(csv.trimEnd().split('\r\n').pop()!.startsWith('Total,'));
console.log('bookings stage 3 tests passed');

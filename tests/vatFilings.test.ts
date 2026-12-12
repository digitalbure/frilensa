import assert from 'node:assert/strict';
import { latestUnfiledPeriod, markFiled, unmarkFiled, isFiled, recentPeriods } from '../src/lib/vatFilings';

const data: any = {
  documents: [{ id: 'd1', businessId: 'b1', type: 'invoice', status: 'sent', issueDate: '2026-09-10' }],
  expenses: [], vatFilings: [],
};
const p = recentPeriods('2026-12-12', 'month', 3);
assert.deepEqual(p.map(x => x.from), ['2026-11-01', '2026-10-01', '2026-09-01']);
assert.deepEqual(latestUnfiledPeriod(data, 'b1', '2026-12-12'), { from: '2026-11-01', to: '2026-11-30' });
const d2 = markFiled(data, 'b1', { from: '2026-11-01', to: '2026-11-30' });
assert.ok(isFiled(d2, 'b1', { from: '2026-11-01', to: '2026-11-30' }));
assert.deepEqual(latestUnfiledPeriod(d2, 'b1', '2026-12-12'), { from: '2026-10-01', to: '2026-10-31' });
const d3 = unmarkFiled(d2, 'b1', { from: '2026-11-01', to: '2026-11-30' });
assert.equal(d3.vatFilings.length, 1);
assert.deepEqual(latestUnfiledPeriod(d3, 'b1', '2026-12-12'), { from: '2026-11-01', to: '2026-11-30' });
assert.equal(latestUnfiledPeriod({ ...data, documents: [] }, 'b1', '2026-12-12'), null);
// nothing before the first record is asked for
const old = { ...d2, vatFilings: [] }; let cur: any = old;
for (const f of recentPeriods('2026-12-12', 'month', 12)) cur = markFiled(cur, 'b1', f);
assert.equal(latestUnfiledPeriod(cur, 'b1', '2026-12-12'), null);
console.log('vatFilings tests passed');

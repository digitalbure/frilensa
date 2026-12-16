import assert from "node:assert/strict";
import { cleanBudgets, budgetStatuses, budgetWarnings, periodWindow } from "../src/lib/budgets";

assert.deepEqual(periodWindow('monthly', '2026-02-10'), { from: '2026-02-01', to: '2026-02-28' });
assert.deepEqual(periodWindow('yearly', '2026-02-10'), { from: '2026-01-01', to: '2026-12-31' });

// Cleaning: bad rows dropped, duplicates collapsed
const cleaned = cleanBudgets([
  { category: 'Rent', period: 'monthly', amount: 500 }, { category: 'rent', period: 'monthly', amount: 600 },
  { category: '', period: 'monthly', amount: 5 }, { category: 'Travel', period: 'weekly', amount: 5 }, { category: 'Travel', period: 'yearly', amount: -1 }, 'x', null
]);
assert.equal(cleaned.length, 1); assert.equal(cleaned[0].amount, 500);
assert.deepEqual(cleanBudgets(undefined), []);

const ex = (id: string, category: string, amount: number, date: string, extra: any = {}) => ({ id, vendor: 'v', category, amount, date, ...extra });
const data: any = {
  activeBusinessId: 'b1',
  budgets: [
    { id: 'u1', businessId: 'b1', category: 'Internet & Utilities', period: 'monthly', amount: 100 },
    { id: 'u2', businessId: 'b1', category: 'Travel & Transport', period: 'yearly', amount: 1000 },
    { id: 'u3', businessId: 'b2', category: 'Rent', period: 'monthly', amount: 300 },
    { id: 'u4', category: 'Marketing & Ads', period: 'monthly', amount: 200 }
  ],
  expenses: [
    ex('e1', 'Internet & Utilities', 60, '2026-12-03', { businessId: 'b1' }),
    ex('e2', 'internet & utilities', 50, '2026-12-20', { businessId: 'b1', businessUsePercent: 50 }), // counts 25
    ex('e3', 'Internet & Utilities', 40, '2026-11-30', { businessId: 'b1' }), // last month
    ex('e4', 'Internet & Utilities', 40, '2026-12-05', { businessId: 'b2' }), // another business
    ex('e5', 'Travel & Transport', 900, '2026-03-01', { businessId: 'b1' }), ex('e6', 'Travel & Transport', 150, '2026-12-01', { businessId: 'b1' }),
    ex('e7', 'Travel & Transport', 500, '2025-12-31', { businessId: 'b1' }), // last year
    ex('e8', 'Marketing & Ads', 100, '2026-12-02', { bill: { voided: { date: '2026-12-03', reason: 'x' } } }), // voided bill
    ex('e9', 'Marketing & Ads', 170, '2026-12-02')
  ]
};
const s = budgetStatuses(data, '2026-12-14');
const by = (id: string) => s.find(x => x.id === id)!;
assert.equal(s.length, 3, 'the other business budget is hidden');
assert.equal(by('u1').spent, 85); assert.equal(by('u1').state, 'near'); assert.equal(by('u1').pct, 85);
assert.equal(by('u2').spent, 1050); assert.equal(by('u2').state, 'over'); assert.equal(by('u2').left, -50);
assert.equal(by('u4').spent, 170, 'a voided bill is not counted'); assert.equal(by('u4').state, 'near');
assert.equal(s[0].id, 'u2', 'most used first');
assert.equal(budgetWarnings(s).length, 3);
assert.deepEqual(budgetStatuses(data, '2026-12-14', 'b2').map(x => x.id).sort(), ['u3', 'u4'], 'a budget without a business applies to every business');
assert.equal(budgetStatuses({ ...data, budgets: [] }, '2026-12-14').length, 0);
// Nothing in the books changes
const before = JSON.stringify(data); budgetStatuses(data, '2026-12-14'); assert.equal(JSON.stringify(data), before);
console.log('budgets tests passed');

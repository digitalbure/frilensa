import assert from 'node:assert/strict';
import { FINANCE_GROUPS, FINANCE_TABS, cleanFinanceTab, groupOf, isFinanceTab, tabForGroup } from '../src/lib/financeTabs';

// All ten sub-screens appear exactly once.
assert.equal(FINANCE_TABS.length, 10);
assert.equal(new Set(FINANCE_TABS).size, 10);
assert.deepEqual([...FINANCE_TABS].sort(), ['accounts', 'bills', 'contractors', 'ledger', 'payroll', 'pnl', 'rates', 'reconciler', 'reports', 'vat']);
assert.deepEqual(FINANCE_GROUPS.map(g => g.label), ['Reports', 'Pay and bills', 'Books']);
assert.ok(FINANCE_GROUPS.every(g => g.tabs.length >= 3 && g.tabs.length <= 4), 'no group is crowded');

// Group lookup and cleaning of a remembered value.
assert.equal(groupOf('vat').id, 'reports'); assert.equal(groupOf('payroll').id, 'pay'); assert.equal(groupOf('rates').id, 'books');
assert.equal(cleanFinanceTab('payroll'), 'payroll');
for (const bad of [undefined, null, '', 'nope', 5, {}, '__proto__']) assert.equal(cleanFinanceTab(bad), 'pnl');
assert.equal(isFinanceTab('ledger'), true); assert.equal(isFinanceTab('Ledger'), false);

// Switching group returns to the last sub-screen used there; a stale or foreign value falls back to the first.
assert.equal(tabForGroup('pay', {}), 'bills');
assert.equal(tabForGroup('pay', { pay: 'payroll' }), 'payroll');
assert.equal(tabForGroup('pay', { pay: 'ledger' }), 'bills');
assert.equal(tabForGroup('books', { books: 'rates' }), 'rates');
assert.equal(tabForGroup('nope' as any, {}), 'pnl');
console.log('financeTabs: ok');

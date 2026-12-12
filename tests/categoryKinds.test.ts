import assert from 'node:assert/strict';
import { suggestionToApply, categoriesFor, isIncomeCategory } from '../src/lib/categoryKinds';

const options = ['Consulting Revenue', 'Software SaaS', 'Office Supplies', 'Other Expense'];
// An income entry never gets a software expense category, however the suggestion arrives.
assert.equal(suggestionToApply({ kind: 'income', suggested: 'Software SaaS', options, touched: false }), null);
assert.equal(suggestionToApply({ kind: 'income', suggested: 'software saas', options, touched: false }), null);
// An expense entry takes a spending suggestion only while the field is untouched.
assert.equal(suggestionToApply({ kind: 'expense', suggested: 'software saas', options, touched: false }), 'Software SaaS');
assert.equal(suggestionToApply({ kind: 'expense', suggested: 'Software SaaS', options, touched: true }), null);
// An expense never gets an income category.
assert.equal(suggestionToApply({ kind: 'expense', suggested: 'Consulting Revenue', options, touched: false }), null);
// An income entry can take an income suggestion while untouched.
assert.equal(suggestionToApply({ kind: 'income', suggested: 'Consulting Revenue', options, touched: false }), 'Consulting Revenue');
assert.deepEqual(categoriesFor('income', options), ['Consulting Revenue']);
assert.ok(categoriesFor('expense', options).every(c => !isIncomeCategory(c)));
console.log('categoryKinds tests passed');

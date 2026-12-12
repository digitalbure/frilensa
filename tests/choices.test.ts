import assert from 'node:assert/strict';
import { categoryChoices, paymentMethodChoices, EXPENSE_CATEGORIES } from '../src/lib/choices';

const recs = [{ category: 'Bank Charges', paymentMethod: 'M-Paisa' }, { category: 'Rent', paymentMethod: 'Cash' }];
const cats = categoryChoices(recs, 'Imported thing');
assert.ok(EXPENSE_CATEGORIES.every(c => cats.includes(c)), 'standard list kept');
assert.ok(cats.includes('Bank Charges') && cats.includes('Imported thing'), 'record values selectable');
assert.equal(cats.filter(c => c === 'Rent').length, 1, 'no duplicates');
const pm = paymentMethodChoices(recs, 'Gift voucher').map(m => m.value);
assert.ok(pm.includes('M-Paisa') && pm.includes('Gift voucher') && pm.includes('Cheque'));
assert.equal(pm.filter(v => v === 'Cash').length, 1);
console.log('choices tests passed');

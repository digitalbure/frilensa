import assert from 'node:assert/strict';
import { orderedCurrencies, SUPPORTED_CURRENCIES } from '../src/lib/currencies';
import { plain } from '../src/lib/simpleMode';

const codes = (l: { code: string }[]) => l.map(c => c.code);

// home first, then the other currencies, then the rest in the usual order; nothing is lost
const a = orderedCurrencies(['AUD', 'USD'], 'FJD');
assert.deepEqual(codes(a).slice(0, 3), ['FJD', 'AUD', 'USD']);
assert.equal(a.length, SUPPORTED_CURRENCIES.length);
assert.equal(new Set(codes(a)).size, a.length);

// a non-FJD home currency comes first; duplicates and odd case are fine
assert.deepEqual(codes(orderedCurrencies(['usd', 'AUD', 'AUD'], 'AUD')).slice(0, 2), ['AUD', 'USD']);

// no choices: the original order is unchanged
assert.deepEqual(codes(orderedCurrencies(undefined, undefined)), codes(SUPPORTED_CURRENCIES));
// unknown codes are ignored
assert.equal(orderedCurrencies(['ZZZ'], 'FJD').length, SUPPORTED_CURRENCIES.length);

// Simple mode words for Settings and reports
assert.equal(plain('Trial balance', true), 'account totals');
assert.equal(plain('General ledger', true), 'every money entry');
assert.equal(plain('5 expenses and ledger entries', true), '5 expenses and money entries');
assert.equal(plain('Trial balance', false), 'Trial balance');
console.log('currencyOrder: ok');

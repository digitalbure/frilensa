import assert from 'node:assert/strict';
import { formatAmount, formatMoney, formatDate, relativeDue } from '../src/lib/format';

assert.equal(formatAmount(1250), '1,250.00');
assert.equal(formatAmount(0.004), '0.00');
assert.equal(formatMoney(1250), 'FJD 1,250.00');
assert.equal(formatMoney(-45.5), '-FJD 45.50');
assert.equal(formatMoney(-45.5, 'FJD', { brackets: true }), '(FJD 45.50)');
assert.equal(formatMoney(12, 'USD'), 'USD 12.00');
assert.equal(formatDate('2026-12-11'), '11 Dec 2026');
assert.equal(formatDate('2026-02-01T10:00:00Z'), '1 Feb 2026');
assert.equal(formatDate(''), '');
assert.equal(relativeDue('2026-12-16', '2026-12-11'), 'Due in 5 days');
assert.equal(relativeDue('2026-12-08', '2026-12-11'), '3 days overdue');
assert.equal(relativeDue('2026-12-11', '2026-12-11'), 'Due today');
console.log('format tests passed');

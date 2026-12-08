import assert from 'node:assert/strict';
import { fiscalNotice, fiscalNoticeText, matchIndustries, FISCAL_INDUSTRIES } from '../src/lib/fiscalNotice';

// Words match the listed industries, case-insensitively; nothing else does.
assert.deepEqual(matchIndustries('Chartered ACCOUNTANT').map(i => i.id), ['accounting']);
assert.deepEqual(matchIndustries('Architecture studio').map(i => i.id), ['architecture']);
assert.ok(matchIndustries('Real estate agent').some(i => i.id === 'realestate'));
assert.deepEqual(matchIndustries('Cinematography'), []);
assert.deepEqual(matchIndustries(''), []);
assert.deepEqual(matchIndustries('Web Dev'), []);
assert.equal(new Set(FISCAL_INDUSTRIES.map(i => i.id)).size, FISCAL_INDUSTRIES.length, 'ids are unique');

const inv = (extra: any = {}) => ({ type: 'invoice', status: 'sent', vatAmount: 12.5, businessId: 'b1', ...extra });

// A listed industry that charges VAT gets the stronger notice.
let n = fiscalNotice({ id: 'b1', category: 'Legal Advisory' }, [inv()]);
assert.equal(n.level, 'check'); assert.equal(n.chargesVat, true); assert.ok(fiscalNoticeText(n).title.startsWith('Check'));

// Listed industry but no VAT charged yet, or VAT only on a draft, a cancelled or an exempt invoice: general reminder.
assert.equal(fiscalNotice({ id: 'b1', category: 'Legal Advisory' }, []).level, 'info');
assert.equal(fiscalNotice({ id: 'b1', category: 'Legal Advisory' }, [inv({ status: 'draft' })]).level, 'info');
assert.equal(fiscalNotice({ id: 'b1', category: 'Legal Advisory' }, [inv({ status: 'cancelled' })]).level, 'info');
assert.equal(fiscalNotice({ id: 'b1', category: 'Legal Advisory' }, [inv({ isTaxExempt: true })]).level, 'info');
// VAT on another business's invoice does not count.
assert.equal(fiscalNotice({ id: 'b1', category: 'Legal Advisory' }, [inv({ businessId: 'b2' })]).level, 'info');
// Charges VAT but not a listed industry: general reminder.
n = fiscalNotice({ id: 'b1', category: 'Web Dev' }, [inv()]);
assert.equal(n.level, 'info'); assert.equal(n.chargesVat, true);
// Missing business and odd values never throw.
assert.equal(fiscalNotice(undefined, undefined).level, 'info');
assert.equal(fiscalNotice({ category: 5 as any }, [{}]).level, 'info');

// The wording never claims Frilensa signs or files, and says it is not accredited.
for (const lvl of [fiscalNotice({ id: 'b1', category: 'law firm' }, [inv()]), fiscalNotice(undefined)]) {
  const t = fiscalNoticeText(lvl);
  assert.match(t.body, /not an accredited system/);
  assert.doesNotMatch(t.body, /we (sign|file|report)/i);
}
console.log('fiscalNotice: ok');

import assert from 'node:assert/strict';
import { parseDeepLink, deepLinkPath, canRewriteAddress } from '../src/lib/deepLinks';

assert.deepEqual(parseDeepLink('/finance', ''), { tab: 'services' });
assert.deepEqual(parseDeepLink('/finance/ledger', ''), { tab: 'services', financeTab: 'ledger' });
assert.deepEqual(parseDeepLink('/finance/', ''), { tab: 'services' });
assert.deepEqual(parseDeepLink('/invoices/abc-123', ''), { tab: 'billing', docId: 'abc-123' });
assert.deepEqual(parseDeepLink('/', '?tab=services'), { tab: 'services' });
assert.deepEqual(parseDeepLink('/', '?tab=finance&finance=vat'), { tab: 'services', financeTab: 'vat' });
assert.deepEqual(parseDeepLink('/', '?open=doc_9'), { tab: 'billing', docId: 'doc_9' });
assert.deepEqual(parseDeepLink('/', '?tab=billing&open=doc_9'), { tab: 'billing', docId: 'doc_9' });
assert.equal(parseDeepLink('/', ''), null);
assert.equal(parseDeepLink('/', '?app=1'), null);
// Public pages and flows are not ours.
for (const p of ['/docs/abc', '/book/studio', '/reserve/x', '/privacy', '/terms', '/marketplace', '/oauth/authorize']) { assert.equal(parseDeepLink(p, ''), null, p); assert.equal(canRewriteAddress(p), false, p); }
// Junk ids are refused.
assert.equal(parseDeepLink('/invoices/<script>', '')?.docId, undefined);
assert.equal(parseDeepLink('/', '?open=../x'), null);
// Round trip.
for (const l of [{ tab: 'services' as const }, { tab: 'billing' as const, docId: 'a1' }, { tab: 'clients' as const }]) {
  const p = deepLinkPath(l.tab, (l as any).docId);
  assert.deepEqual(parseDeepLink(p.split('?')[0], p.includes('?') ? '?' + p.split('?')[1] : ''), l);
}
assert.equal(deepLinkPath('dashboard'), '/?app=1');
assert.ok(canRewriteAddress('/') && canRewriteAddress('/finance/ledger') && canRewriteAddress('/invoices/x'));
console.log('deepLinks tests passed');

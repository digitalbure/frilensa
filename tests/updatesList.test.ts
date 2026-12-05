import assert from 'node:assert/strict';
import { cleanUpdateInput, confirmEmailContent, openEmailContent } from '../src/lib/updatesList';

const ok = cleanUpdateInput({ name: ' Mere <b>', email: 'MERE@Example.com ', country: 'ws', role: 'freelancer', consent: true });
assert.ok('value' in ok); if ('value' in ok) { assert.equal(ok.value.email, 'mere@example.com'); assert.equal(ok.value.country, 'WS'); assert.ok(!ok.value.name.includes('<')); assert.equal(ok.value.role, 'freelancer'); }
assert.ok('error' in cleanUpdateInput({ email: 'nope', country: 'WS', consent: true }), 'bad email');
assert.ok('error' in cleanUpdateInput({ email: 'a@b.co', country: 'ZZ', consent: true }), 'unknown country');
assert.ok('error' in cleanUpdateInput({ email: 'a@b.co', country: 'WS', consent: false }), 'consent is required');
const odd = cleanUpdateInput({ email: 'a@b.co', country: 'WS', consent: true, role: 'admin' });
assert.ok('value' in odd && odd.value.role === '', 'unknown roles are dropped');
assert.match(confirmEmailContent({ name: 'Mere Tuilagi', appName: 'Frilensa' }).heading, /Mere/);
const open = openEmailContent({ name: '', appName: 'Frilensa', country: 'WS', unsubscribeUrl: 'https://x.test/u' });
assert.match(open.subject, /Samoa/); assert.ok(open.footer.includes('https://x.test/u')); assert.match(open.heading, /there/);
console.log('updatesList tests passed');

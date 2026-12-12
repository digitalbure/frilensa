import assert from 'node:assert/strict';
import { QUICK_ACTIONS, quickActions, quickCreateVisible } from '../src/lib/quickCreate';

const ALL = ['dashboard', 'billing', 'clients', 'projects', 'bookings', 'catalogue', 'services', 'marketplace', 'directory', 'assistant', 'settings'];

assert.deepEqual(quickActions(ALL).map(a => a.id), ['invoice', 'quote', 'client', 'expense', 'money-in', 'receipt']);
// Hidden screens remove the actions that need them.
assert.deepEqual(quickActions(ALL.filter(t => t !== 'services')).map(a => a.id), ['invoice', 'quote', 'client']);
assert.deepEqual(quickActions(ALL.filter(t => t !== 'billing')).map(a => a.id), ['client', 'expense', 'money-in', 'receipt']);
assert.deepEqual(quickActions(['dashboard']), []);
// Read-only books get nothing; editors and owners do.
assert.deepEqual(quickActions(ALL, 'viewer'), []);
assert.equal(quickActions(ALL, 'editor').length, 6);
// Every action opens something: a composer action or a launch id, never neither or both.
for (const a of QUICK_ACTIONS) assert.equal(!!a.doc !== !!a.launch, true, a.id);
assert.equal(new Set(QUICK_ACTIONS.map(a => a.id)).size, QUICK_ACTIONS.length);

// Visibility: browsing screens yes; Billing (own buttons and composer), chat, settings and marketplace no.
for (const t of ['dashboard', 'clients', 'services', 'projects', 'catalogue']) assert.equal(quickCreateVisible(t), true, t);
for (const t of ['billing', 'assistant', 'settings', 'marketplace', 'directory', 'bookings', 'nope']) assert.equal(quickCreateVisible(t), false, t);
console.log('quickCreate: ok');

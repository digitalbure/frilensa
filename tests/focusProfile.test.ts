import assert from 'node:assert/strict';
import { cleanFocus, finishFocus, focusActive, suggestFeatures, tabVisible, widgetVisible, needsWalkthrough, skippedFocus, FEATURES } from '../src/lib/focusProfile';

// Unknown ids are dropped and free text never survives.
const c = cleanFocus({ status: 'done', mode: 'focused', role: 'freelancer', goals: ['get_paid', 'nope', 'get_paid'], features: ['invoices', '<script>', 'clients'], heardFrom: 'my mum' })!;
assert.deepEqual(c.goals, ['get_paid']);
assert.deepEqual(c.features, ['invoices', 'clients']);
assert.equal(c.heardFrom, undefined);
assert.equal(cleanFocus('x'), undefined);

// Focused with nothing chosen is full; pending is always full.
assert.equal(cleanFocus({ status: 'done', mode: 'focused', features: [] })!.mode, 'full');
assert.equal(cleanFocus({ status: 'pending', mode: 'focused', features: ['clients'] })!.mode, 'full');
assert.ok(needsWalkthrough(cleanFocus({ status: 'pending' })));

// Visibility: focused hides what wasn't chosen; full and skipped show everything.
const f = finishFocus({ role: 'freelancer', goals: ['get_paid'], features: ['invoices'], mode: 'focused' });
assert.ok(focusActive(f));
assert.equal(tabVisible(f, 'billing'), true);
assert.equal(tabVisible(f, 'clients'), false);
assert.equal(tabVisible(f, 'dashboard'), true);
assert.equal(tabVisible(f, 'settings'), true);
assert.equal(widgetVisible(f, 'whoOwes'), true);
assert.equal(widgetVisible(f, 'projects'), false);
assert.equal(widgetVisible(f, 'activity'), true);
const full = finishFocus({ role: 'other', goals: [], features: ['invoices'], mode: 'full' });
for (const t of ['billing', 'clients', 'projects', 'marketplace']) assert.equal(tabVisible(full, t), true);
assert.equal(tabVisible(skippedFocus(), 'projects'), true);
assert.equal(tabVisible(undefined, 'projects'), true);

// Suggestions follow the role and goals, only known features.
const s = suggestFeatures('rentals', ['payroll']);
assert.ok(s.includes('marketplace') && s.includes('finance'));
assert.ok(s.every(id => FEATURES.some(x => x.id === id)));
console.log('focusProfile tests passed');

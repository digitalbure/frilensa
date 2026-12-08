import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { searchAll, scoreMatch, suggestedScreens, SETTINGS_ENTRIES } from '../src/lib/globalSearch';

const TABS = ['dashboard', 'billing', 'clients', 'projects', 'bookings', 'catalogue', 'services', 'marketplace', 'directory', 'assistant', 'settings'];
const data: any = {
  clients: [
    { id: 'c1', name: 'Coral Coast Rentals', contactPerson: 'Ropate Qalo', email: 'accounts@coral.com.fj', phone: '+679 992 4811', tin: '50-12345-0-9' },
    { id: 'c2', name: 'Reef Films', email: 'hello@reef.fj', phone: '' }
  ],
  documents: [
    { id: 'd1', type: 'invoice', documentNumber: 'INV-0012', clientId: 'c1', status: 'sent', total: 1250.5, currency: 'FJD', items: [{ description: 'Drone footage' }] },
    { id: 'd2', type: 'quote', documentNumber: 'QT-0004', clientId: 'c2', status: 'draft', total: 300, currency: 'FJD' }
  ],
  projects: [{ id: 'p1', name: 'Reef documentary', description: 'Shoot in Beqa', clientId: 'c2', status: 'in_progress' }],
  services: [{ id: 's1', name: 'Drone hire', category: 'equipment_rental' }, { id: 's2', name: 'Drone hire' }]
};
const q = (text: string, extra: any = {}) => searchAll(data, text, { tabs: TABS, ...extra });
const first = (text: string, extra: any = {}) => q(text, extra)[0];

// Clients by name, contact, email, phone (spaces and punctuation ignored for numbers) and TIN.
assert.equal(first('coral').key, 'client:c1');
assert.equal(first('ropate').key, 'client:c1');
assert.equal(first('accounts@coral').key, 'client:c1');
assert.equal(first('6799924811').key, 'client:c1');
assert.equal(first('992 4811').key, 'client:c1');
assert.equal(first('50-12345').key, 'client:c1');
assert.equal(first('CORAL coast').key, 'client:c1', 'case and word order do not matter');

// Documents by number, client name, type word, total and line description.
assert.equal(first('inv-0012').key, 'doc:d1'); assert.equal(first('inv-0012').docId, 'd1'); assert.equal(first('inv-0012').tab, 'billing');
assert.ok(q('coral').some(r => r.key === 'doc:d1'), 'a client name also finds that client\'s documents');
assert.ok(q('1250').some(r => r.key === 'doc:d1'));
assert.ok(q('drone footage').some(r => r.key === 'doc:d1'));
assert.ok(q('draft quote').some(r => r.key === 'doc:d2'));
// An exact title beats a partial match.
assert.equal(first('QT-0004').key, 'doc:d2');

// Projects, services (duplicates by name collapse), screens, Finance screens, Settings sections.
assert.equal(first('documentary').key, 'project:p1'); assert.equal(first('documentary').launch, 'project:p1');
assert.equal(q('drone hire').filter(r => r.kind === 'service').length, 1);
assert.equal(first('billing').key, 'screen:billing');
assert.equal(first('payroll').key, 'finance:payroll'); assert.equal(first('payroll').tab, 'services'); assert.equal(first('payroll').launch, 'finance:payroll');
assert.equal(first('backup').section, 'data'); assert.equal(first('backup').tab, 'settings');
assert.equal(first('vat').kind === 'screen' || first('vat').kind === 'setting', true);

// Every query word must match; nonsense and empty queries return nothing.
assert.equal(q('coral zzzz').length, 0);
assert.deepEqual(q(''), []); assert.deepEqual(q('   '), []);
assert.deepEqual(searchAll(undefined, 'x', { tabs: TABS }), []);
assert.equal(q('zzzzqqq').length, 0);

// Hidden screens are respected: no clients if Clients is hidden; no Settings in shared books; no Finance screens without Finance.
assert.equal(q('coral', { tabs: TABS.filter(t => t !== 'clients') }).some(r => r.kind === 'client'), false);
assert.equal(q('backup', { settings: false }).some(r => r.kind === 'setting'), false);
assert.equal(q('payroll', { tabs: TABS.filter(t => t !== 'services') }).length, 0);

// The limit is honoured, scores order results, and odd data never throws.
assert.ok(q('r', { limit: 3 }).length <= 3);
const s = q('re'); for (let i = 1; i < s.length; i++) assert.ok(s[i - 1].score >= s[i].score);
assert.doesNotThrow(() => searchAll({ clients: [{ id: 'x', name: 5 as any }], documents: [{ id: 'y', total: null as any }] } as any, 'a', { tabs: TABS }));

// Scoring basics.
assert.ok(scoreMatch('reef', 'Reef Films') > scoreMatch('films', 'Coral Reef Films'));
assert.equal(scoreMatch('', 'x'), 0); assert.equal(scoreMatch('abc', 'xyz'), 0);
assert.ok(suggestedScreens(['dashboard', 'billing']).length === 2);

// Every Settings entry exists in SettingsView (so a result never opens a section that is gone).
const settingsSrc = readFileSync(new URL('../src/components/SettingsView.tsx', import.meta.url), 'utf8');
for (const e of SETTINGS_ENTRIES) assert.ok(settingsSrc.includes(`id: '${e.id}'`), `Settings section "${e.id}" exists`);
console.log('globalSearch: ok');

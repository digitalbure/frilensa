import assert from 'node:assert/strict';
import { phoneNav, sidebarGroups, PHONE_PRIMARY, PHONE_MORE, SIDEBAR_GROUPS, type NavId } from '../src/lib/navGroups';

const ALL: NavId[] = ['dashboard', 'billing', 'clients', 'projects', 'bookings', 'catalogue', 'services', 'marketplace', 'directory', 'assistant', 'settings'];

// Every screen is reachable in both layouts, exactly once.
const all = phoneNav(ALL);
assert.deepEqual(all.bar, ['dashboard', 'billing', 'clients', 'services']);
assert.deepEqual([...all.bar, ...all.more].sort(), [...ALL].sort());
assert.equal(new Set([...all.bar, ...all.more]).size, ALL.length);
assert.deepEqual(sidebarGroups(ALL).flatMap(g => g.ids).sort(), [...ALL].sort());
assert.deepEqual([...PHONE_PRIMARY, ...PHONE_MORE].sort(), [...ALL].sort(), 'phone lists cover every screen');
assert.deepEqual(SIDEBAR_GROUPS.flatMap(g => g.ids).sort(), [...ALL].sort(), 'sidebar groups cover every screen');

// Hidden screens vanish; a hidden primary is replaced so the bar stays full; Settings is never promoted.
let n = phoneNav(ALL.filter(i => i !== 'clients' && i !== 'services'));
assert.deepEqual(n.bar, ['dashboard', 'billing', 'projects', 'bookings']);
assert.ok(n.more.includes('settings') && !n.bar.includes('settings'));
assert.deepEqual([...n.bar, ...n.more].sort(), ALL.filter(i => i !== 'clients' && i !== 'services').sort());

// Few screens: no empty More, Settings still reachable.
n = phoneNav(['dashboard', 'billing', 'settings']);
assert.deepEqual(n.bar, ['dashboard', 'billing']); assert.deepEqual(n.more, ['settings']);
n = phoneNav(['dashboard']);
assert.deepEqual(n.bar, ['dashboard']); assert.deepEqual(n.more, []);
assert.deepEqual(phoneNav([]), { bar: [], more: [] });

// Sidebar: empty groups are dropped, order is kept, the first group has no heading.
let g = sidebarGroups(['dashboard', 'billing', 'settings']);
assert.deepEqual(g.map(x => x.label), ['', 'Work', 'Tools']);
assert.deepEqual(sidebarGroups(['marketplace']), [{ label: 'Grow', ids: ['marketplace'] }]);
assert.deepEqual(sidebarGroups([]), []);
console.log('navGroups: ok');

// How the main screens are grouped in the phone bar and the desktop sidebar. Pure, so it can be tested.
// The screen ids are the app's tab ids and never change (links, the walkthrough and the modules use them);
// only where each one is shown changes. Screens hidden by the walkthrough, a switched-off module or shared
// books are simply left out, and nothing here grants or removes access.

export type NavId = 'dashboard' | 'billing' | 'clients' | 'projects' | 'bookings' | 'catalogue' | 'services' | 'marketplace' | 'directory' | 'assistant' | 'settings';

/** The phone bar's own slots, in order. "services" is the Finance screen. */
export const PHONE_PRIMARY: NavId[] = ['dashboard', 'billing', 'clients', 'services'];
/** What the phone "More" sheet lists, in order. */
export const PHONE_MORE: NavId[] = ['projects', 'bookings', 'catalogue', 'marketplace', 'directory', 'assistant', 'settings'];

/** Phone bar: up to four screens plus "More". A hidden primary screen is replaced by the next one from More, so the bar stays full. */
export function phoneNav(visible: NavId[]): { bar: NavId[]; more: NavId[] } {
  const on = new Set(visible);
  const bar = PHONE_PRIMARY.filter(id => on.has(id));
  const rest = PHONE_MORE.filter(id => on.has(id));
  // Keep Settings reachable inside More; promote others to fill the bar.
  const promotable = rest.filter(id => id !== 'settings');
  while (bar.length < PHONE_PRIMARY.length && promotable.length > 0) bar.push(promotable.shift()!);
  const more = rest.filter(id => !bar.includes(id));
  return { bar, more };
}

export interface NavGroup { label: string; ids: NavId[] }

export const SIDEBAR_GROUPS: NavGroup[] = [
  { label: '', ids: ['dashboard'] },
  { label: 'Work', ids: ['billing', 'clients', 'projects', 'bookings'] },
  { label: 'Money', ids: ['catalogue', 'services'] },
  { label: 'Grow', ids: ['marketplace', 'directory'] },
  { label: 'Tools', ids: ['assistant', 'settings'] }
];

/** Sidebar groups with the hidden screens removed and empty groups dropped. */
export function sidebarGroups(visible: NavId[]): NavGroup[] {
  const on = new Set(visible);
  return SIDEBAR_GROUPS.map(g => ({ label: g.label, ids: g.ids.filter(id => on.has(id)) })).filter(g => g.ids.length > 0);
}

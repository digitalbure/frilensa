// A team member or accountant working in someone else's books picks Simple or Accountant mode for their own
// login only, so it is kept on this device and never written to the owner's workspace.
const KEY = 'frilensa.viewMode.shared';
export const EVENT = 'frilensa-viewmode';

export function getViewOverride(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

export function setViewOverride(mode: 'simple' | 'accountant'): void {
  try { localStorage.setItem(KEY, mode); } catch { /* private window or blocked storage: the choice just isn't remembered */ }
  try { window.dispatchEvent(new Event(EVENT)); } catch { /* not in a browser */ }
}

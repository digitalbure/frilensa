// Where the person was when a session ended (idle time-out or an expired sign-in), so signing back in puts them on the same screen,
// invoice and open payment window. Kept on this device only; never sent anywhere. Typed-in drafts are not kept here.

const KEY = 'frilensa_return_to';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface ReturnPoint { tab: string; docId?: string; dialog?: string; at: number }

let openDialog: string | null = null;
let pendingDialog: string | null = null;

/** Screens with a window the person can be in the middle of call this while open (`payments:<docId>`, `record:<docId>`) and null when it closes. */
export function setOpenDialog(name: string | null): void { openDialog = name; }

export function rememberReturn(tab: string, docId?: string | null, now = Date.now()): void {
  try {
    const p: ReturnPoint = { tab, ...(docId ? { docId } : {}), ...(openDialog ? { dialog: openDialog } : {}), at: now };
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch { /* storage blocked */ }
}

/** The remembered place, once, if it is recent. */
export function takeReturn(now = Date.now()): ReturnPoint | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    localStorage.removeItem(KEY);
    const p = JSON.parse(raw) as ReturnPoint;
    if (!p || typeof p.tab !== 'string' || typeof p.at !== 'number' || now - p.at > MAX_AGE_MS) return null;
    return p;
  } catch { return null; }
}

export function setPendingDialog(name: string | null): void { pendingDialog = name; }
/** A screen that can open a window checks this when it appears, and opens it. */
export function takePendingDialog(prefix: string): string | null {
  if (!pendingDialog || !pendingDialog.startsWith(prefix)) return null;
  const d = pendingDialog; pendingDialog = null; return d;
}

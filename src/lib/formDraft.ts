// Keeps what someone has typed in a form on this device, so an inactivity
// sign-out (or a closed tab) doesn't lose it. Drafts are per person and per
// form, hold form fields only (never photos), and are removed when the form
// is saved or closed on purpose.
const PREFIX = 'frilensa_draft_';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

const keyFor = (uid: string, form: string) => `${PREFIX}${uid}_${form}`;

export function saveDraft(uid: string | undefined, form: string, values: Record<string, unknown>): void {
  if (!uid) return;
  try {
    localStorage.setItem(keyFor(uid, form), JSON.stringify({ at: Date.now(), values }));
  } catch { /* storage full or blocked: the draft is a convenience */ }
}

export function loadDraft<T extends Record<string, unknown>>(uid: string | undefined, form: string): T | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(keyFor(uid, form));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; values?: T };
    if (!parsed.values || typeof parsed.at !== 'number' || Date.now() - parsed.at > MAX_AGE_MS) {
      localStorage.removeItem(keyFor(uid, form));
      return null;
    }
    return parsed.values;
  } catch { return null; }
}

export function clearDraft(uid: string | undefined, form: string): void {
  if (!uid) return;
  try { localStorage.removeItem(keyFor(uid, form)); } catch { /* ignore */ }
}

/** True when every value is empty, so a blank form never overwrites a draft. */
export function isBlankDraft(values: Record<string, unknown>): boolean {
  return Object.values(values).every(v => v === '' || v === null || v === undefined || v === false);
}

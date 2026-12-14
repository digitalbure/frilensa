import type { KeyboardEvent } from 'react';

/**
 * For a money form's onKeyDown: Enter in a single-line field must not submit the form (it would save a payment half filled in).
 * Buttons still work with Enter, and a multi-line note keeps its new line. Pressing the save button is the only way to save.
 */
export function noEnterSubmit(e: KeyboardEvent<HTMLElement>): void {
  if (e.key !== 'Enter') return;
  const t = e.target as HTMLElement;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLButtonElement) return;
  if (t instanceof HTMLInputElement && (t.type === 'submit' || t.type === 'button')) return;
  e.preventDefault();
}

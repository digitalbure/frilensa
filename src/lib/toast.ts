// A small message at the bottom of the screen, optionally with one action such as "Undo". Mounted once as <ToastHost />.
export interface ToastRequest { id: number; message: string; actionLabel?: string; onAction?: () => void; seconds: number }
type Listener = (t: ToastRequest) => void;
let listener: Listener | null = null;
let nextId = 1;
export function registerToastHost(l: Listener | null) { listener = l; }

/** Shows a message. With `undo`, the toast stays for 10 seconds with an Undo button that runs it once. */
export function showToast(message: string, opts: { undo?: () => void; actionLabel?: string; onAction?: () => void; seconds?: number } = {}) {
  let onAction = opts.undo ?? opts.onAction;
  // A message shown right after a money save ("Linked 3 payments.") keeps that save's Undo instead of replacing it.
  if (!onAction && moneyUndo && Date.now() - moneyUndo.at < 1500) { onAction = moneyUndo.run; opts = { ...opts, undo: onAction }; }
  listener?.({ id: nextId++, message, actionLabel: onAction ? (opts.actionLabel ?? (opts.undo ? 'Undo' : 'OK')) : undefined, onAction, seconds: opts.seconds ?? (opts.undo ? 10 : 5) });
}

let moneyUndo: { at: number; run: () => void } | null = null;
/** "Saved. Undo" after a save that changed money. Lasts 10 seconds; a message shown within a moment of it joins it. */
export function showSavedUndo(undo: () => void, message = 'Saved.') {
  moneyUndo = { at: Date.now(), run: undo };
  showToast(message, { undo });
}

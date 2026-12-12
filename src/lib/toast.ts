// A small message at the bottom of the screen, optionally with one action such as "Undo". Mounted once as <ToastHost />.
export interface ToastRequest { id: number; message: string; actionLabel?: string; onAction?: () => void; seconds: number }
type Listener = (t: ToastRequest) => void;
let listener: Listener | null = null;
let nextId = 1;
export function registerToastHost(l: Listener | null) { listener = l; }

/** Shows a message. With `undo`, the toast stays for 10 seconds with an Undo button that runs it once. */
export function showToast(message: string, opts: { undo?: () => void; actionLabel?: string; onAction?: () => void; seconds?: number } = {}) {
  const onAction = opts.undo ?? opts.onAction;
  listener?.({ id: nextId++, message, actionLabel: onAction ? (opts.actionLabel ?? (opts.undo ? 'Undo' : 'OK')) : undefined, onAction, seconds: opts.seconds ?? (opts.undo ? 10 : 5) });
}

// The app's own confirm dialog, replacing the browser's pop-up. `await appConfirm("Delete this bill?")` resolves true when
// the person confirms and false when they cancel (button, Escape or clicking outside). The dialog itself is <ConfirmHost />,
// mounted once in the app; with no host mounted (tests, server rendering) it resolves false so nothing is deleted by accident.

export interface ConfirmRequest {
  id: number;
  message: string;
  title: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  /** A notice has one button (OK) and answers nothing. */
  notice?: boolean;
  /** A question with a text answer (replaces the browser's prompt box). */
  prompt?: { label: string; defaultValue: string; required: boolean };
  resolve: (ok: boolean, text?: string) => void;
}
export interface ConfirmOptions { title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean }

type Listener = (req: ConfirmRequest) => void;
let listener: Listener | null = null;
let nextId = 1;

export function registerConfirmHost(l: Listener | null) { listener = l; }

const DESTRUCTIVE = /^\s*(delete|remove|revoke|disconnect|clear|unlink|stop|cancel|turn off|switch off|discard|reopen|leave)\b/i;

/** The words on the buttons, taken from the question: "Delete this bill?" confirms with "Delete". */
export function confirmWording(message: string, o: ConfirmOptions = {}) {
  const first = (message.match(/^\s*([A-Za-z]+(?: off)?)/)?.[1] || '').toLowerCase();
  const danger = o.danger ?? DESTRUCTIVE.test(message);
  const verb = first ? first.charAt(0).toUpperCase() + first.slice(1) : 'Confirm';
  return {
    danger,
    title: o.title ?? (danger ? 'Are you sure?' : 'Please confirm'),
    confirmLabel: o.confirmLabel ?? (danger && verb.length <= 12 ? verb : 'Continue'),
    cancelLabel: o.cancelLabel ?? (danger ? 'Keep it' : 'Cancel')
  };
}

export function appConfirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise<boolean>(resolve => {
    if (!listener) { resolve(false); return; }
    listener({ id: nextId++, message, ...confirmWording(message, options), resolve });
  });
}

/** The app's own notice, replacing the browser's alert(). Resolves when the person presses OK (or Escape). */
export function appAlert(message: string, options: { title?: string; okLabel?: string } = {}): Promise<void> {
  return new Promise<void>(resolve => {
    if (!listener) { resolve(); return; }
    listener({ id: nextId++, message, title: options.title ?? 'Please note', confirmLabel: options.okLabel ?? 'OK', cancelLabel: '', danger: false, notice: true, resolve: () => resolve() });
  });
}

/** The app's own text question, replacing the browser's prompt(). Resolves the typed text, or null if cancelled. */
export function appPrompt(message: string, options: { title?: string; defaultValue?: string; label?: string; confirmLabel?: string; required?: boolean } = {}): Promise<string | null> {
  return new Promise<string | null>(resolve => {
    if (!listener) { resolve(null); return; }
    listener({
      id: nextId++, message, title: options.title ?? 'Please answer', confirmLabel: options.confirmLabel ?? 'Continue', cancelLabel: 'Cancel', danger: false,
      prompt: { label: options.label ?? 'Your answer', defaultValue: options.defaultValue ?? '', required: options.required ?? false },
      resolve: (ok, text) => resolve(ok ? (text ?? '') : null)
    });
  });
}

// The "+ New" button: a short menu of the things people create most, from any screen.
// Pure, so it can be tested. The screens are the app's tab ids. The button only opens the same
// forms the screens already have; it creates nothing itself, and read-only (viewer) books have none.

export type QuickId = 'invoice' | 'quote' | 'client' | 'expense' | 'money-in' | 'receipt';

export interface QuickAction {
  id: QuickId;
  label: string;
  hint: string;
  /** Screen to open. */
  tab: 'billing' | 'clients' | 'services';
  /** For documents: the composer action the Billing screen already understands. */
  doc?: 'NEW_INVOICE' | 'NEW_QUOTE';
  /** For other forms: the id the target screen opens its form for. */
  launch?: 'new-client' | 'new-expense' | 'new-receipt' | 'money-in';
}

export const QUICK_ACTIONS: QuickAction[] = [
  { id: 'invoice', label: 'Invoice', hint: 'Bill a client', tab: 'billing', doc: 'NEW_INVOICE' },
  { id: 'quote', label: 'Quote', hint: 'Price a job', tab: 'billing', doc: 'NEW_QUOTE' },
  { id: 'client', label: 'Client', hint: 'Add a person or company', tab: 'clients', launch: 'new-client' },
  { id: 'expense', label: 'Expense', hint: 'Money out: log a cost', tab: 'services', launch: 'new-expense' },
  { id: 'money-in', label: 'Money in', hint: 'Record money you received', tab: 'services', launch: 'money-in' },
  { id: 'receipt', label: 'Receipt photo', hint: 'Snap a receipt to read it', tab: 'services', launch: 'new-receipt' }
];

/** The actions to offer: only for screens the person can see, and none in read-only books. */
export function quickActions(visibleTabs: string[], role: 'owner' | 'editor' | 'viewer' = 'owner'): QuickAction[] {
  if (role === 'viewer') return [];
  const on = new Set(visibleTabs);
  return QUICK_ACTIONS.filter(a => on.has(a.tab));
}

/** Where the button is shown: screens you browse. Not Billing (it has its own New buttons and a composer with bottom controls),
 * the assistant (chat input), settings or the marketplace screens. */
const SHOW_ON = new Set(['dashboard', 'clients', 'services', 'projects', 'catalogue']);
export function quickCreateVisible(tab: string): boolean {
  return SHOW_ON.has(tab);
}

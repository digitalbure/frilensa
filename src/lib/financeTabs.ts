// Finance (bookkeeping) sub-screens, grouped so the row of ten tabs becomes three groups of three or four.
// Pure, so it can be tested. The sub-screen ids are the ones the screen already uses.

export type FinanceTab = 'pnl' | 'vat' | 'reports' | 'bills' | 'contractors' | 'payroll' | 'accounts' | 'ledger' | 'reconciler' | 'rates';

export interface FinanceGroup { id: 'reports' | 'pay' | 'books'; label: string; tabs: Array<{ id: FinanceTab; label: string }> }

export const FINANCE_GROUPS: FinanceGroup[] = [
  { id: 'reports', label: 'Reports', tabs: [{ id: 'pnl', label: 'P&L and expenses' }, { id: 'vat', label: 'VAT return' }, { id: 'reports', label: 'Reports' }] },
  { id: 'pay', label: 'Pay and bills', tabs: [{ id: 'bills', label: 'Bills' }, { id: 'contractors', label: 'Contractors' }, { id: 'payroll', label: 'Payroll' }] },
  { id: 'books', label: 'Books', tabs: [{ id: 'accounts', label: 'Accounts' }, { id: 'ledger', label: 'Ledger' }, { id: 'reconciler', label: 'Reconcile' }, { id: 'rates', label: 'Currencies' }] }
];

export const FINANCE_TABS: FinanceTab[] = FINANCE_GROUPS.flatMap(g => g.tabs.map(t => t.id));

export const isFinanceTab = (v: unknown): v is FinanceTab => typeof v === 'string' && (FINANCE_TABS as string[]).includes(v);

/** The group a sub-screen belongs to. */
export const groupOf = (tab: FinanceTab): FinanceGroup => FINANCE_GROUPS.find(g => g.tabs.some(t => t.id === tab)) || FINANCE_GROUPS[0];

/** A remembered value is used only if it names a real sub-screen; anything else falls back to the first one. */
export const cleanFinanceTab = (v: unknown): FinanceTab => (isFinanceTab(v) ? v : 'pnl');

/** Switching group opens the sub-screen last used in that group, or its first. */
export function tabForGroup(group: FinanceGroup['id'], lastByGroup: Partial<Record<FinanceGroup['id'], FinanceTab>>): FinanceTab {
  const g = FINANCE_GROUPS.find(x => x.id === group) || FINANCE_GROUPS[0];
  const last = lastByGroup[g.id];
  return last && g.tabs.some(t => t.id === last) ? last : g.tabs[0].id;
}

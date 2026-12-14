// Simple mode and Accountant mode. Simple mode (the default for new businesses) shows only what a small
// business needs every week: Home, quotes and invoices, clients, expenses, the catalogue and tax. Accountant
// mode shows everything. Switching changes only what is shown, never the data, and never grants or removes access.
//
// Existing workspaces have no `viewMode`, so they stay in Accountant mode exactly as they were.
// A team member or accountant invited into someone's books keeps their own choice on their own device, and
// starts in Accountant mode there.

export type ViewMode = 'simple' | 'accountant';

export interface ViewModeInput {
  /** `userProfile.viewMode` of the books being looked at. */
  stored?: string | null;
  /** This device's own choice (used in shared books). */
  override?: string | null;
  /** True when looking at someone else's books as a team member or accountant. */
  shared?: boolean;
}

const clean = (v: unknown): ViewMode | undefined => (v === 'simple' || v === 'accountant' ? v : undefined);

export function effectiveViewMode({ stored, override, shared }: ViewModeInput): ViewMode {
  if (shared) return clean(override) || 'accountant';
  return clean(override) || clean(stored) || 'accountant';
}

/** Main screens Simple mode shows. Quotes and invoices share one screen; "services" is Expenses and tax. */
export const SIMPLE_TABS = ['dashboard', 'billing', 'clients', 'catalogue', 'services', 'settings'];

export const simpleTabVisible = (tab: string) => SIMPLE_TABS.includes(tab);

/** The names the navigation uses in Simple mode. */
export const SIMPLE_TAB_LABELS: Record<string, string> = { billing: 'Quotes and invoices', catalogue: 'Catalogue', services: 'Expenses and tax' };

/** The Finance sub-screens Simple mode keeps: expenses and the tax owed. */
export const SIMPLE_FINANCE_TABS = ['pnl', 'vat'] as const;
export const SIMPLE_FINANCE_LABELS: Record<string, string> = { pnl: 'Expenses', vat: 'Tax' };

/** Words Accountant mode uses, and the plain ones Simple mode shows instead. Longest first so phrases win. */
const PLAIN: Array<[RegExp, string]> = [
  [/\bunlinked payments?\b/gi, 'payments not matched to an invoice'],
  [/\bmissing Ledger lines?\b/gi, 'money not recorded yet'],
  [/\bLedger lines?\b/gi, 'money record'],
  [/\bhome amounts?\b/gi, 'amount in FJD'],
  [/\bunlinked\b/gi, 'not matched'],
  [/\btrial balance\b/gi, 'account totals'],
  [/\bgeneral ledger\b/gi, 'every money entry'],
  [/\bledger entries\b/gi, 'money entries'],
  [/\bdouble-entry\b/gi, 'two-sided'],
  [/\bdebits?\b/gi, 'money out of the account'],
  [/\bcredits?\b(?! note)/gi, 'money into the account'],
  [/\bjournal\b/gi, 'books'],
  [/\bLedger\b/g, 'money records']
];

/** Rewrites bookkeeping words into plain ones for Simple mode. */
export function plain(text: string, simple: boolean): string {
  if (!simple) return text;
  return PLAIN.reduce((t, [re, to]) => t.replace(re, to), text);
}

/**
 * The view mode the setup wizard may write. Only a brand-new workspace (no businesses, never set up, no mode chosen) starts in
 * Simple mode. Anything that already has a profile keeps exactly the mode it has (or none, which shows Accountant mode):
 * the wizard must never choose a mode for an existing business.
 */
export function viewModeForSetup(existing: { businesses?: unknown[]; onboardingCompleted?: boolean; userProfile?: { viewMode?: string; onboardingCompleted?: boolean } | null } | null | undefined): ViewMode | undefined {
  const kept = clean(existing?.userProfile?.viewMode);
  if (kept) return kept;
  const isNew = !(existing?.businesses?.length) && !existing?.onboardingCompleted && !existing?.userProfile?.onboardingCompleted;
  return isNew ? 'simple' : undefined;
}

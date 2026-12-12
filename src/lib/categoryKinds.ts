// Income and spending categories are different lists. A suggestion for a money-in entry must be an income category,
// one for a cost must be a spending category, and a suggestion only ever fills a field the person hasn't chosen.

export type EntryKind = 'income' | 'expense';

export const INCOME_DEFAULT = 'Consulting Revenue';
export const EXPENSE_DEFAULT = 'Other Expense';

export const isIncomeCategory = (c: string | undefined | null): boolean => /revenue|income|sales|takings/i.test(c || '');

/** The choices of the entry's own kind. */
export const categoriesFor = (kind: EntryKind, options: readonly string[]): string[] =>
  options.filter(o => isIncomeCategory(o) === (kind === 'income'));

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * The category to fill in from a suggestion, or null to leave the field alone: the suggestion must be one of the
 * entry's own kind, and the person must not have chosen a category themselves.
 */
export function suggestionToApply(opts: { kind: EntryKind; suggested?: string | null; options: readonly string[]; touched: boolean }): string | null {
  const s = (opts.suggested || '').trim();
  if (!s || opts.touched) return null;
  const match = opts.options.find(o => key(o) === key(s)) ?? s;
  return isIncomeCategory(match) === (opts.kind === 'income') ? match : null;
}

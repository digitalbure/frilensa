// The one list of categories and payment methods every form and filter uses,
// plus whatever values already exist on the person's records. A record can
// always be edited and filtered by the value it holds, even when that value
// came from an import, an older version or a bill.
import { optionsWithCurrent } from './formOptions';

export const EXPENSE_CATEGORIES: readonly string[] = [
  'Office Supplies', 'Internet & Utilities', 'Software SaaS', 'Travel & Transport', 'Meals & Entertainment',
  'Electricity & Utilities', 'Hardware & Equipment', 'Tax & Licensing', 'Subcontractors', 'Wages & Salaries',
  'Marketing & Ads', 'Rent', 'Materials', 'Other Expense',
];

export interface PaymentMethodChoice { value: string; label: string }

export const PAYMENT_METHODS: readonly PaymentMethodChoice[] = [
  { value: 'Vodafone M-PAiSA', label: 'Vodafone M-PAiSA' },
  { value: 'Digicel MyCash', label: 'Digicel MyCash' },
  { value: 'Cash', label: 'Cash' },
  { value: 'BSP Fiji', label: 'BSP Fiji' },
  { value: 'ANZ Fiji', label: 'ANZ Fiji' },
  { value: 'Westpac Fiji', label: 'Westpac Fiji' },
  { value: 'HFC Bank', label: 'HFC Bank' },
  { value: 'Credit Card', label: 'Credit or debit card' },
  { value: 'Bank Transfer', label: 'Bank transfer' },
  { value: 'Cheque', label: 'Cheque' },
];

const seen = (records: ReadonlyArray<Record<string, any>> | undefined, key: string): string[] => {
  const out: string[] = [];
  for (const r of records ?? []) {
    const v = typeof r?.[key] === 'string' ? r[key].trim() : '';
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
};

/** Standard categories, then any other category already used on a record, then the current value. */
export function categoryChoices(records: ReadonlyArray<Record<string, any>> | undefined, current?: string | null): string[] {
  let list: string[] = [...EXPENSE_CATEGORIES];
  for (const c of seen(records, 'category')) if (!list.includes(c)) list.push(c);
  return optionsWithCurrent(list, current);
}

/** Standard methods, then any other method already used on a record, then the current value. */
export function paymentMethodChoices(records: ReadonlyArray<Record<string, any>> | undefined, current?: string | null): PaymentMethodChoice[] {
  const list: PaymentMethodChoice[] = [...PAYMENT_METHODS];
  const add = (v: string) => { if (v && !list.some(m => m.value === v)) list.push({ value: v, label: v }); };
  for (const m of seen(records, 'paymentMethod')) add(m);
  add((current ?? '').trim());
  return list;
}

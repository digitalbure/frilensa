import type { Transaction } from '../types';

/**
 * How VAT applies to a hand-entered ledger line (Bookkeeping → Ledger). Standard-rated lines carry the VAT
 * included in the amount; zero-rated, exempt and out-of-scope lines carry none. Lines made from an invoice
 * or payment take their VAT from the document, so they are changed there, not here.
 */
export type VatTreatment = 'standard' | 'zero_rated' | 'exempt' | 'out_of_scope';

export const VAT_TREATMENTS: { id: VatTreatment; label: string; hint: string }[] = [
  { id: 'standard', label: 'Standard rate', hint: 'VAT is included in the amount' },
  { id: 'zero_rated', label: 'Zero-rated (0%)', hint: 'A taxable sale at 0%, such as exports' },
  { id: 'exempt', label: 'Exempt', hint: 'No VAT charged, and not a taxable sale' },
  { id: 'out_of_scope', label: 'Out of scope', hint: 'Outside Fiji VAT, such as an overseas sale or a loan' }
];

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The VAT inside a gross amount (a positive number) at the given rate; 0 for anything but standard. */
export function vatForTreatment(gross: number, treatment: VatTreatment, ratePercent: number): number {
  if (treatment !== 'standard') return 0;
  const g = Math.abs(gross);
  return r2(g - g / (1 + Math.max(0, ratePercent) / 100));
}

/** What a line is treated as: the saved choice, otherwise standard if it carries VAT and zero-rated if not. */
export function treatmentOf(t: Pick<Transaction, 'vatTreatment' | 'vatAmount'>): VatTreatment {
  return t.vatTreatment ?? ((t.vatAmount || 0) > 0 ? 'standard' : 'zero_rated');
}

/** True when the line's VAT is worked out from its own amount (not from an invoice, payment or bill). */
export function isEditableVatLine(t: Transaction): boolean {
  return !t.documentId && !t.expenseId && !t.accountId?.startsWith('__') && t.category !== 'Provisional Tax Withheld';
}

/** The line with a new VAT treatment and the VAT worked out from it. Lines that follow a document are returned unchanged. */
export function withVatTreatment(t: Transaction, treatment: VatTreatment, ratePercent: number): Transaction {
  if (!isEditableVatLine(t)) return t;
  const vat = vatForTreatment(t.amount, treatment, ratePercent);
  const next: Transaction = { ...t, vatTreatment: treatment, vatAmount: vat };
  if (treatment !== 'standard' && next.isVatClaimable) next.isVatClaimable = false;
  return next;
}

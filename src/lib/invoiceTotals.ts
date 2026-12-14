import type { CRMDocument, DocumentItem } from '../types';
import { cents, cleanDiscount, beforeTaxDiscount, afterTaxDiscount, roundingFor } from './documentAdjustments';

// Reimbursable expenses on invoices. A reimbursement line passes a cost on to the client; by
// default no VAT, taxes or percentage fees are charged on it, unless the line is marked taxable.

export const isReimbursement = (it: Pick<DocumentItem, 'kind'>) => it.kind === 'reimbursement';

/** Lines that taxes and percentage fees are charged on. */
export const isTaxableLine = (it: DocumentItem) => !isReimbursement(it) || it.taxable === true;

/** Lines VAT is charged on: taxable lines whose own VAT code (if any) is Standard. A line with another code carries no VAT. */
export const isVatLine = (it: DocumentItem) => isTaxableLine(it) && (!it.vatCode || it.vatCode === 'standard');

const r2 = (n: number) => Math.round(n * 100) / 100;

export function lineTotals(items: DocumentItem[]) {
  const subtotal = items.reduce((s, it) => s + (it.total || 0), 0);
  const taxableBase = items.filter(isTaxableLine).reduce((s, it) => s + (it.total || 0), 0);
  /** What VAT is worked out on: the taxable base without the lines coded Zero-rated, Exempt or Out of scope. Same as taxableBase when no line has its own code. */
  const vatBase = items.filter(isVatLine).reduce((s, it) => s + (it.total || 0), 0);
  const reimbursements = items.filter(isReimbursement).reduce((s, it) => s + (it.total || 0), 0);
  const reimbursementsNoVat = items.filter(it => isReimbursement(it) && !it.taxable).reduce((s, it) => s + (it.total || 0), 0);
  /** Cost recovered from the client (reimbursement totals less any markup). */
  const recoveredCost = items.filter(isReimbursement).reduce((s, it) => s + Math.min(it.total || 0, it.costAmount ?? it.total ?? 0), 0);
  return { subtotal: r2(subtotal), taxableBase: r2(taxableBase), vatBase: r2(vatBase), reimbursements: r2(reimbursements), reimbursementsNoVat: r2(reimbursementsNoVat), recoveredCost: r2(recoveredCost) };
}

/** Invoice lines for expenses being billed to a client. */
export function reimbursementLines(
  expenses: { id: string; date: string; vendor: string; description?: string; amount: number; receiptFile?: { id: string; name: string } }[],
  { markupPercent = 0, chargeVat = false }: { markupPercent?: number; chargeVat?: boolean } = {}
): DocumentItem[] {
  return expenses.map(e => {
    const total = r2(e.amount * (1 + markupPercent / 100));
    return {
      id: `item-exp-${e.id}`,
      kind: 'reimbursement',
      expenseId: e.id,
      name: e.vendor,
      description: [e.date, e.description && e.description !== e.vendor ? e.description : ''].filter(Boolean).join(' · '),
      quantity: 1,
      rate: total,
      total,
      costAmount: r2(e.amount),
      taxable: chargeVat,
      receiptFileId: e.receiptFile?.id,
      receiptFileName: e.receiptFile?.name
    };
  });
}

/**
 * Keeps expenses' "billed on" links in step with a saved invoice: expenses on its reimbursement
 * lines point at it; ones removed from it are released for billing again.
 */
export function linkBilledExpenses<E extends { id: string; billedDocumentId?: string }>(expenses: E[], documentId: string, items: DocumentItem[] | null): E[] {
  const billed = new Set((items || []).filter(isReimbursement).map(it => it.expenseId).filter(Boolean) as string[]);
  let changed = false;
  const next = expenses.map(e => {
    if (billed.has(e.id) && e.billedDocumentId !== documentId) {
      changed = true;
      return { ...e, billedDocumentId: documentId, updatedAt: new Date().toISOString() };
    }
    if (!billed.has(e.id) && e.billedDocumentId === documentId) {
      changed = true;
      // Empty rather than removed: the cloud merge keeps fields a newer copy leaves out.
      return { ...e, billedDocumentId: '', updatedAt: new Date().toISOString() };
    }
    return e;
  });
  return changed ? next : expenses;
}

/**
 * Recomputes a document's totals after its lines change, keeping its taxes and fees: percentage
 * charges are re-applied to the taxable base, flat ones stay as they are. Tax-exempt documents
 * (or `taxOff`) get no VAT.
 */
/**
 * Works a document's taxes, fees, discount, rounding and total out again for new lines.
 * - Normally a percentage discount is re-applied to the new lines, an amount discount and a
 *   "nearest $10"-style rounding are kept, and a "set the total to $X" rounding is dropped (the lines
 *   changed, so the old figure no longer applies).
 * - With `keepAdjustments` (a final invoice less deposits), the discount and rounding keep their
 *   amounts, so the deposit and final invoices add up to the quote.
 */
export function recalcDocumentTotals<D extends Pick<CRMDocument, 'items' | 'vatRate' | 'appliedTaxes' | 'appliedFees' | 'isTaxExempt' | 'discount' | 'roundingAdjustment' | 'roundingRule'>>(
  doc: D, items: DocumentItem[], taxOff = false, { keepAdjustments = false }: { keepAdjustments?: boolean } = {}
) {
  const { subtotal, taxableBase: lineTaxableBase, vatBase: lineVatBase } = lineTotals(items);
  const rule = cleanDiscount(doc.discount);
  const kept = keepAdjustments && doc.discount ? { ...rule!, type: 'amount' as const, value: doc.discount.amount } : rule;
  const before = beforeTaxDiscount(kept, subtotal);
  const taxableBase = cents(lineTaxableBase * before.factor);
  const vatBase = cents(lineVatBase * before.factor); // lines with a non-Standard code of their own carry no VAT
  const noTax = taxOff || doc.isTaxExempt === true;
  const isVatTax = (t: { id: string; name: string }) => t.id === 'ptax-1' || t.name.toLowerCase().includes('vat');
  const reapply = (c: { rateType: 'percentage' | 'flat'; rate: number; amount: number }, base = taxableBase) =>
    c.rateType === 'percentage' ? cents(base * c.rate / 100) : c.amount;
  const appliedFees = (doc.appliedFees || []).map(f => ({ ...f, amount: reapply(f) }));
  const appliedTaxes = noTax ? [] : (doc.appliedTaxes || []).map(t => ({ ...t, amount: reapply(t, isVatTax(t) ? vatBase : taxableBase) }));
  const vatTax = appliedTaxes.find(isVatTax);
  const vatRate = noTax ? 0 : (vatTax ? vatTax.rate : doc.vatRate || 0);
  const vatAmount = noTax ? 0 : (vatTax ? vatTax.amount : cents(vatBase * vatRate / 100));
  const taxTotal = appliedTaxes.length ? cents(appliedTaxes.reduce((s, t) => s + t.amount, 0)) : vatAmount;
  const feeTotal = cents(appliedFees.reduce((s, f) => s + f.amount, 0));
  const taxed = cents(subtotal - before.amount + taxTotal + feeTotal);
  const afterAmount = afterTaxDiscount(kept, taxed);
  const beforeRounding = cents(taxed - afterAmount);
  const roundingRule = keepAdjustments ? undefined : doc.roundingRule?.mode === 'step' ? doc.roundingRule : undefined;
  const roundingAdjustment = keepAdjustments
    ? (doc.roundingAdjustment || 0)
    : roundingRule?.mode === 'step' ? roundingFor(beforeRounding, { step: roundingRule.step, direction: roundingRule.direction }) : 0;
  const discount = rule ? { ...rule, amount: rule.timing === 'before_tax' ? before.amount : afterAmount } : undefined;
  return {
    items, subtotal, vatRate, vatAmount,
    ...(doc.appliedTaxes ? { appliedTaxes, taxTotal } : {}),
    ...(doc.appliedFees ? { appliedFees, feeTotal } : {}),
    discount,
    roundingAdjustment: roundingAdjustment || undefined,
    roundingRule,
    total: cents(beforeRounding + roundingAdjustment)
  };
}

/**
 * A tax or fee's label with its rate, e.g. "ECAL (5%)" or "Handling fee ($10)". Names that already
 * include the rate (VAT is stored as "Fiji VAT (12.5%)") aren't given it twice.
 */
export function chargeLabel(c: { name: string; rate: number; rateType?: 'percentage' | 'flat' | string }) {
  const rate = c.rateType === 'flat' ? `$${c.rate}` : `${c.rate}%`;
  return c.name.includes(rate) ? c.name : `${c.name} (${rate})`;
}

/**
 * How tax should be set when a saved document is opened for editing. A document saved without tax stays without tax:
 * older ones carry no list of taxes, so "nothing listed" must not turn VAT back on. Only a document that really charged VAT
 * (or listed its taxes) opens with tax on.
 */
export function taxStateForDoc(doc: Pick<CRMDocument, 'isTaxExempt' | 'appliedTaxes' | 'vatAmount' | 'total'>, taxSettingOn: boolean): { exempt: boolean; taxIds: string[] } {
  if (!taxSettingOn || doc.isTaxExempt === true) return { exempt: true, taxIds: [] };
  if (doc.appliedTaxes && doc.appliedTaxes.length > 0) return { exempt: false, taxIds: doc.appliedTaxes.map(t => t.id) };
  if ((doc.vatAmount || 0) > 0) return { exempt: false, taxIds: ['ptax-1'] };
  return { exempt: true, taxIds: [] };
}

/** The wording shown before a save that changes a document's total. Empty when the total is unchanged. */
export function totalChangeMessage(oldTotal: number | undefined, newTotal: number, currency: string): string {
  if (oldTotal === undefined || Math.abs(oldTotal - newTotal) < 0.005) return '';
  const f = (n: number) => `${currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `Total will change from ${f(oldTotal)} to ${f(newTotal)}.`;
}

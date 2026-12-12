import type { Transaction } from '../types';

export type ExtraKind = 'expense_refund' | 'tip' | 'overpayment' | 'fx';
export const EXTRA_KINDS: { id: ExtraKind; label: string; category: string }[] = [
  { id: 'expense_refund', label: 'Refund of expenses (e.g. an airfare)', category: 'Other Income' },
  { id: 'tip', label: 'Tip or extra payment', category: 'Other Income' },
  { id: 'overpayment', label: 'Overpayment to return to the client', category: 'Other Income' },
  { id: 'fx', label: 'Exchange rate difference', category: 'Other Income' },
];

/** The Ledger line for money received on top of an invoice: its own line, no VAT, not linked to the invoice. */
export function extraLine(o: { id: string; date: string; amount: number; kind: ExtraKind; docNumber: string; bankName?: string; paymentMethod?: string; accountId?: string; businessId?: string; clientId?: string; projectId?: string }): Transaction {
  const label = EXTRA_KINDS.find(k => k.id === o.kind)!;
  return {
    id: o.id, date: o.date, amount: o.amount, category: label.category, status: 'reconciled', confidence: 100,
    description: `${label.label.split(' (')[0]} received with INVOICE #${o.docNumber}`,
    bankName: o.bankName, paymentMethod: o.paymentMethod, accountId: o.accountId, businessId: o.businessId, clientId: o.clientId, projectId: o.projectId,
    vatAmount: 0, vatTreatment: 'out_of_scope',
    ...(o.kind === 'overpayment' ? { notes: 'Owed back to the client.' } : {}),
  } as Transaction;
}

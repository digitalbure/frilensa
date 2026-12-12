import type { CRMData, CRMDocument } from '../types';
import { suggestDocumentNumber } from './documentNumbers';
import { balanceDueOf, withPaymentTotals } from './documentPayments';

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface PaymentPreview {
  /** Paid including this payment, the invoice total, and what is left. */
  paidAfter: number;
  total: number;
  balanceAfter: number;
  settles: boolean;
  /** "Paid 500.00 of 1,125.00, balance 625.00" */
  summary: string;
  /** What saving will do, in plain words. Nothing is ever emailed from here. */
  happens: string;
  receiptNumber: string;
}

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** What recording this payment will do, said before it is saved. `amount` is in the invoice's currency. */
export function previewPayment(data: CRMData, doc: CRMDocument, amount: number, opts: { logToLedger: boolean }): PaymentPreview {
  const total = r2(Number(doc.total) || 0);
  const owedNow = balanceDueOf(withPaymentTotals(doc));
  const paidBefore = r2(total - owedNow);
  const pay = Number.isFinite(amount) && amount > 0 ? r2(Math.min(amount, owedNow)) : 0;
  const paidAfter = r2(paidBefore + pay);
  const balanceAfter = r2(Math.max(0, total - paidAfter));
  const settles = pay > 0 && balanceAfter < 0.005;
  const receiptNumber = suggestDocumentNumber(data, 'receipt', doc.businessId) || `REC-${doc.documentNumber}`;
  const steps = [
    `Marks the invoice ${settles ? 'Paid' : 'Part paid'}`,
    `creates receipt ${receiptNumber}`,
    opts.logToLedger ? 'adds a Ledger line' : 'adds no Ledger line (you switched that off)'
  ];
  return {
    paidAfter, total, balanceAfter, settles,
    summary: `Paid ${money(paidAfter)} of ${money(total)}, balance ${money(balanceAfter)}`,
    happens: `${steps.join(', ')}. Nothing is emailed.`,
    receiptNumber
  };
}

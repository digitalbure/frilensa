import type { CRMData, Transaction } from '../types';
import { isEditableVatLine, isInvoicePaymentLine, withPaymentVatTreatment, withVatTreatment, treatmentOf, type VatTreatment } from './vatTreatment';
import { syncPaymentHomeFromLedger } from './ledgerGaps';

export interface LedgerEditPatch {
  date?: string;
  description?: string;
  /** Home-currency amount; the sign is kept (money in is positive). */
  amount?: number;
  category?: string;
  /** '' takes the account off. */
  accountId?: string;
  vatTreatment?: VatTreatment;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** A plain-words list of what changed, for History. */
export function describeLedgerEdit(before: Transaction, after: Transaction): string[] {
  const out: string[] = [];
  if (before.date !== after.date) out.push(`date ${before.date} → ${after.date}`);
  if (before.amount !== after.amount) out.push(`amount ${before.amount.toFixed(2)} → ${after.amount.toFixed(2)}`);
  if (before.category !== after.category) out.push(`category ${before.category} → ${after.category}`);
  if ((before.accountId || '') !== (after.accountId || '')) out.push('account changed');
  if ((before.vatAmount || 0) !== (after.vatAmount || 0)) out.push(`VAT ${(before.vatAmount || 0).toFixed(2)} → ${(after.vatAmount || 0).toFixed(2)}`);
  if (before.description !== after.description) out.push('description changed');
  return out;
}

/**
 * Edits one Ledger line. The line keeps its links (invoice, payment, bill). VAT is worked out again from the treatment and the new amount.
 * A line that records one payment on an invoice also brings that payment's home amount in line, and a payment keeps its account.
 * Returns the data unchanged, with a reason, when the edit isn't allowed.
 */
export function editLedgerLine(data: CRMData, txId: string, patch: LedgerEditPatch, vatRatePercent: number): { data: CRMData; error?: string; changes: string[] } {
  const tx = (data.transactions || []).find(t => t.id === txId);
  if (!tx) return { data, error: 'That Ledger line was not found.', changes: [] };
  if (patch.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(patch.date)) return { data, error: 'Enter a real date.', changes: [] };
  if (patch.amount !== undefined && (!Number.isFinite(patch.amount) || patch.amount === 0)) return { data, error: 'Enter an amount that is not zero.', changes: [] };
  if (patch.description !== undefined && !patch.description.trim()) return { data, error: 'Add a description.', changes: [] };
  if (tx.amount !== 0 && patch.amount !== undefined && Math.sign(patch.amount) !== Math.sign(tx.amount)) return { data, error: 'The amount keeps its direction: money in stays in, money out stays out.', changes: [] };

  let next: Transaction = { ...tx };
  if (patch.date !== undefined) next.date = patch.date;
  if (patch.description !== undefined) next.description = patch.description.trim();
  if (patch.category !== undefined && patch.category.trim()) next.category = patch.category.trim();
  if (patch.accountId !== undefined) { if (patch.accountId) next.accountId = patch.accountId; else delete next.accountId; }
  if (patch.amount !== undefined) next.amount = r2(patch.amount);

  // VAT again from the treatment and the (possibly new) amount.
  const treatment = patch.vatTreatment ?? treatmentOf(tx);
  if (patch.amount !== undefined || patch.vatTreatment !== undefined) {
    const doc = isInvoicePaymentLine(next) ? data.documents.find(d => d.id === next.documentId) : undefined;
    if (doc) next = withPaymentVatTreatment(next, doc, treatment);
    else if (isEditableVatLine(next)) next = withVatTreatment(next, treatment, vatRatePercent);
  }
  const changes = describeLedgerEdit(tx, next);
  if (!changes.length) return { data, changes };

  let out: CRMData = { ...data, transactions: (data.transactions || []).map(t => t.id === txId ? next : t) };
  // A payment keeps showing its account if the line later loses it, and follows the line's amount.
  if (next.documentId) out = syncPaymentHomeFromLedger(out, [txId]);
  return { data: out, changes };
}

import type { CRMDocument } from '../types';
import { paymentsOf, balanceDueOf } from './documentPayments';
import { PACK_CURRENCY } from './countryPack';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * What to tell the person after recording a payment. Built from the payment that was saved on the invoice
 * (the one that was not there before), never from what was typed or the balance left, so the message can't
 * disagree with the record.
 */
export function paymentSavedMessage(before: CRMDocument, after: CRMDocument | undefined, receiptNumber?: string): string {
  if (!after) return 'Payment recorded.';
  const cur = after.currency || PACK_CURRENCY;
  const had = new Set(paymentsOf(before).map(p => p.id));
  const added = paymentsOf(after).filter(p => !had.has(p.id));
  const amount = added.reduce((s, p) => s + (p.amount || 0), 0);
  const owed = balanceDueOf(after);
  const parts = [`Recorded ${cur} ${money(amount)} on ${after.documentNumber}`];
  parts.push(owed > 0.005 ? `${cur} ${money(owed)} still owed` : 'now paid in full');
  if (receiptNumber) parts.push(`receipt ${receiptNumber} created`);
  return parts.join(', ') + '.';
}

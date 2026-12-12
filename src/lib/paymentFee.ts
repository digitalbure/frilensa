import type { Transaction } from '../types';

/**
 * A read-only note about a foreign payment's bank fee and what reached the account, taken from the Ledger line.
 * It is for reading only: the Ledger amount, the journal (fees go to "fx_fees") and every report stay as they are.
 */
export function feeNote(tx: Pick<Transaction, 'bankFee' | 'netReceived' | 'exchangeRate' | 'currency' | 'originalAmount'> | undefined, home = 'FJD'): string {
  if (!tx) return '';
  const n = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const parts: string[] = [];
  if (tx.netReceived !== undefined && tx.netReceived > 0) parts.push(`${home} ${n(tx.netReceived)} received`);
  if (tx.bankFee && tx.bankFee > 0) parts.push(`bank fee ${home} ${n(tx.bankFee)}`);
  if (tx.exchangeRate && tx.currency && tx.currency !== home) parts.push(`rate ${tx.exchangeRate}`);
  return parts.length && (tx.bankFee || (tx.currency && tx.currency !== home)) ? parts.join(' · ') : '';
}

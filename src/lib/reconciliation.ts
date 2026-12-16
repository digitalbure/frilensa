import type { CRMData, Transaction } from '../types';
import { paymentsOf } from './documentPayments';
import { ledgerEntryFor } from './paymentEdits';

// Reconciling a bank statement against the books. Read-only: it only reports what lines match, what might
// match, and what is left. Anything that would change the books is proposed separately (pending changes).

export interface StatementLine { date: string; description: string; amount: number; reference?: string }
export type Match =
  | { line: StatementLine; index: number; kind: 'in_ledger'; transactionId: string; confidence: 'exact' | 'near' }
  | { line: StatementLine; index: number; kind: 'invoice_payment'; documentId: string; documentNumber: string; paymentId: string; transactionId?: string; confidence: 'exact' | 'near' }
  | { line: StatementLine; index: number; kind: 'open_invoice'; documentId: string; documentNumber: string; balanceDue: number; confidence: 'amount_only' }
  | { line: StatementLine; index: number; kind: 'none' };

const day = (s: string) => Date.parse(String(s).slice(0, 10));
const near = (a: string, b: string, days: number) => Math.abs(day(a) - day(b)) / 86_400_000 <= days;
const cents = (n: number) => Math.round(n * 100);

/** Suggested matches for each statement line, best first. A line is matched to at most one thing, and a record to at most one line. */
export function suggestMatches(data: CRMData, lines: StatementLine[], accountId?: string): Match[] {
  const usedTx = new Set<string>();
  const usedPay = new Set<string>();
  const txs = (data.transactions || []).filter(t => !accountId || !t.accountId || t.accountId === accountId);
  const out: Match[] = [];
  lines.forEach((line, index) => {
    const amt = cents(line.amount);
    // 1. A Ledger line already recorded for this exact amount and date.
    const cand = txs.filter((t: Transaction) => !usedTx.has(t.id) && cents(t.amount) === amt && near(t.date, line.date, 5))
      .sort((a, b) => Math.abs(day(a.date) - day(line.date)) - Math.abs(day(b.date) - day(line.date)));
    if (cand.length) {
      const t = cand[0];
      usedTx.add(t.id);
      out.push({ line, index, kind: 'in_ledger', transactionId: t.id, confidence: t.date === line.date ? 'exact' : 'near' });
      return;
    }
    if (amt > 0) {
      // 2. A recorded payment on an invoice with no Ledger line yet.
      for (const d of data.documents) {
        if (d.type !== 'invoice') continue;
        for (const p of paymentsOf(d)) {
          if (usedPay.has(p.id) || cents(p.amountHome ?? p.amount) !== amt || !near(p.date, line.date, 5)) continue;
          usedPay.add(p.id);
          out.push({ line, index, kind: 'invoice_payment', documentId: d.id, documentNumber: d.documentNumber, paymentId: p.id, transactionId: ledgerEntryFor(data, d, p)?.id, confidence: p.date === line.date ? 'exact' : 'near' });
          return;
        }
      }
      // 3. An open invoice for exactly this amount: only a hint, nothing is recorded.
      const open = data.documents.filter(d => d.type === 'invoice' && d.status !== 'paid' && d.status !== 'draft' && d.status !== 'cancelled' && cents(Number(d.balanceDue ?? d.total)) === amt);
      if (open.length === 1) {
        out.push({ line, index, kind: 'open_invoice', documentId: open[0].id, documentNumber: open[0].documentNumber, balanceDue: Number(open[0].balanceDue ?? open[0].total), confidence: 'amount_only' });
        return;
      }
    }
    out.push({ line, index, kind: 'none' });
  });
  return out;
}

export const unmatched = (m: Match[]) => m.filter(x => x.kind === 'none' || x.kind === 'open_invoice');

export interface ReconciliationStatus {
  accountId: string | null; ledgerLines: number; reconciled: number; waitingToReconcile: number;
  paymentsWithoutLedgerLine: number; invoicesNotFullyPaid: number; oldestWaiting: string | null;
}

export function reconciliationStatus(data: CRMData, accountId?: string): ReconciliationStatus {
  const txs = (data.transactions || []).filter(t => !accountId || t.accountId === accountId);
  const waiting = txs.filter(t => t.status !== 'reconciled');
  let noLine = 0;
  for (const d of data.documents) if (d.type === 'invoice') for (const p of paymentsOf(d)) if (!ledgerEntryFor(data, d, p)) noLine++;
  return {
    accountId: accountId || null, ledgerLines: txs.length, reconciled: txs.length - waiting.length, waitingToReconcile: waiting.length,
    paymentsWithoutLedgerLine: noLine,
    invoicesNotFullyPaid: data.documents.filter(d => d.type === 'invoice' && (d.status === 'sent' || d.status === 'partial')).length,
    oldestWaiting: waiting.length ? waiting.map(t => t.date).sort()[0] : null
  };
}

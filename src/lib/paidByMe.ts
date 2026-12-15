import type { CRMData, ExpenseRecord } from '../types';
import { isBill } from './bills';
import { ownerAccountOf, paidByOf, claimableVatOf } from './expenseUse';
import { resolveAccount } from './accounts';
import { FILED_BEFORE } from './vatFilings';

// "Paid by me" (round 6 items 93 to 95): expenses paid with the owner's own card but still marked as paid by the
// business. Marking them "paid by owner" moves where the cost sits in the owner's account, never what the business
// earned or spent: money in, expenses and VAT stay as they are. Nothing before 2026 is ever offered.

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The payment method names a personal card ("Personal BSP card (owner-paid)", "my card", "own card"). */
export const mentionsPersonalCard = (method?: string) => /\b(personal|owner[- ]?paid|own card|my card|private)\b/i.test(method || '');

export interface PaidByCandidate { expense: ExpenseRecord }
export interface PaidByExcluded { expense: ExpenseRecord; reason: 'same_date_amount' | 'linked'; ledgerLine: { id: string; date: string; amount: number; description: string } }
export interface PaidByReview { candidates: ExpenseRecord[]; excluded: PaidByExcluded[]; hiddenBefore2026: number }

/**
 * Expenses on or after 2026-01-01 whose payment method mentions a personal card but whose `paidBy` is business.
 * An expense whose card payment is already in the Ledger as a SEPARATE line (same date and amount, or linked to the
 * expense) is left out and listed, so the owner's account is never counted twice.
 */
export function paidByReview(data: Pick<CRMData, 'expenses' | 'transactions'> & { bankAccounts?: any[] }, businessId?: string | null): PaidByReview {
  const accounts = data.bankAccounts || [];
  const txs = data.transactions || [];
  const out: PaidByReview = { candidates: [], excluded: [], hiddenBefore2026: 0 };
  for (const e of data.expenses || []) {
    if (businessId && e.businessId && e.businessId !== businessId) continue;
    if (paidByOf(e) !== 'business' || isBill(e) || e.bill?.voided || e.contractorPayment) continue;
    const own = txs.find(t => t.id === e.id);
    const personalAcct = resolveAccount(accounts, { accountId: own?.accountId || e.accountId, method: own?.bankName || e.paymentMethod, businessId: e.businessId })?.personal;
    if (!(mentionsPersonalCard(e.paymentMethod) || personalAcct)) continue;
    if (!e.date || e.date < FILED_BEFORE) { out.hiddenBefore2026++; continue; }
    const other = txs.find(t => t.id !== e.id && t.expenseId === e.id);
    const same = other ? undefined : txs.find(t => t.id !== e.id && !t.expenseId && !t.documentId && !t.ownerEntry && !t.transferId && t.amount < 0 && t.date === e.date && Math.abs(Math.abs(t.amount) - (e.amount || 0)) < 0.005);
    const line = other || same;
    if (line) out.excluded.push({ expense: e, reason: other ? 'linked' : 'same_date_amount', ledgerLine: { id: line.id, date: line.date, amount: line.amount, description: line.description } });
    else out.candidates.push(e);
  }
  return out;
}

/** The expenses with paidBy set to owner. Only ids in `ids` change; nothing else on them does. */
export function markPaidByOwner<T extends Pick<CRMData, 'expenses'>>(data: T, ids: string[]): T {
  const set = new Set(ids);
  return { ...data, expenses: (data.expenses || []).map(e => set.has(e.id) ? { ...e, paidBy: 'owner' as const } : e) };
}

export interface PaidByFigures { ownerBalance: number; moneyIn: number; expenses: number; vatClaimed: number }

/** The figures the owner checks: the owner's account moves or not; money in, expenses and VAT must not. */
export function paidByFigures(data: CRMData, businessId?: string | null): PaidByFigures {
  const inBiz = (x: { businessId?: string }) => !businessId || !x.businessId || x.businessId === businessId;
  const moneyIn = (data.transactions || []).filter(t => inBiz(t) && t.amount > 0 && !t.ownerEntry && !t.transferId && t.category !== 'Provisional Tax Withheld').reduce((s, t) => s + t.amount, 0);
  const exp = (data.expenses || []).filter(e => inBiz(e) && !e.bill?.voided);
  return {
    ownerBalance: ownerAccountOf(data as any, businessId).balance,
    moneyIn: r2(moneyIn),
    expenses: r2(exp.reduce((s, e) => s + (e.amount || 0), 0)),
    vatClaimed: r2(exp.reduce((s, e) => s + claimableVatOf(e), 0))
  };
}

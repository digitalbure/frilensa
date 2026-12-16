import type { CRMData, CRMDocument, Transaction } from '../types';

// Other income on a receipt (items 100 to 102). Money received alongside a sale that is NOT a sale: a reimbursement (a flight paid back)
// or other income (compensation). Each line is its own Ledger entry (positive, no VAT, not "takings", so it stays off the VAT return's
// sales and the journal books it to its own income account). The receipt lists the lines and shows the total received; the receipt's own
// total, VAT and the invoice it came from do not change. Pure; used by the app and by the pending change `income_add`.

export type OtherIncomeType = 'reimbursement' | 'other_income';
export interface OtherIncomeInput { type: OtherIncomeType; description: string; amount: number; date?: string }

const r2 = (n: number) => Math.round(n * 100) / 100;
export const OTHER_INCOME_LABEL: Record<OtherIncomeType, string> = { reimbursement: 'Reimbursement', other_income: 'Other income' };
export const MAX_OTHER_INCOME_LINES = 20;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** What was received in all: the receipt's own total plus its other-income lines. */
export const receiptReceivedTotal = (r: Pick<CRMDocument, 'total' | 'otherIncome'>) => r2((r.total || 0) + (r.otherIncome || []).reduce((s, l) => s + (l.amount || 0), 0));

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** Adds other-income lines. `receiptId` ties them to a receipt (optional). Refuses 2025 and earlier, a duplicate (same client, date, amount and description) and bad input. */
export function addOtherIncome(data: CRMData, input: { receiptId?: string; lines: OtherIncomeInput[]; accountId?: string; businessId?: string; clientId?: string; changeId?: string }): { data: CRMData; error?: string; added: Transaction[] } {
  const fail = (error: string) => ({ data, error, added: [] as Transaction[] });
  const lines = Array.isArray(input.lines) ? input.lines : [];
  if (!lines.length || lines.length > MAX_OTHER_INCOME_LINES) return fail(`Give between 1 and ${MAX_OTHER_INCOME_LINES} lines.`);
  const receipt = input.receiptId ? (data.documents || []).find(d => d.id === input.receiptId || d.documentNumber === input.receiptId) : undefined;
  if (input.receiptId && !receipt) return fail('That receipt was not found.');
  if (receipt && (receipt.type !== 'receipt' || receipt.status === 'cancelled')) return fail('Other income goes on a receipt that is not cancelled.');
  const businessId = receipt?.businessId || input.businessId || data.activeBusinessId;
  const clientId = receipt?.clientId || input.clientId || '';
  const account = input.accountId ? (data.bankAccounts || []).find(a => a.id === input.accountId) : undefined;
  if (input.accountId && !account) return fail('That money account was not found.');
  const made: Transaction[] = [];
  const mine = (t: Transaction) => t.otherIncomeType && (t.businessId || '') === (businessId || '');
  const clientOf = (t: Transaction) => t.receiptId ? (data.documents || []).find(d => d.id === t.receiptId)?.clientId || '' : '';
  for (const [i, l] of lines.entries()) {
    const n = i + 1, description = String(l.description ?? '').trim().slice(0, 300), amount = r2(Number(l.amount));
    const date = String(l.date || receipt?.issueDate || '').slice(0, 10);
    if (l.type !== 'reimbursement' && l.type !== 'other_income') return fail(`Line ${n}: type must be reimbursement or other_income.`);
    if (!description) return fail(`Line ${n}: needs a description.`);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return fail(`Line ${n}: the amount must be more than 0.`);
    if (!DATE.test(date)) return fail(`Line ${n}: needs a date (YYYY-MM-DD).`);
    if (date < '2026-01-01') return fail(`Line ${n}: dates before 2026 are filed with FRCS and are never changed.`);
    const dup = [...(data.transactions || []), ...made].find(t => mine(t) && t.date === date && r2(t.amount) === amount && norm(t.description) === norm(description) && clientOf(t) === clientId);
    if (dup) return fail(`Line ${n} is already recorded (${date}, ${amount}, "${description}"): not added twice.`);
    made.push({
      id: `tx-oi-${input.changeId || Date.now().toString(36)}-${i}`, date, description, amount, category: OTHER_INCOME_LABEL[l.type], status: 'pending',
      bankName: account?.name || 'Bank', ...(account ? { accountId: account.id } : {}), ...(businessId ? { businessId } : {}),
      otherIncomeType: l.type, ...(receipt ? { receiptId: receipt.id } : {})
    } as Transaction);
  }
  const documents = receipt
    ? (data.documents || []).map(d => d.id === receipt.id ? {
        ...d, updatedAt: new Date().toISOString(),
        otherIncome: [...(d.otherIncome || []), ...made.map(t => ({ id: `oi-${t.id}`, type: t.otherIncomeType!, description: t.description, amount: t.amount, transactionId: t.id }))]
      } : d)
    : data.documents;
  return { data: { ...data, transactions: [...made, ...(data.transactions || [])], documents }, added: made };
}

import type { CRMData, ExpenseRecord, StoredFile } from '../types';
import { applyVendorDefault, withBusinessUse } from './expenseUse';
import { PACK_CURRENCY, PACK_VAT_RATE } from './countryPack';

// An expense an assistant adds (add_expense over the API or MCP). One pure builder, so the direct path and the
// "ask me first" path (pending change `expense_add`) make exactly the same record.

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface AssistantExpenseInput {
  date: string; vendor: string; amount: number; description?: string; category?: string; paymentMethod?: string;
  vatClaimable?: boolean; vatAmount?: number; billToClientId?: string; currency?: string;
  originalCurrency?: string; originalAmount?: number; exchangeRate?: number; paidBy?: 'business' | 'owner'; businessUsePercent?: number;
  businessId?: string; projectId?: string; notes?: string; accountId?: string; confirmDuplicate?: boolean;
}

const day = (s: string) => Date.parse(`${s.slice(0, 10)}T00:00:00Z`);
export const EXPENSE_DUP_DAYS = 3;

/** An expense already in the books with the same vendor and amount within a few days: described for the message, or null. */
export function expenseDuplicate(data: CRMData, q: { vendor: string; amount: number; date: string }): string | null {
  const v = q.vendor.trim().toLowerCase();
  for (const e of data.expenses || []) {
    if (e.vendor.trim().toLowerCase() === v && r2(e.amount) === r2(q.amount) && Math.abs(day(e.date) - day(q.date)) / 86_400_000 <= EXPENSE_DUP_DAYS) return `${e.vendor}, ${r2(e.amount).toFixed(2)}, ${e.date.slice(0, 10)}`;
  }
  return null;
}

/** Works the expense out, or says why it can't be added (status is the HTTP code the API should answer with). */
export function buildAssistantExpense(data: CRMData, q: AssistantExpenseInput, opts: { id: string; createdAt: string; receiptFile?: StoredFile; createdVia?: string }): { expense: ExpenseRecord } | { error: string; status: number } {
  const bad = (status: number, error: string) => ({ error, status });
  if (q.businessId && !data.businesses.some(b => b.id === q.businessId)) return bad(404, 'Business not found.');
  if (q.projectId && !(data.projects || []).some(p => p.id === q.projectId)) return bad(404, 'Project not found.');
  if (q.billToClientId && !data.clients.some(c => c.id === q.billToClientId)) return bad(404, 'Client not found.');
  if (q.accountId && !(data.bankAccounts || []).some(a => a.id === q.accountId)) return bad(400, 'accountId must be one of your money accounts (see list_accounts).');
  const dup = expenseDuplicate(data, q);
  if (dup && q.confirmDuplicate !== true) return bad(409, `This looks like a duplicate of ${dup}. If it is not, send it again with confirmDuplicate: true.`);
  const home = data.userProfile.defaultCurrency || PACK_CURRENCY;
  const vatRate = data.userProfile.enableTax === false ? 0 : (data.userProfile.defaultVatRate ?? PACK_VAT_RATE);
  const vatAmount = q.vatAmount ?? (q.vatClaimable ? r2(q.amount * vatRate / (100 + vatRate)) : 0);
  if (vatAmount > q.amount) return bad(400, "vatAmount can't be more than the amount.");
  const fx = [q.originalCurrency, q.originalAmount, q.exchangeRate];
  if (fx.some(v => v !== undefined) && fx.some(v => v === undefined)) return bad(400, 'Send originalCurrency, originalAmount and exchangeRate together.');
  if (q.originalCurrency && q.originalCurrency === home) return bad(400, "originalCurrency is the foreign currency; it can't be the home currency.");
  if (q.originalCurrency && Math.abs(q.originalAmount! * q.exchangeRate! - q.amount) > Math.max(0.05, q.amount * 0.01)) {
    return bad(400, `amount (${q.amount}) doesn't match originalAmount x exchangeRate (${r2(q.originalAmount! * q.exchangeRate!)}). amount is what it cost in ${home}.`);
  }
  const expense0: ExpenseRecord = {
    id: opts.id, date: q.date, vendor: q.vendor, description: q.description || q.vendor, amount: r2(q.amount),
    category: q.category || 'Other Expense', paymentMethod: q.paymentMethod || 'Bank Transfer', vatAmount,
    isVatClaimable: Boolean(q.vatClaimable), currency: q.currency || home,
    businessId: q.businessId || data.activeBusinessId || undefined, projectId: q.projectId, notes: q.notes,
    billToClientId: q.billToClientId,
    ...(q.originalCurrency ? { originalCurrency: q.originalCurrency, originalAmount: r2(q.originalAmount!), exchangeRate: q.exchangeRate } : {}),
    ...(q.paidBy ? { paidBy: q.paidBy } : {}),
    ...(q.accountId ? { accountId: q.accountId } : {}),
    ...(opts.receiptFile ? { receiptFile: opts.receiptFile } : {}),
    createdAt: opts.createdAt
  };
  // The vendor's saved defaults fill in business use and payer when the call doesn't say.
  const withDefaults = applyVendorDefault(data.userProfile, { ...expense0, ...(q.businessUsePercent !== undefined ? { businessUsePercent: q.businessUsePercent } : {}) });
  if (withDefaults.paidBy === 'business') delete withDefaults.paidBy;
  const expense: ExpenseRecord = withBusinessUse(withDefaults, withDefaults.businessUsePercent);
  (expense as any).updatedAt = expense.createdAt;
  return { expense };
}

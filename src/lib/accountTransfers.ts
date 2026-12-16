import type { CRMData, Transaction } from '../types';

// A transfer between the owner's own money accounts (e.g. BSP to HFC). It is two linked Ledger lines: money out of one account and
// the same money into the other. Neither is income, a cost or VAT, so money in, expenses, the VAT return and the Owner's account are
// unchanged; only the two account balances move. The journal books both through a clearing account that nets to nil. Pure; used by
// the pending change `transfer`.

const r2 = (n: number) => Math.round(n * 100) / 100;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 3;
const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86_400_000;

export const isTransferLeg = (t: Pick<Transaction, 'transferId'>) => Boolean(t.transferId);

export interface TransferInput { fromAccountId: string; toAccountId: string; amount: number; date: string; description?: string; reference?: string; changeId?: string; confirmDuplicate?: boolean }

/** A transfer already recorded between the same two accounts for the same amount within a few days, or with the same reference. */
export function transferDuplicate(data: CRMData, from: string, to: string, amount: number, date: string, reference?: string): string | undefined {
  for (const t of data.transactions || []) {
    if (!t.transferId || t.transferLeg !== 'out' || t.accountId !== from || r2(Math.abs(t.amount)) !== amount) continue;
    const mate = (data.transactions || []).find(x => x.transferId === t.transferId && x.transferLeg === 'in');
    if (mate?.accountId !== to) continue;
    if (dayDiff(t.date, date) <= MAX_DAYS || (!!reference && t.referenceNumber === reference)) return `${t.description || 'a transfer'} on ${t.date.slice(0, 10)}`;
  }
  return undefined;
}

/** Adds the two lines. Refuses the same account, an unknown or owner's own account, a bad amount or date, and (unless told) a duplicate. */
export function addTransfer(data: CRMData, input: TransferInput): { data: CRMData; error?: string; duplicateOf?: string; added: Transaction[] } {
  const fail = (error: string) => ({ data, error, added: [] as Transaction[] });
  const accounts = data.bankAccounts || [];
  const from = accounts.find(a => a.id === input.fromAccountId), to = accounts.find(a => a.id === input.toAccountId);
  if (!from) return fail('fromAccountId must be one of your money accounts (see list_accounts).');
  if (!to) return fail('toAccountId must be one of your money accounts (see list_accounts).');
  if (from.id === to.id) return fail('A transfer needs two different accounts.');
  if (from.personal || to.personal) return fail("A transfer can't involve the owner's own account. Money to or from the owner is a drawing, funding or repayment (propose_owner_entry).");
  if (from.archived || to.archived) return fail('Both accounts must be in use (not archived).');
  if ((from.businessId || '') !== (to.businessId || '')) return fail('Both accounts must belong to the same business.');
  const amount = r2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) return fail('The amount must be more than zero.');
  const date = String(input.date || '').slice(0, 10);
  if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return fail('Date must be YYYY-MM-DD.');
  const reference = String(input.reference || '').trim().slice(0, 120) || undefined;
  const dup = transferDuplicate(data, from.id, to.id, amount, date, reference);
  if (dup && input.confirmDuplicate !== true) return fail(`This looks like a duplicate of ${dup}. If the owner says it is not, send it again with confirmDuplicate: true.`);
  const note = String(input.description || '').trim().slice(0, 200);
  const key = String(input.changeId || Date.now().toString(36)).slice(0, 40);
  const transferId = `xfer-${key}`;
  if ((data.transactions || []).some(t => t.transferId === transferId)) return fail('That transfer has already been recorded.');
  const base = { date, category: 'Transfer', status: 'reconciled' as const, confidence: 100, transferId, ...(from.businessId ? { businessId: from.businessId } : {}), ...(reference ? { referenceNumber: reference } : {}) };
  const out: Transaction = { ...base, id: `${transferId}-out`, description: note || `Transfer to ${to.name}`, amount: -amount, bankName: from.name, accountId: from.id, transferLeg: 'out' };
  const inn: Transaction = { ...base, id: `${transferId}-in`, description: note || `Transfer from ${from.name}`, amount, bankName: to.name, accountId: to.id, transferLeg: 'in' };
  return { data: { ...data, transactions: [out, inn, ...(data.transactions || [])] }, duplicateOf: dup, added: [out, inn] };
}

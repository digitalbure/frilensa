import type { CRMData, Transaction } from '../types';
import { changeProblems, type PeriodLocks } from './periodLocks';
import { stableJson } from './workspaceRecords';
import { linkPaymentToLedger } from './ledgerGaps';
import { editPayment, removePayment, type PaymentPatch } from './paymentEdits';
import { makeOwnerEntry, ownerAccountOf, type OwnerEntryKind } from './expenseUse';
import { recordPayment } from './payments';
import { declineQuote, extendQuote, effectiveStatus } from './quoteStatus';
import { applyRecordEdits, type RecordEdit } from './recordEdits';
import { applyDeposit } from './depositSplit';
import { payBill, billOwing, billTransactions } from './bills';
import { accountBalances } from './journal';
import { addOtherIncome } from './otherIncome';
import { addTransfer } from './accountTransfers';
import { buildAssistantExpense } from './expenseAdd';
import { paidByReview, markPaidByOwner, paidByFigures, type PaidByFigures } from './paidByMe';
import { PACK_CURRENCY } from './countryPack';

// Pending changes: an assistant (an API key or an OAuth connection) never changes the books itself. It asks
// for a change; the change is worked out here on a COPY of the books, with the same functions the app uses,
// and kept with a before and after and the totals it would move. A person approves it in the app (or a
// personal key with bookkeeping access confirms it), and only then is it worked out again on the live books
// and written. Pure: no database here (server/pendingChanges.ts keeps them).

export type ChangeKind =
  | 'ledger_edit' | 'ledger_reversal' | 'owner_entry'
  | 'payment_link' | 'payment_edit' | 'payment_void' | 'payment_split'
  | 'statement_match' | 'statement_import' | 'expense_paid_by' | 'quote_status' | 'service_add' | 'income_add' | 'records_edit' | 'payment_record' | 'payment_deposit' | 'bill_payment' | 'transfer' | 'attach_file' | 'expense_add';

export const CHANGE_KINDS: ChangeKind[] = ['ledger_edit', 'ledger_reversal', 'owner_entry', 'payment_link', 'payment_edit', 'payment_void', 'payment_split', 'statement_match', 'statement_import', 'expense_paid_by', 'quote_status', 'service_add', 'income_add', 'records_edit', 'payment_record', 'payment_deposit', 'bill_payment', 'transfer', 'attach_file', 'expense_add'];

export const KIND_LABEL: Record<ChangeKind, string> = {
  ledger_edit: 'Change a Ledger line', ledger_reversal: 'Reverse a Ledger line', owner_entry: "Owner's account entry",
  payment_link: 'Link a payment to the Ledger', payment_edit: 'Change a payment', payment_void: 'Void a payment',
  payment_split: 'Split a payment', statement_match: 'Match a bank line', statement_import: 'Add lines from a bank statement', expense_paid_by: 'Mark expenses as paid by the owner', quote_status: 'Change a quote\'s status', service_add: 'Add items to your rate card', income_add: 'Record other income', records_edit: 'Edit records', payment_record: 'Record a payment received', payment_deposit: 'Record one deposit for several invoices', bill_payment: 'Record a bill payment', transfer: 'Move money between your accounts', attach_file: 'Attach a receipt or file', expense_add: 'Add an expense'
};

/** Warnings the owner must see (and tick, for before_2026) before approving. */
export type ChangeWarning = 'before_2026' | 'possible_duplicate';
export interface ChangeResult { data: CRMData; error?: string; summary?: string; warnings?: ChangeWarning[]; /** What the change would duplicate, shown side by side when confirmDuplicate was sent. */ duplicateOf?: string }
type Args = Record<string, any>;
const r2 = (n: number) => Math.round(n * 100) / 100;
const today = () => new Date().toISOString().slice(0, 10);
const str = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function ledgerEdit(data: CRMData, a: Args): ChangeResult {
  const tx = (data.transactions || []).find(t => t.id === a.transactionId);
  if (!tx) return { data, error: 'That Ledger line was not found.' };
  if (tx.documentId && (a.amount !== undefined)) return { data, error: 'This line records a payment on an invoice. Change the payment instead so the invoice stays in step.' };
  if (tx.transferId && ['date', 'category', 'accountId', 'vatAmount', 'amount'].some(k => a[k] !== undefined)) return { data, error: 'This line is one half of a transfer between your accounts. Only its description can change; for anything else propose a transfer the other way.' };
  const patch: Partial<Transaction> = {};
  if (a.date !== undefined) { if (!DATE.test(str(a.date))) return { data, error: 'Date must be YYYY-MM-DD.' }; patch.date = str(a.date); }
  if (a.description !== undefined) patch.description = str(a.description, 300);
  if (a.category !== undefined) patch.category = str(a.category, 80);
  if (a.accountId !== undefined) patch.accountId = str(a.accountId, 80) || undefined;
  if (a.vatAmount !== undefined) {
    const v = Number(a.vatAmount);
    if (!Number.isFinite(v) || v < 0 || v > Math.abs(tx.amount)) return { data, error: 'VAT must be between 0 and the line amount.' };
    patch.vatAmount = r2(v);
  }
  if (a.amount !== undefined) {
    const n = Number(a.amount);
    if (!Number.isFinite(n) || n === 0) return { data, error: 'Amount must be a number other than zero.' };
    patch.amount = r2(n);
  }
  if (!Object.keys(patch).length) return { data, error: 'Nothing to change.' };
  return { data: { ...data, transactions: data.transactions!.map(t => t.id === tx.id ? { ...t, ...patch } : t) }, summary: `Change "${tx.description}"` };
}

function ledgerReversal(data: CRMData, a: Args): ChangeResult {
  const tx = (data.transactions || []).find(t => t.id === a.transactionId);
  if (!tx) return { data, error: 'That Ledger line was not found.' };
  if ((tx as any).reversedBy) return { data, error: 'That line has already been reversed.' };
  if ((tx as any).reversalOf) return { data, error: 'That line is itself a reversal.' };
  if (tx.transferId) return { data, error: 'This line is one half of a transfer between your accounts. Propose a transfer the other way instead.' };
  if (tx.documentId || tx.expenseId) return { data, error: 'This line is tied to an invoice or bill. Void the payment instead so the invoice stays in step.' };
  const date = a.date ? str(a.date) : today();
  if (!DATE.test(date)) return { data, error: 'Date must be YYYY-MM-DD.' };
  const id = `${tx.id}-rev`;
  const reversal: Transaction = {
    ...tx, id, date, amount: -tx.amount, description: `Reversal of ${tx.description}${a.reason ? ` (${str(a.reason, 120)})` : ''}`,
    ...(tx.vatAmount ? { vatAmount: tx.vatAmount } : {}), reversalOf: tx.id
  } as Transaction;
  return {
    data: { ...data, transactions: [reversal, ...data.transactions!.map(t => t.id === tx.id ? ({ ...t, reversedBy: id } as Transaction) : t)] },
    summary: `Reverse "${tx.description}"`
  };
}

/** The plain names an assistant may use for the owner's account; `kind` (funding, repayment, drawing) still works. */
const OWNER_TYPES: Record<string, { kind: OwnerEntryKind; advance?: boolean }> = {
  owner_funding: { kind: 'funding' }, repayment_to_owner: { kind: 'repayment' }, advance_to_owner: { kind: 'repayment', advance: true }, drawings: { kind: 'drawing' },
  funding: { kind: 'funding' }, repayment: { kind: 'repayment' }, drawing: { kind: 'drawing' }
};
const OWNER_DAYS = 3;

function ownerEntry(data: CRMData, a: Args): ChangeResult {
  const pick = OWNER_TYPES[str(a.type || a.kind, 40)];
  if (!pick) return { data, error: 'type must be owner_funding, repayment_to_owner, advance_to_owner or drawings.' };
  const { kind, advance } = pick;
  const amount = r2(Number(a.amount));
  if (!Number.isFinite(amount) || amount <= 0) return { data, error: 'Amount must be more than zero.' };
  const date = str(a.date, 10);
  if (!DATE.test(date)) return { data, error: 'Date must be YYYY-MM-DD.' };
  const account = (data.bankAccounts || []).find(x => x.id === str(a.accountId, 80));
  if (a.accountId !== undefined && str(a.accountId, 80) && !account) return { data, error: 'accountId must be one of your money accounts (see list_accounts).' };
  if (account?.archived) return { data, error: `${account.name} is archived. Choose another money account.` };
  const biz = str(a.businessId, 80) || account?.businessId || data.activeBusinessId || undefined;
  if (account && biz && account.businessId && account.businessId !== biz) return { data, error: `${account.name} belongs to a different business.` };
  const owed = ownerAccountOf(data, biz || null).balance;
  // A repayment settles what the business owes the owner; money beyond that is an advance, which the owner must say is meant.
  if (str(a.type, 40) === 'repayment_to_owner' && amount > Math.max(0, owed) + 0.005)
    return { data, error: `The business owes the owner ${Math.max(0, owed).toFixed(2)}, so a repayment of ${amount.toFixed(2)} is too much. Use type advance_to_owner if this is money lent to the owner.` };
  const reference = str(a.bankReference ?? a.reference, 120);
  // Same account, same amount, close date, same direction: a likely duplicate (pending ones are checked on the server).
  const sign = kind === 'funding' ? 1 : -1;
  const dup = (data.transactions || []).find(t => t.ownerEntry && Math.sign(t.amount) === sign && r2(Math.abs(t.amount)) === amount && (t.accountId || '') === (account?.id || '') && ((reference && t.referenceNumber === reference) || dayDiff(t.date, date) <= OWNER_DAYS));
  if (dup && a.confirmDuplicate !== true) return { data, error: `This looks like a duplicate of ${dup.description}, ${amount.toFixed(2)}, ${dup.date}. If the owner says it is not, send it again with confirmDuplicate: true.` };
  const tx = makeOwnerEntry(kind, { amount, date, note: str(a.note, 300) || (advance ? 'Advance to the owner' : undefined), accountId: account?.id, businessId: biz });
  if (advance) tx.category = 'Owner Advance';
  if (reference) tx.referenceNumber = reference;
  // A stable id so approving the same change twice can't add two lines.
  const id = `tx-own-${str(a.changeId, 40) || tx.id}`;
  if ((data.transactions || []).some(t => t.id === id)) return { data, error: 'That entry is already in the Ledger.' };
  const label = advance ? 'advance to the owner' : kind === 'repayment' ? 'repayment to the owner' : kind === 'funding' ? 'owner funding' : 'drawings';
  return { data: { ...data, transactions: [{ ...tx, id }, ...(data.transactions || [])] }, warnings: [...(date < '2026-01-01' ? ['before_2026' as const] : []), ...(dup ? ['possible_duplicate' as const] : [])], duplicateOf: dup ? `${dup.description}, ${dup.date}` : undefined, summary: `Owner's account: ${label} ${amount.toFixed(2)}` };
}

function paymentLink(data: CRMData, a: Args): ChangeResult {
  const r = linkPaymentToLedger(data, str(a.documentId), str(a.paymentId), str(a.transactionId));
  return { data: r.data, error: r.error, summary: 'Link a payment to its Ledger line' };
}

function paymentEdit(data: CRMData, a: Args): ChangeResult {
  const patch: PaymentPatch = {};
  for (const k of ['date', 'method', 'reference', 'accountId'] as const) if (a[k] !== undefined) patch[k] = str(a[k], 120);
  if (a.amount !== undefined) patch.amount = Number(a.amount);
  const r = editPayment(data, str(a.documentId), str(a.paymentId), patch, { by: 'assistant' });
  return { data: r.data, error: r.error, summary: 'Change a payment' };
}

function paymentVoid(data: CRMData, a: Args): ChangeResult {
  const r = removePayment(data, str(a.documentId), str(a.paymentId), { by: 'assistant' });
  return { data: r.data, error: r.error, summary: 'Void a payment' };
}

/** One payment recorded as several (e.g. one bank deposit that paid two invoices is two proposals; one invoice paid in parts is this). */
function paymentSplit(data: CRMData, a: Args): ChangeResult {
  const parts: { amount: number; date: string }[] = Array.isArray(a.parts) ? a.parts : [];
  if (parts.length < 2 || parts.length > 10) return { data, error: 'Give between 2 and 10 parts.' };
  let cur = data;
  for (const part of parts) {
    const r = recordPayment(cur, str(a.documentId), { amount: Number(part.amount), date: str(part.date) || today(), method: str(a.method, 60) || 'Bank Transfer', reference: str(a.reference, 120), makeReceipt: Boolean(a.makeReceipts) });
    if (r.error) return { data, error: r.error };
    cur = r.data;
  }
  return { data: cur, summary: `Record ${parts.length} payments` };
}

function statementMatch(data: CRMData, a: Args): ChangeResult {
  // A bank line that already exists in the Ledger is matched to an invoice payment (link only).
  return paymentLink(data, a);
}

function statementImport(data: CRMData, a: Args): ChangeResult {
  const rows: any[] = Array.isArray(a.rows) ? a.rows : [];
  if (!rows.length || rows.length > 500) return { data, error: 'Give between 1 and 500 statement lines.' };
  const made: Transaction[] = [];
  for (const [i, row] of rows.entries()) {
    const amount = Number(row.amount);
    if (!DATE.test(str(row.date)) || !Number.isFinite(amount) || amount === 0) return { data, error: `Line ${i + 1}: needs a date (YYYY-MM-DD) and an amount.` };
    // Same line twice in one import or already imported (same date, amount, description and account): skipped, not doubled.
    const dup = [...(data.transactions || []), ...made].some(t => t.date === row.date && r2(t.amount) === r2(amount) && t.description === str(row.description, 300) && (t.accountId || '') === (str(a.accountId, 80) || ''));
    if (dup) continue;
    made.push({
      id: `tx-bank-${str(a.changeId, 40) || 'x'}-${i}`, date: str(row.date), description: str(row.description, 300) || 'Bank line', amount: r2(amount),
      category: str(row.category, 80) || (amount > 0 ? 'Other Income' : 'Other Expense'), status: 'pending', bankName: str(a.bankName, 60) || 'Bank',
      ...(a.accountId ? { accountId: str(a.accountId, 80) } : {}), ...(a.businessId ? { businessId: str(a.businessId, 80) } : {}),
      ...(row.vatAmount ? { vatAmount: r2(Number(row.vatAmount)) } : {})
    } as Transaction);
  }
  if (!made.length) return { data, error: 'Every line is already in the Ledger.' };
  return { data: { ...data, transactions: [...made, ...(data.transactions || [])] }, summary: `Add ${made.length} bank line${made.length === 1 ? '' : 's'}` };
}


const MAX_PAID_BY = 200;
function expensePaidBy(data: CRMData, a: Args): ChangeResult {
  const ids: string[] = Array.isArray(a.expenseIds) ? [...new Set(a.expenseIds.map((x: unknown) => str(x, 120)).filter(Boolean))] : [];
  if (!ids.length || ids.length > MAX_PAID_BY) return { data, error: `Give between 1 and ${MAX_PAID_BY} expense ids.` };
  if (str(a.paidBy, 20) !== 'owner') return { data, error: 'Only paidBy "owner" can be proposed here.' };
  const review = paidByReview(data as any, a.businessId ? str(a.businessId, 80) : undefined);
  const eligible = new Set(review.candidates.map(e => e.id));
  const left = review.excluded.filter(x => ids.includes(x.expense.id));
  const missing = ids.filter(id => !(data.expenses || []).some(e => e.id === id));
  if (missing.length) return { data, error: `Expense not found: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}.` };
  const dated = ids.filter(id => (data.expenses || []).find(e => e.id === id)!.date < '2026-01-01');
  if (dated.length) return { data, error: 'Expenses dated before 2026 are filed with FRCS and are never changed.' };
  const apply = ids.filter(id => eligible.has(id));
  if (!apply.length) return { data, error: left.length ? `Every expense given is already in the Ledger as its own card payment (${left.length}), so none was changed.` : 'None of these expenses is a personal-card expense still marked as paid by the business.' };
  const out = markPaidByOwner(data, apply);
  const note = left.length ? ` (${left.length} left out: already in the Ledger)` : '';
  return { data: out, summary: `Mark ${apply.length} expense${apply.length === 1 ? '' : 's'} as paid by the owner${note}` };
}

/** Quotes only: decline, cancel, or send again with a new valid-until date. Nothing is emailed; invoices, receipts, credit notes, accepted or converted quotes and 2025 quotes are refused. */
function quoteStatus(data: CRMData, a: Args): ChangeResult {
  const key = str(a.documentId, 120);
  const doc = (data.documents || []).find(d => d.id === key || d.documentNumber === key);
  if (!doc) return { data, error: 'That quote was not found.' };
  if (doc.type !== 'quote') return { data, error: 'Only quotes can be changed here, not invoices, receipts or credit notes.' };
  if (doc.status === 'accepted' || doc.convertedToInvoiceId) return { data, error: 'This quote was accepted or turned into an invoice, so its status is not changed.' };
  if ((doc.issueDate || '') < '2026-01-01') return { data, error: 'Quotes issued before 2026 are filed with FRCS and are never changed.' };
  const status = str(a.status, 20);
  const now = new Date().toISOString();
  const eff = effectiveStatus(doc, today());
  let next = doc;
  if (status === 'declined') {
    if (doc.status === 'declined') return { data, error: 'This quote is already declined.' };
    next = declineQuote(doc, str(a.reason, 500), now);
  } else if (status === 'cancelled') {
    if (doc.status === 'cancelled') return { data, error: 'This quote is already cancelled.' };
    next = { ...doc, status: 'cancelled', updatedAt: now };
  } else if (status === 'sent') {
    const until = str(a.validUntil, 10);
    if (!DATE.test(until)) return { data, error: 'Give a new valid-until date (YYYY-MM-DD) to send the quote again.' };
    if (until < today()) return { data, error: 'The new valid-until date must not be in the past.' };
    if (doc.status !== 'sent' && doc.status !== 'declined' && doc.status !== 'cancelled') return { data, error: 'Only a sent, declined or cancelled quote can be reopened here. Send a draft from the app.' };
    if (doc.status === 'sent' && eff === 'sent' && (doc.dueDate || '').slice(0, 10) === until) return { data, error: 'Nothing to change: the quote is already valid until that date.' };
    next = extendQuote({ ...doc, status: 'sent' }, until, now);
  } else return { data, error: 'Status must be declined, cancelled or sent (with validUntil).' };
  return { data: { ...data, documents: data.documents!.map(d => d.id === doc.id ? next : d) }, summary: `${status === 'sent' ? 'Extend' : status === 'declined' ? 'Decline' : 'Cancel'} quote ${doc.documentNumber || doc.id}` };
}

const MAX_SERVICES = 50;
export interface ProposedService { name: string; category: string; rate: number; unit: string; description?: string; currency?: string; vatCode?: string; serviceId?: string; expectedRate?: number }
/** What the owner may change in the approve table before approving: which rows, and each row's name, category, price, unit and description. */
export interface ServiceSelection { index: number; name?: string; category?: string; rate?: number; unit?: string; description?: string }
const sameText = (x: unknown, y: unknown) => String(x ?? '').trim().toLowerCase() === String(y ?? '').trim().toLowerCase();

/** Rate card items: new ones are added; a name already in the same category is refused, with the existing item named so an edit can be proposed instead (serviceId + expectedRate). */
function serviceAdd(data: CRMData, a: Args): ChangeResult {
  const rows: ProposedService[] = Array.isArray(a.services) ? a.services : [];
  if (!rows.length || rows.length > MAX_SERVICES) return { data, error: `Give between 1 and ${MAX_SERVICES} items.` };
  const businessId = str(a.businessId, 80) || data.activeBusinessId || (data.businesses || []).find(b => (b as any).isPrimary)?.id || (data.businesses || [])[0]?.id;
  if (!(data.businesses || []).some(b => b.id === businessId)) return { data, error: 'That business was not found.' };
  const pick: ServiceSelection[] | undefined = Array.isArray(a.selection) ? a.selection : undefined;
  const chosen = pick ? pick.filter(x => rows[x.index]).map(x => ({ row: { ...rows[x.index], ...Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== 'index' && v !== undefined)) } as ProposedService, index: x.index })) : rows.map((row, index) => ({ row, index }));
  if (!chosen.length) return { data, error: 'No item was chosen.' };
  let services = [...(data.services || [])];
  const made: string[] = [];
  const seen: string[] = [];
  for (const { row, index } of chosen) {
    const n = index + 1, name = str(row.name, 120), category = str(row.category, 80), unit = str(row.unit, 40), rate = Number(row.rate);
    if (!name || !unit) return { data, error: `Item ${n}: needs a name and a unit.` };
    if (!Number.isFinite(rate) || rate < 0 || rate > 10_000_000) return { data, error: `Item ${n} (${name}): the price must be a number from 0.` };
    if (row.serviceId) {
      // An edit of an existing item: the price the assistant saw must still be the current one.
      const cur = services.find(x => x.id === row.serviceId);
      if (!cur) return { data, error: `Item ${n} (${name}): the item to change was not found.` };
      if (row.expectedRate !== undefined && r2(Number(row.expectedRate)) !== r2(cur.rate)) return { data, error: `Item ${n} (${name}): the price is now ${cur.rate}, not ${row.expectedRate}. Ask again.` };
      services = services.map(x => x.id === cur.id ? { ...x, name, category, rate: r2(rate), unit, ...(row.description !== undefined ? { description: str(row.description, 1000) } : {}) } : x);
      made.push(name); continue;
    }
    const key = `${businessId}|${category.toLowerCase()}|${name.toLowerCase()}`;
    const dup = services.find(x => (x.businessId || businessId) === businessId && sameText(x.category, category) && sameText(x.name, name));
    if (dup || seen.includes(key)) return { data, error: dup ? `Item ${n} (${name}) is already in "${category}" (id ${dup.id}, price ${dup.rate} per ${dup.unit}). To change it, propose an edit: send it again with serviceId "${dup.id}" and expectedRate ${dup.rate}.` : `Item ${n} (${name}) appears twice in "${category}".` };
    seen.push(key);
    services.push({
      id: `svc-${str(a.changeId, 40) || 'x'}-${index}`, name, description: str(row.description, 1000), rate: r2(rate), unit, category, businessId, isActive: true,
      ...(row.currency ? { currency: str(row.currency, 3).toUpperCase() } : {}),
      ...(['standard', 'zero_rated', 'exempt', 'out_of_scope'].includes(String(row.vatCode)) ? { vatCode: row.vatCode as any, isTaxable: row.vatCode === 'standard' } : {})
    } as any);
    made.push(name);
  }
  return { data: { ...data, services }, summary: `Add ${made.length} item${made.length === 1 ? '' : 's'} to your rate card` };
}

/** Other income or reimbursements received (on a receipt, or on their own). Each line is a Ledger entry with no VAT; never a sale. */
function incomeAdd(data: CRMData, a: Args): ChangeResult {
  const r = addOtherIncome(data, { receiptId: str(a.receiptId, 120) || undefined, lines: Array.isArray(a.lines) ? a.lines : [], accountId: str(a.accountId, 80) || undefined, businessId: str(a.businessId, 80) || undefined, clientId: str(a.clientId, 120) || undefined, changeId: str(a.changeId, 40) });
  if (r.error) return { data, error: r.error };
  const total = r2(r.added.reduce((s, t) => s + t.amount, 0));
  return { data: r.data, summary: `Record ${r.added.length} other income line${r.added.length === 1 ? '' : 's'} (${total.toFixed(2)})` };
}

/** Edits to expenses, clients and draft quotes or invoices (and deletes of an expense or a draft), up to 200 in one batch; stale values are refused. */
function recordsEdit(data: CRMData, a: Args): ChangeResult {
  const r = applyRecordEdits(data, Array.isArray(a.edits) ? (a.edits as RecordEdit[]) : [], 'assistant');
  if (r.error) return { data, error: r.error };
  const parts = [r.changed ? `Change ${r.changed} record${r.changed === 1 ? '' : 's'}` : '', r.deleted ? `delete ${r.deleted}` : ''].filter(Boolean).join(', ');
  return { data: r.data, summary: parts.charAt(0).toUpperCase() + parts.slice(1) };
}

const MONEY_DAYS = 60;
const dayDiff = (a: string, b: string) => Math.abs(Date.parse(`${a.slice(0, 10)}T00:00:00Z`) - Date.parse(`${b.slice(0, 10)}T00:00:00Z`)) / 86_400_000;
const find = (data: CRMData, key: string) => (data.documents || []).find(d => d.id === key || d.documentNumber === key);

/** Money tools share one duplicate rule: same party and amount, and the same reference or a date within 60 days. Names the record it matches. */
export function paymentDuplicate(data: CRMData, doc: { id: string; documentNumber: string }, amount: number, date: string, reference: string): string | null {
  for (const t of data.transactions || []) {
    if ((t.documentId || '').split(',').map(x => x.trim()).includes(doc.id) && r2(t.amount) === r2(amount) && ((reference && t.referenceNumber === reference) || dayDiff(t.date, date) <= MONEY_DAYS))
      return `${doc.documentNumber}, ${amount.toFixed(2)}, ${t.date}`;
  }
  const d = (data.documents || []).find(x => x.id === doc.id);
  for (const p of d?.payments || []) if (r2(p.amount) === r2(amount) && ((reference && p.reference === reference) || dayDiff(p.date, date) <= MONEY_DAYS)) return `${doc.documentNumber}, ${amount.toFixed(2)}, ${p.date}`;
  return null;
}

/** A payment received on a sent invoice, with the same function the app uses. */
function paymentRecord(data: CRMData, a: Args): ChangeResult {
  const doc = find(data, str(a.documentId, 120));
  if (!doc) return { data, error: 'That invoice was not found.' };
  if (doc.type !== 'invoice') return { data, error: 'Only an invoice can be paid. A quote, receipt or credit note takes no payment.' };
  if (doc.status === 'draft') return { data, error: 'A draft invoice can\'t be paid. Send it first.' };
  const amount = r2(Number(a.amount)), date = str(a.date, 10);
  if (!Number.isFinite(amount) || amount <= 0) return { data, error: 'The amount must be more than zero.' };
  if (!DATE.test(date)) return { data, error: 'Date must be YYYY-MM-DD.' };
  const account = (data.bankAccounts || []).find(x => x.id === str(a.accountId, 80));
  if (!account) return { data, error: 'accountId is required and must be one of your money accounts (see list_accounts).' };
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const foreign = (doc.currency || home) !== home;
  const fjd = a.fjdReceived === undefined ? undefined : r2(Number(a.fjdReceived));
  if (foreign && (fjd === undefined || !Number.isFinite(fjd) || fjd <= 0)) return { data, error: `This invoice is in ${doc.currency}. Say how much ${home} reached the account (fjdReceived); the difference goes to bank fees and exchange differences.` };
  const link = str(a.linkTransactionId, 120);
  if (link && !(data.transactions || []).some(t => t.id === link)) return { data, error: 'That Ledger line was not found.' };
  const warnings: ChangeWarning[] = date < '2026-01-01' ? ['before_2026'] : [];
  const dup = paymentDuplicate(data, doc, amount, date, str(a.reference, 120));
  if (dup && a.confirmDuplicate !== true) return { data, error: `This looks like a duplicate of ${dup}. If the owner says it is not, send it again with confirmDuplicate: true.` };
  if (dup) warnings.push('possible_duplicate');
  const r = recordPayment(data, doc.id, {
    amount, date, method: str(a.method, 60) || 'Bank Transfer', reference: str(a.reference, 120) || undefined, notes: str(a.notes, 500) || undefined, accountId: account.id,
    autoLogTransaction: !link, makeReceipt: a.makeReceipt !== false,
    ...(foreign ? { paidAmountHome: fjd, netReceivedHome: fjd, exchangeRate: fjd! / amount } : {})
  });
  if (r.error) return { data, error: r.error };
  let out = r.data;
  const rf = fileOf(a);
  if (rf) out = { ...out, documents: (out.documents || []).map(d => d.id === doc.id ? { ...d, paymentAttachments: [...(d.paymentAttachments || []), attachmentFor(rf, str(a.changeId, 24), 'Proof of payment')] } : d) };
  if (link && r.payment) { const l = linkPaymentToLedger(out, doc.id, r.payment.id, link); if (l.error) return { data, error: l.error }; out = l.data; }
  return { data: out, warnings, duplicateOf: dup || undefined, summary: `Record ${doc.currency || home} ${amount.toFixed(2)} paid on ${doc.documentNumber}` };
}

/** One deposit paying several invoices (the app's "One deposit, several invoices"). */
function paymentDeposit(data: CRMData, a: Args): ChangeResult {
  const items = (Array.isArray(a.items) ? a.items : []).map((x: any) => ({ documentId: find(data, str(x?.documentId, 120))?.id || '', amount: Number(x?.amount) }));
  const date = str(a.date, 10);
  const account = (data.bankAccounts || []).find(x => x.id === str(a.accountId, 80));
  if (!account) return { data, error: 'accountId is required and must be one of your money accounts.' };
  const warnings: ChangeWarning[] = date < '2026-01-01' && DATE.test(date) ? ['before_2026'] : [];
  for (const it of items) {
    const d = (data.documents || []).find(x => x.id === it.documentId);
    const dup = d && paymentDuplicate(data, d, r2(it.amount), date, str(a.reference, 120));
    if (dup && a.confirmDuplicate !== true) return { data, error: `${d!.documentNumber} looks like a duplicate of ${dup}. If the owner says it is not, send it again with confirmDuplicate: true.` };
  }
  const r = applyDeposit(data, { receivedHome: Number(a.receivedHome), date, method: str(a.method, 60) || 'Bank Transfer', reference: str(a.reference, 120) || undefined, accountId: account.id, items });
  if (r.error) return { data, error: r.error };
  return { data: r.data, warnings, summary: `Record one deposit paying ${r.plan.parts.length} invoices` };
}

/** A payment already made on a supplier bill (nothing is paid out by Frilensa). */
function billPayment(data: CRMData, a: Args): ChangeResult {
  const e = (data.expenses || []).find(x => x.id === str(a.billId, 120));
  if (!e || !e.bill) return { data, error: 'That bill was not found.' };
  const amount = r2(Number(a.amount)), date = str(a.date, 10);
  if (!DATE.test(date)) return { data, error: 'Date must be YYYY-MM-DD.' };
  const account = (data.bankAccounts || []).find(x => x.id === str(a.accountId, 80));
  if (!account) return { data, error: 'accountId is required and must be one of your money accounts.' };
  const bill = e as typeof e & { bill: NonNullable<typeof e.bill> };
  const dup = bill.bill.payments.find(p => r2(p.amount) === amount && (dayDiff(p.date, date) <= MONEY_DAYS || (!!a.reference && p.reference === a.reference)));
  if (dup && a.confirmDuplicate !== true) return { data, error: `This looks like a duplicate of ${bill.vendor}, ${amount.toFixed(2)}, ${dup.date}. If the owner says it is not, send it again with confirmDuplicate: true.` };
  const paid = payBill(bill, { date, amount, method: str(a.method, 60) || 'Bank Transfer', accountId: account.id, reference: str(a.reference, 120) || undefined });
  if (typeof paid === 'string') return { data, error: paid };
  // Stable payment id so approving twice can't add it twice.
  const fixed = { ...paid, bill: { ...paid.bill, payments: paid.bill.payments.map((p, i, all) => i === all.length - 1 ? { ...p, id: `p-${str(a.changeId, 24) || p.id}` } : p) } };
  const others = (data.transactions || []).filter(t => t.expenseId !== e.id && !t.id.startsWith(`${e.id}-pay-`));
  return {
    data: { ...data, expenses: (data.expenses || []).map(x => x.id === e.id ? fixed : x), transactions: [...billTransactions(fixed as any), ...others] },
    warnings: [...(date < '2026-01-01' ? ['before_2026' as const] : []), ...(dup ? ['possible_duplicate' as const] : [])],
    summary: `Record ${amount.toFixed(2)} paid on ${bill.vendor}'s bill (owing ${billOwing(bill).toFixed(2)} → ${billOwing(fixed as any).toFixed(2)})`
  };
}

export interface AttachedFile { id: string; name: string; type: string; size: number }
const fileOf = (a: Args): AttachedFile | null => {
  const f = a.file as Partial<AttachedFile> | undefined;
  return f && typeof f.id === 'string' && typeof f.name === 'string' ? { id: f.id, name: f.name, type: String(f.type || ''), size: Number(f.size) || 0 } : null;
};
const attachmentFor = (f: AttachedFile, changeId: string, caption: string) => ({ id: `att-${changeId || f.id.slice(0, 8)}`, name: f.name, type: f.type, size: f.size, dataUrl: '', fileId: f.id, uploadedAt: new Date().toISOString(), uploadedBy: 'Assistant', ...(caption ? { caption } : {}) });

/** Attaches an uploaded file (looked up and checked by the server, passed in as `file`) to an expense, bill, invoice payment or Ledger line. Nothing is deleted: a replaced receipt stays in the record's history. */
function attachFile(data: CRMData, a: Args): ChangeResult {
  const file = fileOf(a);
  if (!file) return { data, error: 'That file was not found. Make it with upload_file first.' };
  const kind = str(a.targetKind, 20), id = str(a.targetId, 120), caption = str(a.caption, 120);
  const now = new Date().toISOString();
  const warnings = (d: string): ChangeWarning[] => (d || '').slice(0, 10) < '2026-01-01' ? ['before_2026'] : [];
  if (kind === 'expense' || kind === 'bill') {
    const e = (data.expenses || []).find(x => x.id === id);
    if (!e || (kind === 'bill') !== Boolean(e.bill)) return { data, error: kind === 'bill' ? 'That bill was not found.' : 'That expense was not found (a supplier bill is targetKind "bill").' };
    if (e.receiptFile?.id === file.id) return { data, error: 'That file is already this record\'s receipt.' };
    const history = [...(e.editHistory || []), { at: now, by: 'attach_file', fields: ['receiptFile'], ...(e.receiptFile ? { replaced: e.receiptFile } : {}) }].slice(-20);
    return { data: { ...data, expenses: (data.expenses || []).map(x => x.id === id ? { ...x, receiptFile: file, editHistory: history, updatedAt: now } as typeof x : x) }, warnings: warnings(e.date), summary: `${e.receiptFile ? 'Replace the receipt on' : 'Attach ' + file.name + ' to'} ${e.vendor}${e.bill ? "'s bill" : ''} (${e.date})` };
  }
  if (kind === 'payment') {
    const d = find(data, id);
    if (!d || (d.type !== 'invoice' && d.type !== 'receipt')) return { data, error: 'That invoice was not found. A payment file goes on the invoice it paid.' };
    if ((d.paymentAttachments || []).some(x => x.fileId === file.id)) return { data, error: 'That file is already attached there.' };
    return { data: { ...data, documents: (data.documents || []).map(x => x.id === d.id ? { ...x, paymentAttachments: [...(x.paymentAttachments || []), attachmentFor(file, str(a.changeId, 24), caption)], updatedAt: now } : x) }, warnings: warnings(d.issueDate), summary: `Attach ${file.name} as proof of payment on ${d.documentNumber}` };
  }
  if (kind === 'ledger') {
    const t = (data.transactions || []).find(x => x.id === id);
    if (!t) return { data, error: 'That Ledger line was not found.' };
    if ((t.paymentAttachments || []).some(x => x.fileId === file.id)) return { data, error: 'That file is already attached there.' };
    return { data: { ...data, transactions: (data.transactions || []).map(x => x.id === id ? { ...x, paymentAttachments: [...(x.paymentAttachments || []), attachmentFor(file, str(a.changeId, 24), caption)] } : x) }, warnings: warnings(t.date), summary: `Attach ${file.name} to the Ledger line "${t.description}"` };
  }
  return { data, error: 'targetKind must be expense, bill, payment or ledger.' };
}

/** An expense an assistant added while the owner has asked to approve them first: the same record `add_expense` would have saved. */
function expenseAdd(data: CRMData, a: Args): ChangeResult {
  const { file: _f, changeId, ...fields } = a as Args & { file?: unknown };
  const id = `exp-${str(changeId, 24) || Date.now().toString(36)}`;
  if ((data.expenses || []).some(e => e.id === id)) return { data, error: 'That expense has already been added.' };
  const file = fileOf(a);
  const built = buildAssistantExpense(data, fields as any, { id, createdAt: new Date().toISOString(), ...(file ? { receiptFile: file } : {}) });
  if ('error' in built) return { data, error: built.error };
  const e = built.expense;
  return { data: { ...data, expenses: [e, ...(data.expenses || [])] }, warnings: e.date < '2026-01-01' ? ['before_2026'] : [], summary: `Add expense: ${e.vendor}, ${e.currency} ${e.amount.toFixed(2)} on ${e.date}` };
}

/** Money moved between the owner's own accounts: two linked Ledger lines, no income, cost or VAT. */
function transferChange(data: CRMData, a: Args): ChangeResult {
  const date = str(a.date, 10);
  const r = addTransfer(data, { fromAccountId: str(a.fromAccountId, 80), toAccountId: str(a.toAccountId, 80), amount: Number(a.amount), date, description: str(a.description, 200), reference: str(a.reference, 120), changeId: str(a.changeId, 24), confirmDuplicate: a.confirmDuplicate === true });
  if (r.error) return { data, error: r.error };
  const from = (data.bankAccounts || []).find(x => x.id === str(a.fromAccountId, 80))!, to = (data.bankAccounts || []).find(x => x.id === str(a.toAccountId, 80))!;
  return { data: r.data, warnings: [...(date < '2026-01-01' ? ['before_2026' as const] : []), ...(r.duplicateOf ? ['possible_duplicate' as const] : [])], duplicateOf: r.duplicateOf, summary: `Move ${r2(Number(a.amount)).toFixed(2)} from ${from.name} to ${to.name}` };
}

const HANDLERS: Record<ChangeKind, (d: CRMData, a: Args) => ChangeResult> = {
  ledger_edit: ledgerEdit, ledger_reversal: ledgerReversal, owner_entry: ownerEntry, payment_link: paymentLink, payment_edit: paymentEdit,
  payment_void: paymentVoid, payment_split: paymentSplit, statement_match: statementMatch, statement_import: statementImport, expense_paid_by: expensePaidBy, quote_status: quoteStatus, service_add: serviceAdd, income_add: incomeAdd, records_edit: recordsEdit, payment_record: paymentRecord, payment_deposit: paymentDeposit, bill_payment: billPayment, transfer: transferChange, attach_file: attachFile, expense_add: expenseAdd
};

export interface RecordDiff { list: string; id: string; label: string; before: any | null; after: any | null }
export interface ChangeEffects {
  /** Sum of Ledger amounts: money in less money out, before and after. */
  ledgerNet: { before: number; after: number };
  /** Invoices whose amount paid or balance moves. */
  invoices: { number: string; paidBefore: number; paidAfter: number; balanceBefore: number; balanceAfter: number }[];
  recordsChanged: number;
  /** Money accounts that move: balance before and after (new payment tools). */
  accounts?: { id: string; name: string; before: number; after: number }[];
  /** The owner's account (positive: the business owes the owner; negative: the owner owes the business), before and after. */
  owner?: { before: number; after: number };
  /** For "paid by" changes: the owner's account moves; money in, expenses and VAT must not. */
  figures?: { before: PaidByFigures; after: PaidByFigures };
}
export interface Plan { ok: boolean; error?: string; problems: string[]; summary: string; diffs: RecordDiff[]; effects: ChangeEffects; data?: CRMData; warnings?: ChangeWarning[]; duplicateOf?: string }

const net = (d: CRMData) => r2((d.transactions || []).reduce((s, t) => s + (Number(t.amount) || 0), 0));

const MONEY_KINDS: ChangeKind[] = ['payment_record', 'payment_deposit', 'bill_payment', 'income_add', 'transfer', 'owner_entry'];
/** Money accounts whose balance moves, before and after. */
function accountDeltas(before: CRMData, after: CRMData) {
  const a = accountBalances(before), b = accountBalances(after);
  const was = new Map(a.accounts.map(x => [x.account.id, x.balance]));
  return b.accounts.map(x => ({ id: x.account.id, name: x.account.name, before: r2(was.get(x.account.id) ?? 0), after: r2(x.balance) })).filter(x => x.before !== x.after);
}

/** Works a change out on a copy of the books. Nothing is saved. */
export function planChange(data: CRMData, kind: ChangeKind, args: Args, locks?: PeriodLocks): Plan {
  const empty: ChangeEffects = { ledgerNet: { before: net(data), after: net(data) }, invoices: [], recordsChanged: 0 };
  const fail = (error: string, problems: string[] = []): Plan => ({ ok: false, error, problems, summary: KIND_LABEL[kind] || String(kind), diffs: [], effects: empty });
  const handler = HANDLERS[kind];
  if (!handler) return fail('That kind of change is not supported.');
  let out: ChangeResult;
  try { out = handler(data, args); } catch (e: any) { return fail(e?.message || 'That change could not be worked out.'); }
  if (out.error) return fail(out.error);
  const after = out.data;
  // Edits may delete an unlinked expense or a draft when the owner approves it (never in a locked period); every other kind never hard-deletes.
  const problems = changeProblems(locks ?? data.periodLocks, data, after, kind === 'records_edit' ? { noHardDeletes: false } : undefined);
  const diffs: RecordDiff[] = [];
  for (const list of ['transactions', 'expenses', 'documents', 'services', 'clients'] as const) {
    const was = new Map<string, any>(((data as any)[list] || []).map((r: any) => [r.id, r]));
    const now = new Map<string, any>(((after as any)[list] || []).map((r: any) => [r.id, r]));
    for (const id of new Set([...was.keys(), ...now.keys()])) {
      const a = was.get(id) ?? null, b = now.get(id) ?? null;
      if (stableJson(a) === stableJson(b)) continue;
      const src = b || a;
      diffs.push({ list, id, label: list === 'documents' ? `${src.documentNumber || id}` : list === 'services' || list === 'clients' ? `${src.name || id}` : `${src.description || id}`, before: a, after: b });
    }
  }
  const invoices: ChangeEffects['invoices'] = [];
  for (const d of diffs.filter(x => x.list === 'documents' && x.before && x.after)) {
    const pb = Number(d.before.amountPaid) || 0, pa = Number(d.after.amountPaid) || 0;
    if (pb !== pa || d.before.status !== d.after.status) invoices.push({ number: d.label, paidBefore: pb, paidAfter: pa, balanceBefore: Number(d.before.balanceDue ?? d.before.total) || 0, balanceAfter: Number(d.after.balanceDue ?? d.after.total) || 0 });
  }
  return {
    ok: problems.length === 0, problems, error: problems[0], summary: out.summary || KIND_LABEL[kind], diffs, warnings: out.warnings, duplicateOf: out.duplicateOf,
    effects: { ledgerNet: { before: net(data), after: net(after) }, invoices, recordsChanged: diffs.length, ...(MONEY_KINDS.includes(kind) ? { accounts: accountDeltas(data, after) } : {}), ...(kind === 'owner_entry' ? (() => { const biz = after.transactions?.[0]?.businessId || data.activeBusinessId || null; return { owner: { before: ownerAccountOf(data, biz).balance, after: ownerAccountOf(after, biz).balance } }; })() : {}), ...(kind === 'expense_paid_by' || kind === 'records_edit' ? { figures: { before: paidByFigures(data, args.businessId), after: paidByFigures(after, args.businessId) } } : {}) }, data: after
  };
}

/** Trims the records kept with a pending change (long lists, big fields). */
const BIG_FIELDS = ['paymentLog', 'paymentAttachments', 'receiptImage'];
// JSON round trip: Firestore refuses `undefined` fields, which a freshly built record can carry.
const brief = (r: any) => { if (!r) return r; const o = JSON.parse(JSON.stringify(r)); for (const k of BIG_FIELDS) delete o[k]; return o; };
export const briefDiffs = (diffs: RecordDiff[]) => diffs.slice(0, 50).map(d => ({ ...d, before: brief(d.before), after: brief(d.after) }));

import type { CRMData, Transaction } from '../types';
import { changeProblems, type PeriodLocks } from './periodLocks';
import { stableJson } from './workspaceRecords';
import { linkPaymentToLedger } from './ledgerGaps';
import { editPayment, removePayment, type PaymentPatch } from './paymentEdits';
import { makeOwnerEntry, type OwnerEntryKind } from './expenseUse';
import { recordPayment } from './payments';
import { declineQuote, extendQuote, effectiveStatus } from './quoteStatus';
import { applyRecordEdits, type RecordEdit } from './recordEdits';
import { addOtherIncome } from './otherIncome';
import { paidByReview, markPaidByOwner, paidByFigures, type PaidByFigures } from './paidByMe';

// Pending changes: an assistant (an API key or an OAuth connection) never changes the books itself. It asks
// for a change; the change is worked out here on a COPY of the books, with the same functions the app uses,
// and kept with a before and after and the totals it would move. A person approves it in the app (or a
// personal key with bookkeeping access confirms it), and only then is it worked out again on the live books
// and written. Pure: no database here (server/pendingChanges.ts keeps them).

export type ChangeKind =
  | 'ledger_edit' | 'ledger_reversal' | 'owner_entry'
  | 'payment_link' | 'payment_edit' | 'payment_void' | 'payment_split'
  | 'statement_match' | 'statement_import' | 'expense_paid_by' | 'quote_status' | 'service_add' | 'income_add' | 'records_edit';

export const CHANGE_KINDS: ChangeKind[] = ['ledger_edit', 'ledger_reversal', 'owner_entry', 'payment_link', 'payment_edit', 'payment_void', 'payment_split', 'statement_match', 'statement_import', 'expense_paid_by', 'quote_status', 'service_add', 'income_add', 'records_edit'];

export const KIND_LABEL: Record<ChangeKind, string> = {
  ledger_edit: 'Change a Ledger line', ledger_reversal: 'Reverse a Ledger line', owner_entry: "Owner's account entry",
  payment_link: 'Link a payment to the Ledger', payment_edit: 'Change a payment', payment_void: 'Void a payment',
  payment_split: 'Split a payment', statement_match: 'Match a bank line', statement_import: 'Add lines from a bank statement', expense_paid_by: 'Mark expenses as paid by the owner', quote_status: 'Change a quote\'s status', service_add: 'Add items to your rate card', income_add: 'Record other income', records_edit: 'Edit records'
};

export interface ChangeResult { data: CRMData; error?: string; summary?: string }
type Args = Record<string, any>;
const r2 = (n: number) => Math.round(n * 100) / 100;
const today = () => new Date().toISOString().slice(0, 10);
const str = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function ledgerEdit(data: CRMData, a: Args): ChangeResult {
  const tx = (data.transactions || []).find(t => t.id === a.transactionId);
  if (!tx) return { data, error: 'That Ledger line was not found.' };
  if (tx.documentId && (a.amount !== undefined)) return { data, error: 'This line records a payment on an invoice. Change the payment instead so the invoice stays in step.' };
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

function ownerEntry(data: CRMData, a: Args): ChangeResult {
  const kind = a.kind as OwnerEntryKind;
  if (!['funding', 'repayment', 'drawing'].includes(kind)) return { data, error: 'kind must be funding, repayment or drawing.' };
  const amount = Number(a.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { data, error: 'Amount must be more than zero.' };
  if (!DATE.test(str(a.date))) return { data, error: 'Date must be YYYY-MM-DD.' };
  const tx = makeOwnerEntry(kind, { amount, date: str(a.date), note: str(a.note, 300), accountId: str(a.accountId, 80) || undefined, businessId: str(a.businessId, 80) || data.activeBusinessId || undefined });
  // A stable id so approving the same change twice can't add two lines.
  const id = `tx-own-${str(a.changeId, 40) || tx.id}`;
  if ((data.transactions || []).some(t => t.id === id)) return { data, error: 'That entry is already in the Ledger.' };
  return { data: { ...data, transactions: [{ ...tx, id }, ...(data.transactions || [])] }, summary: `Owner's account: ${kind} ${amount.toFixed(2)}` };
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

const HANDLERS: Record<ChangeKind, (d: CRMData, a: Args) => ChangeResult> = {
  ledger_edit: ledgerEdit, ledger_reversal: ledgerReversal, owner_entry: ownerEntry, payment_link: paymentLink, payment_edit: paymentEdit,
  payment_void: paymentVoid, payment_split: paymentSplit, statement_match: statementMatch, statement_import: statementImport, expense_paid_by: expensePaidBy, quote_status: quoteStatus, service_add: serviceAdd, income_add: incomeAdd, records_edit: recordsEdit
};

export interface RecordDiff { list: string; id: string; label: string; before: any | null; after: any | null }
export interface ChangeEffects {
  /** Sum of Ledger amounts: money in less money out, before and after. */
  ledgerNet: { before: number; after: number };
  /** Invoices whose amount paid or balance moves. */
  invoices: { number: string; paidBefore: number; paidAfter: number; balanceBefore: number; balanceAfter: number }[];
  recordsChanged: number;
  /** For "paid by" changes: the owner's account moves; money in, expenses and VAT must not. */
  figures?: { before: PaidByFigures; after: PaidByFigures };
}
export interface Plan { ok: boolean; error?: string; problems: string[]; summary: string; diffs: RecordDiff[]; effects: ChangeEffects; data?: CRMData }

const net = (d: CRMData) => r2((d.transactions || []).reduce((s, t) => s + (Number(t.amount) || 0), 0));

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
    ok: problems.length === 0, problems, error: problems[0], summary: out.summary || KIND_LABEL[kind], diffs,
    effects: { ledgerNet: { before: net(data), after: net(after) }, invoices, recordsChanged: diffs.length, ...(kind === 'expense_paid_by' || kind === 'records_edit' ? { figures: { before: paidByFigures(data, args.businessId), after: paidByFigures(after, args.businessId) } } : {}) }, data: after
  };
}

/** Trims the records kept with a pending change (long lists, big fields). */
const BIG_FIELDS = ['paymentLog', 'paymentAttachments', 'receiptImage'];
const brief = (r: any) => { if (!r) return r; const o = { ...r }; for (const k of BIG_FIELDS) delete o[k]; return o; };
export const briefDiffs = (diffs: RecordDiff[]) => diffs.slice(0, 50).map(d => ({ ...d, before: brief(d.before), after: brief(d.after) }));

import type { CRMData, CRMDocument, DocumentPayment, PaymentAuditEntry, Transaction } from '../types';
import { paymentsOf, round2, TOLERANCE } from './documentPayments';
import { buildPaymentReceipt } from './payments';
import { invoiceTreatment, paymentVatShare, type VatTreatment } from './vatTreatment';
import { PACK_CURRENCY } from './countryPack';

// Editing and removing a payment received on an invoice. The payment, its ledger entry and its receipt always
// change together, the invoice's status, amount paid and balance due are worked out again from the payments that
// are left, and every change is written to the invoice's `paymentLog`. Nothing here sends anything to anyone.

export interface PaymentPatch {
  date?: string;
  /** This payment's new amount, in the invoice's currency. */
  amount?: number;
  /** What actually reached the account in the home currency (foreign invoices): confirms the exchange rate for this payment. */
  amountHome?: number;
  method?: string;
  reference?: string;
  /** The bank, cash or mobile money account the money went into ('' puts it back to "not assigned"). */
  accountId?: string;
  /** How VAT applies to its ledger line; left out, the line keeps what it has. */
  vatTreatment?: VatTreatment;
}
export interface PaymentChangeOptions { by?: string; now?: string }
export interface PaymentChangeResult { data: CRMData; error?: string; payment?: DocumentPayment }

const snap = (p: DocumentPayment, tx?: Transaction) => ({
  date: p.date, amount: p.amount,
  ...(p.method ? { method: p.method } : {}),
  ...(p.reference ? { reference: p.reference } : {}),
  ...((tx?.accountId) ? { accountId: tx.accountId } : {})
});

/** The ledger entry that recorded a payment: the one it points to, or (older payments) a single matching line. */
export function ledgerEntryFor(data: CRMData, doc: CRMDocument, p: DocumentPayment): Transaction | undefined {
  const txs = data.transactions || [];
  if (p.transactionId) return txs.find(t => t.id === p.transactionId);
  const byLink = txs.find(t => t.documentId === doc.id && t.paymentId === p.id);
  if (byLink) return byLink;
  const matches = p.ledgered === false ? [] : txs.filter(t => t.documentId === doc.id && t.category === 'Consulting Revenue' && (t.date || '').slice(0, 10) === p.date && Math.abs((t.originalAmount ?? t.amount) - p.amount) <= TOLERANCE);
  if (matches.length === 1) return matches[0];
  // A line linked to this invoice for the same amount within a week of the payment, whatever its category or exact date
  // (entered by hand, or linked later). Only when exactly one line fits.
  const near = txs.filter(t => t.documentId === doc.id && !t.paymentId && Math.abs((t.originalAmount ?? t.amount) - p.amount) <= TOLERANCE
    && Math.abs(Date.parse((t.date || '').slice(0, 10)) - Date.parse(p.date)) <= 7 * 86_400_000);
  return near.length === 1 ? near[0] : undefined;
}

/** Status, amount paid and balance due from the payments that are left. Never back to draft; overdue is worked out from the due date when shown. */
export function settleInvoice(doc: CRMDocument, payments: DocumentPayment[]): CRMDocument {
  const paid = round2(payments.reduce((s, p) => s + p.amount, 0));
  const balance = Math.max(0, round2((doc.total || 0) - paid));
  const next: CRMDocument = { ...doc, payments, amountPaid: paid, balanceDue: balance };
  if (doc.status !== 'cancelled' && doc.status !== 'draft') {
    if (paid > TOLERANCE && balance <= TOLERANCE) next.status = 'paid';
    else if (paid > TOLERANCE) next.status = 'partial';
    else next.status = 'sent';
  }
  if (next.status === 'partial') next.partiallyPaidAmount = paid; else delete next.partiallyPaidAmount;
  const last = [...payments].sort((a, b) => a.date.localeCompare(b.date)).pop();
  if (last) { next.paymentDate = last.date; if (last.method) next.paymentMethod = last.method; }
  else {
    for (const k of ['paymentDate', 'paymentMethod', 'paidAmountForeign', 'paidAmountHome', 'exchangeRate', 'bankFeesDeduction', 'netReceivedHome', 'paymentExchangeNotes', 'partialLoggedAmount'] as const) delete (next as any)[k];
  }
  if (payments.length && next.status === 'partial') next.paidAmountForeign = paid;
  if (payments.length) next.partialLoggedAmount = round2(payments.filter(p => p.ledgered !== false).reduce((s, p) => s + p.amount, 0));
  return next;
}

const withLog = (doc: CRMDocument, entry: PaymentAuditEntry): CRMDocument => ({ ...doc, paymentLog: [...(doc.paymentLog || []), entry] });

function find(data: CRMData, docId: string, paymentId: string) {
  const found = data.documents.find(d => d.id === docId);
  if (!found) return { error: 'Document not found.' } as const;
  if (found.type !== 'invoice') return { error: 'Only an invoice has payments.' } as const;
  const payments = paymentsOf(found);
  const payment = payments.find(p => p.id === paymentId);
  if (!payment) return { error: 'That payment was not found on this invoice.' } as const;
  return { doc: found, payments, payment } as const;
}

/** Changes a payment's date, amount, method, reference or account, and brings its ledger entry and receipt into line. */
export function editPayment(data: CRMData, docId: string, paymentId: string, patch: PaymentPatch, opts: PaymentChangeOptions = {}): PaymentChangeResult {
  const f = find(data, docId, paymentId);
  if ('error' in f) return { data, error: f.error };
  const { doc, payments, payment } = f;
  if (doc.status === 'cancelled') return { data, error: 'A cancelled invoice cannot be changed.' };
  const date = patch.date !== undefined ? String(patch.date).slice(0, 10) : payment.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { data, error: 'Choose a valid date.' };
  const amount = patch.amount !== undefined ? round2(Number(patch.amount)) : payment.amount;
  if (!Number.isFinite(amount) || amount === 0 || (amount < 0 && !payment.correction)) return { data, error: 'Enter an amount greater than zero.' };
  const others = round2(payments.filter(p => p.id !== payment.id).reduce((s, p) => s + p.amount, 0));
  if (others + amount > (doc.total || 0) + TOLERANCE) return { data, error: `That is more than the invoice is still owed (${round2(Math.max(0, (doc.total || 0) - others)).toFixed(2)}).` };

  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const docCur = doc.currency || home;
  const tx = ledgerEntryFor(data, doc, payment);
  const oldHome = payment.amountHome ?? (docCur === home ? payment.amount : tx ? tx.amount : payment.amount);
  const newHome = docCur === home || payment.amount === 0 ? amount
    : patch.amountHome !== undefined && Number.isFinite(Number(patch.amountHome)) && Number(patch.amountHome) > 0 ? round2(Number(patch.amountHome))
    : round2(oldHome * (amount / payment.amount));
  const method = patch.method !== undefined ? patch.method : payment.method;
  const reference = patch.reference !== undefined ? patch.reference : payment.reference;

  const updatedPayment: DocumentPayment = { ...payment, date, amount, amountHome: newHome, ...(method ? { method } : {}), ...(reference ? { reference } : {}) };
  if (!reference) delete updatedPayment.reference;
  if (patch.accountId !== undefined) { if (patch.accountId) updatedPayment.accountId = patch.accountId; else delete updatedPayment.accountId; }
  const after = payments.map(p => p.id === payment.id ? updatedPayment : p);

  let transactions = data.transactions || [];
  let ledgerNote = 'No ledger entry to change.';
  if (tx) {
    const treatment = patch.vatTreatment ?? tx.vatTreatment ?? invoiceTreatment(doc);
    const originalAmount = round2((tx.originalAmount ?? payment.amount) + (amount - payment.amount));
    const txAmount = round2(tx.amount + (newHome - oldHome));
    const accountId = patch.accountId !== undefined ? patch.accountId : tx.accountId;
    const edited: Transaction = {
      ...tx, date, amount: txAmount, originalAmount,
      description: tx.description.replace(/\(([A-Z]{3}) [\d,]+\.\d{2}\)/, (_m, c) => `(${c} ${originalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })})`),
      paymentMethod: method, bankName: method?.includes('Bank') ? 'Bank Transfer' : (method || tx.bankName),
      referenceNumber: reference || tx.referenceNumber,
      vatTreatment: treatment,
      vatAmount: treatment === 'standard' && doc.total > 0 ? round2(txAmount * (doc.vatAmount / doc.total)) : 0
    };
    if (accountId) edited.accountId = accountId; else delete edited.accountId;
    if (!reference && !tx.referenceNumber) delete edited.referenceNumber;
    transactions = transactions.map(t => t.id === tx.id ? edited : t);
    ledgerNote = 'Ledger entry updated.';
  }

  let documents = data.documents;
  let receiptNote = '';
  if (payment.receiptId) {
    const rec = documents.find(d => d.id === payment.receiptId);
    if (rec) {
      const inv = settleInvoice(doc, after);
      const fresh = buildPaymentReceipt({ ...data, documents: documents.filter(d => d.id !== rec.id) }, inv, updatedPayment);
      documents = documents.map(d => d.id === rec.id ? { ...d, items: fresh.items, subtotal: fresh.subtotal, vatAmount: fresh.vatAmount, total: fresh.total, issueDate: date, paymentDate: date, paymentMethod: method, notes: fresh.notes, updatedAt: opts.now || new Date().toISOString() } : d);
      receiptNote = ' Receipt updated.';
    }
  }

  const at = opts.now || new Date().toISOString();
  const settled = withLog(settleInvoice({ ...doc, updatedAt: at }, after), { at, ...(opts.by ? { by: opts.by } : {}), action: 'edited', paymentId: payment.id, before: snap(payment, tx), after: snap(updatedPayment, tx && patch.accountId !== undefined ? { ...tx, accountId: patch.accountId || undefined } : tx), note: ledgerNote + receiptNote });
  documents = documents.map(d => d.id === doc.id ? settled : d);
  return { data: { ...data, documents, transactions }, payment: updatedPayment };
}

/**
 * Takes a payment off an invoice: its ledger entry is reversed (taken out of the ledger), its receipt is voided (kept, marked
 * cancelled, so receipt numbers stay in order), and status, amount paid and balance due are worked out from what is left.
 */
export function removePayment(data: CRMData, docId: string, paymentId: string, opts: PaymentChangeOptions = {}): PaymentChangeResult {
  const f = find(data, docId, paymentId);
  if ('error' in f) return { data, error: f.error };
  const { doc, payments, payment } = f;
  if (doc.status === 'cancelled') return { data, error: 'A cancelled invoice cannot be changed.' };
  const at = opts.now || new Date().toISOString();
  const left = payments.filter(p => p.id !== payment.id);
  const tx = ledgerEntryFor(data, doc, payment);

  let transactions = data.transactions || [];
  let note = 'No ledger entry to reverse.';
  let withheldBack = 0;
  if (tx) {
    // Other earlier payments can have been swept into the same entry; only this payment's part is taken out.
    const remaining = round2((tx.originalAmount ?? payment.amount) - payment.amount);
    const homePart = payment.amountHome ?? tx.amount;
    if (Math.abs(remaining) <= TOLERANCE) {
      transactions = transactions.filter(t => t.id !== tx.id);
      note = 'Ledger entry reversed.';
    } else {
      transactions = transactions.map(t => t.id === tx.id ? { ...t, amount: round2(t.amount - homePart), originalAmount: remaining } : t);
      note = 'This payment’s part of the ledger entry was taken out.';
    }
    const pt = transactions.find(t => t.id === `${tx.id}-pt`);
    if (pt) { withheldBack = pt.amount; transactions = transactions.filter(t => t.id !== pt.id); }
  }

  let documents = data.documents;
  if (payment.receiptId) {
    const rec = documents.find(d => d.id === payment.receiptId);
    if (rec) {
      documents = documents.map(d => d.id === rec.id ? { ...d, status: 'cancelled' as const, notes: `${d.notes ? d.notes + ' ' : ''}Voided: the payment it recorded was removed on ${at.slice(0, 10)}.`, updatedAt: at } : d);
      note += ' Receipt voided.';
    }
  }

  let next: CRMDocument = settleInvoice({ ...doc, updatedAt: at }, left);
  if (payment.receiptId && doc.receiptId === payment.receiptId) {
    const other = left.map(p => p.receiptId).filter((id): id is string => !!id && documents.some(d => d.id === id && d.status !== 'cancelled')).pop();
    if (other) next.receiptId = other; else delete next.receiptId;
  }
  if (withheldBack > 0 && doc.withholdingTax) {
    const amt = round2(doc.withholdingTax.amount - withheldBack);
    if (amt > TOLERANCE) next.withholdingTax = { ...doc.withholdingTax, amount: amt }; else delete next.withholdingTax;
  }
  next = withLog(next, { at, ...(opts.by ? { by: opts.by } : {}), action: 'removed', paymentId: payment.id, before: snap(payment, tx), note });
  documents = documents.map(d => d.id === doc.id ? next : d);
  return { data: { ...data, documents, transactions }, payment };
}

export interface ReceiptMismatch { docId: string; number: string; paymentId: string; paymentDate: string; paymentAmount: number; receiptId: string; receiptNumber: string; receiptTotal: number; currency: string }

/** Receipts that no longer match the payment they record (a different total or date). Only reports. */
export function findReceiptMismatches(data: CRMData, businessId?: string | null): ReceiptMismatch[] {
  const out: ReceiptMismatch[] = [];
  const byId = new Map(data.documents.map(d => [d.id, d]));
  for (const d of data.documents) {
    if (d.type !== 'invoice' || !d.payments?.length) continue;
    if (businessId && d.businessId !== businessId) continue;
    for (const p of paymentsOf(d)) {
      const rec = p.receiptId ? byId.get(p.receiptId) : undefined;
      if (!rec || rec.status === 'cancelled') continue;
      if (Math.abs((rec.total || 0) - p.amount) <= TOLERANCE && (!rec.issueDate || rec.issueDate.slice(0, 10) === p.date)) continue;
      out.push({ docId: d.id, number: d.documentNumber, paymentId: p.id, paymentDate: p.date, paymentAmount: p.amount, receiptId: rec.id, receiptNumber: rec.documentNumber, receiptTotal: rec.total || 0, currency: d.currency || data.userProfile?.defaultCurrency || PACK_CURRENCY });
    }
  }
  return out;
}

/** Makes the listed receipts (by receipt id, or all) say what their payment says. Receipt numbers stay; nothing else changes. */
export function regenerateReceipts(data: CRMData, only?: string[]): { data: CRMData; fixed: number } {
  const list = findReceiptMismatches(data).filter(m => !only || only.includes(m.receiptId));
  if (!list.length) return { data, fixed: 0 };
  let documents = data.documents;
  const now = new Date().toISOString();
  for (const m of list) {
    const inv = documents.find(d => d.id === m.docId)!;
    const p = paymentsOf(inv).find(x => x.id === m.paymentId)!;
    const fresh = buildPaymentReceipt({ ...data, documents: documents.filter(d => d.id !== m.receiptId) }, inv, p);
    documents = documents.map(d => d.id === m.receiptId ? { ...d, items: fresh.items, subtotal: fresh.subtotal, vatAmount: fresh.vatAmount, total: fresh.total, issueDate: p.date, paymentDate: p.date, paymentMethod: p.method, notes: fresh.notes, updatedAt: now } : d);
  }
  return { data: { ...data, documents }, fixed: list.length };
}

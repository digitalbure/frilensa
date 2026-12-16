import type { CRMData, CRMDocument, DocumentPayment, Transaction } from '../types';
import { paymentsOf, round2, TOLERANCE } from './documentPayments';
import { invoiceTreatment, isInvoicePaymentLine, paymentVatShare } from './vatTreatment';
import { convertCurrency } from './currencies';
import { ledgerEntryFor } from './paymentEdits';
import { EXTRA_KINDS, extraLine, type ExtraKind } from './extraMoney';
import { PACK_CURRENCY } from './countryPack';

// Paid invoices that never reached the Ledger (a status changed by hand, or an old import) are found here and can be
// added with one press. Nothing is changed on its own: `findLedgerGaps` only reports, `addMissingLedgerEntries` adds.

export interface LedgerMatch {
  paymentId: string; paymentDate: string; paymentAmount: number;
  txId: string; txDate: string; txAmount: number; txDescription: string;
  /** 'yes': the line names the same client; 'unknown': the line has no client, so only amount and date agree. */
  client: 'yes' | 'unknown';
}
export interface LedgerGap {
  docId: string; number: string; client?: string; currency: string; paid: number; inLedger: number; missing: number; payments: number;
  /** Existing Ledger lines that may already record a payment that has none. Review them before adding anything. */
  matches: LedgerMatch[];
}

/** How many days apart a hand-entered line and the payment may be and still count as the same money. */
export const MATCH_DAYS = 7;
const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86_400_000;

/**
 * Ledger lines entered by hand that may already record this payment: money in, not tied to any invoice or payment,
 * the same amount (in the invoice's currency, or what reached the account), within a week, for the same business and,
 * when the line names one, the same client.
 */
export function findLedgerCandidates(data: CRMData, d: CRMDocument, p: DocumentPayment, windowDays = MATCH_DAYS): LedgerMatch[] {
  const out: LedgerMatch[] = [];
  for (const t of data.transactions || []) {
    if (t.amount <= 0 || t.ownerEntry || t.transferId || t.expenseId || t.documentId || t.paymentId || t.category === 'Provisional Tax Withheld') continue;
    if (t.businessId && d.businessId && t.businessId !== d.businessId) continue;
    if (t.clientId && d.clientId && t.clientId !== d.clientId) continue;
    const sameAmount = Math.abs((t.originalAmount ?? t.amount) - p.amount) <= 0.01 || (p.amountHome !== undefined && Math.abs(t.amount - p.amountHome) <= 0.01);
    // A line that names the invoice is the payment even if it was entered weeks later; otherwise amount and date must agree.
    const namesInvoice = !!d.documentNumber && (t.description || '').toLowerCase().includes(d.documentNumber.toLowerCase());
    if (!sameAmount || dayDiff(t.date || '', p.date) > (namesInvoice ? 60 : windowDays)) continue;
    out.push({ paymentId: p.id, paymentDate: p.date, paymentAmount: p.amount, txId: t.id, txDate: (t.date || '').slice(0, 10), txAmount: t.amount, txDescription: t.description || '', client: t.clientId && t.clientId === d.clientId ? 'yes' : 'unknown' });
  }
  return out.sort((a, b) => dayDiff(a.txDate, p.date) - dayDiff(b.txDate, p.date));
}

const ids = (t: Transaction) => (t.documentId || '').split(',').map(s => s.trim()).filter(Boolean);

function gapFor(data: CRMData, d: CRMDocument, byDoc?: Map<string, Transaction[]>): { missing: number; inLedger: number; paid: number } | null {
  if (d.type !== 'invoice' || (d.status !== 'paid' && d.status !== 'partial')) return null;
  const paid = round2(paymentsOf(d).reduce((s, p) => s + p.amount, 0));
  if (paid <= TOLERANCE) return null;
  const linked = (byDoc ? (byDoc.get(d.id) || []) : (data.transactions || []).filter(t => ids(t).includes(d.id))).filter(t => t.category !== 'Provisional Tax Withheld');
  // A ledger line that covers several invoices at once is left alone: how it is shared out is the owner's call.
  if (linked.some(t => ids(t).length > 1)) return null;
  let inLedger = round2(linked.reduce((s, t) => s + (t.originalAmount ?? t.amount), 0));
  // A payment that points at its own Ledger line is covered by it, even when the line doesn't name the invoice (the payment-link check
  // and this one must agree). Its share counts as the payment's amount, which is what that line records.
  const have = new Set(linked.map(t => t.id));
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  for (const p of paymentsOf(d)) {
    if (!p.transactionId || have.has(p.transactionId) || p.amount <= 0) continue;
    const t = (data.transactions || []).find(x => x.id === p.transactionId);
    if (!t || ids(t).length > 1 || (t.documentId && !ids(t).includes(d.id)) || t.category === 'Provisional Tax Withheld') continue;
    have.add(t.id);
    inLedger = round2(inLedger + (t.originalAmount ?? ((d.currency || home) === home ? t.amount : p.amount)));
  }
  const missing = round2(paid - inLedger);
  return missing > TOLERANCE ? { missing, inLedger, paid } : null;
}

/** Paid or part-paid invoices whose payments are not (all) in the Ledger. */
export function findLedgerGaps(data: CRMData, businessId?: string | null): LedgerGap[] {
  const out: LedgerGap[] = [];
  // One pass over the Ledger, so thousands of invoices stay quick.
  const byDoc = new Map<string, Transaction[]>();
  for (const t of data.transactions || []) for (const id of ids(t)) { const l = byDoc.get(id); if (l) l.push(t); else byDoc.set(id, [t]); }
  const clientName = new Map((data.clients || []).map(c => [c.id, c.name]));
  for (const d of data.documents || []) {
    if (businessId && d.businessId !== businessId) continue;
    const g = gapFor(data, d, byDoc);
    if (!g) continue;
    const matches = paymentsOf(d).filter(p => !p.transactionId && p.amount > 0 && !ledgerEntryFor(data, d, p)).flatMap(p => findLedgerCandidates(data, d, p));
    out.push({ docId: d.id, number: d.documentNumber, client: clientName.get(d.clientId), currency: d.currency || data.userProfile?.defaultCurrency || PACK_CURRENCY,
      paid: g.paid, inLedger: g.inLedger, missing: g.missing, payments: paymentsOf(d).length, matches });
  }
  return out;
}

/** Adds the missing Ledger entries (one per payment that has none) for the given invoices, or for every gap found. */
export function addMissingLedgerEntries(data: CRMData, only?: string[], opts: { addAnyway?: string[] } = {}): { data: CRMData; added: number; skippedForReview: number } {
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  let transactions = data.transactions || [];
  let added = 0, skippedForReview = 0;
  const anyway = new Set(opts.addAnyway || []);
  const documents = data.documents.map(d => {
    if (only && !only.includes(d.id)) return d;
    const g = gapFor({ ...data, transactions }, d);
    if (!g) return d;
    const docCur = d.currency || home;
    const rates = data.businesses.find(b => b.id === d.businessId)?.customExchangeRates;
    const rate = docCur === home ? 1 : (d.exchangeRate || convertCurrency(1, docCur, home, rates?.[docCur]).rate);
    let remaining = g.missing;
    const treatment = invoiceTreatment(d);
    const payments: DocumentPayment[] = paymentsOf(d).map(p => ({ ...p }));
    const sorted = payments.filter(p => !p.transactionId && p.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
    for (const p of sorted) {
      if (remaining <= TOLERANCE) break;
      // A line already linked to this invoice (same amount, within a week) is this payment's own line.
      if (ledgerEntryFor({ ...data, transactions }, d, p)) continue;
      // A hand-entered line may already record this payment: never add a second one without being told to.
      if (!anyway.has(p.id) && findLedgerCandidates({ ...data, transactions }, d, p).length) { skippedForReview++; continue; }
      const amt = round2(Math.min(p.amount, remaining));
      const homeAmt = round2(docCur === home ? amt : (p.amountHome !== undefined && p.amount > 0 ? p.amountHome * (amt / p.amount) : amt * rate));
      const id = `tx-gap-${d.id}-${p.id}`.slice(0, 120);
      transactions = [{
        id, date: p.date, amount: homeAmt, category: 'Consulting Revenue', status: 'reconciled', confidence: 100,
        description: `Payment received for INVOICE #${d.documentNumber} (${docCur} ${amt.toLocaleString(undefined, { minimumFractionDigits: 2 })}), added to your Ledger afterwards`,
        bankName: p.method?.includes('Bank') ? 'Bank Transfer' : (p.method || 'Cash'), paymentMethod: p.method, currency: docCur, originalAmount: amt,
        exchangeRate: docCur === home ? undefined : rate, documentId: d.id, businessId: d.businessId, projectId: d.projectId, clientId: d.clientId,
        vatTreatment: treatment, vatAmount: treatment === 'standard' && docCur === home ? paymentVatShare(d, amt, treatment) : treatment === 'standard' ? round2(homeAmt * (d.vatAmount / d.total)) : 0
      } as Transaction, ...transactions];
      p.transactionId = id; p.ledgered = true; p.amountHome = p.amountHome ?? homeAmt;
      remaining = round2(remaining - amt);
      added++;
    }
    return { ...d, payments };
  });
  Object.values(documents).forEach(d => { if ((d as any).payments === undefined) delete (d as any).payments; });
  return { data: added ? { ...data, documents, transactions } : data, added, skippedForReview };
}

export interface PaymentVatMismatch { txId: string; docId: string; number: string; date: string; amount: number; recorded: number; correct: number;
  /** Set when the fix would raise VAT or the line is bigger than its invoice: left unticked, for a person to decide. */
  review?: 'raises' | 'over_invoice' }

/**
 * Payment Ledger lines whose VAT is not the payment's share of the invoice's VAT. Before this fix every part payment
 * carried the whole invoice's VAT. This only reports (the VAT return itself is worked out from the invoice and its payments).
 */
export function findPaymentVatMismatches(data: CRMData): PaymentVatMismatch[] {
  const out: PaymentVatMismatch[] = [];
  const docs = new Map((data.documents || []).map(d => [d.id, d]));
  for (const t of data.transactions || []) {
    if (!isInvoicePaymentLine(t)) continue;
    const d = docs.get(t.documentId!);
    if (!d || d.type !== 'invoice' || !(d.total > 0)) continue;
    const treatment = t.vatTreatment ?? invoiceTreatment(d);
    // Never more than the invoice's own VAT, even when the line is bigger than the invoice (an extra refund or tip on top).
    const correct = treatment === 'standard' ? Math.min(round2(t.amount * (d.vatAmount / d.total)), round2(d.vatAmount || 0)) : 0;
    const recorded = t.vatAmount || 0;
    if (Math.abs(recorded - correct) > 0.01) {
      const review = t.amount - d.total > 0.01 ? 'over_invoice' : correct > recorded + 0.01 ? 'raises' : undefined;
      out.push({ txId: t.id, docId: d.id, number: d.documentNumber, date: (t.date || '').slice(0, 10), amount: t.amount, recorded, correct, ...(review ? { review } : {}) });
    }
  }
  return out;
}

/** Sets the VAT on those lines to the payment's share, and records the treatment they follow. Changes nothing else. */
export function fixPaymentLineVat(data: CRMData, onlyTxIds?: string[]): { data: CRMData; fixed: number } {
  const only = onlyTxIds ? new Set(onlyTxIds) : null;
  // Lines marked for review are changed only when named on purpose.
  const bad = new Map(findPaymentVatMismatches(data).filter(m => only ? only.has(m.txId) : !m.review).map(m => [m.txId, m]));
  if (!bad.size) return { data, fixed: 0 };
  const docs = new Map((data.documents || []).map(d => [d.id, d]));
  const transactions = (data.transactions || []).map(t => {
    const m = bad.get(t.id);
    return m ? { ...t, vatAmount: m.correct, vatTreatment: t.vatTreatment ?? invoiceTreatment(docs.get(m.docId)!) } : t;
  });
  return { data: { ...data, transactions }, fixed: bad.size };
}


/** Links a payment to an existing Ledger line, both ways (the payment points to the line, the line to the invoice and payment). Changes no amount. */
export function linkPaymentToLedger(data: CRMData, docId: string, paymentId: string, txId: string): { data: CRMData; error?: string } {
  const doc = data.documents.find(d => d.id === docId);
  const tx = (data.transactions || []).find(t => t.id === txId);
  if (!doc || doc.type !== 'invoice') return { data, error: 'That invoice was not found.' };
  if (!tx) return { data, error: 'That Ledger line was not found.' };
  const p = paymentsOf(doc).find(x => x.id === paymentId);
  if (!p) return { data, error: 'That payment was not found.' };
  if (tx.documentId && tx.documentId !== docId) return { data, error: 'That Ledger line is already linked to another invoice.' };
  if (tx.paymentId && tx.paymentId !== paymentId) return { data, error: 'That Ledger line is already linked to another payment.' };
  const documents = data.documents.map(d => d.id !== docId ? d : { ...d, payments: paymentsOf(d).map(x => x.id === paymentId ? { ...x, transactionId: txId, ledgered: true, amountHome: x.amountHome ?? tx.amount } : x) });
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const docCur = doc.currency || home;
  // A foreign-currency payment matched on what reached the account: keep the invoice-currency amount so the check compares like with like.
  const foreign = docCur !== home && tx.originalAmount === undefined ? { originalAmount: p.amount, currency: docCur } : {};
  const transactions = (data.transactions || []).map(t => t.id !== txId ? t : { ...t, ...foreign, documentId: docId, paymentId, businessId: t.businessId || doc.businessId, clientId: t.clientId || doc.clientId, projectId: t.projectId || doc.projectId });
  return { data: { ...data, documents, transactions } };
}

/** The account a payment went into: its Ledger line's, else the one kept on the payment itself. */
export function paymentAccountId(data: CRMData, doc: CRMDocument, p: DocumentPayment): string | undefined {
  return ledgerEntryFor(data, doc, p)?.accountId || p.accountId || undefined;
}

/**
 * Before Ledger lines are removed, copies each one's account onto the payment it paid, so the payment keeps showing
 * where the money went. Returns the data with the payments updated; the lines themselves are left for the caller.
 */
export function keepPaymentAccounts(data: CRMData, txIds: string[]): CRMData {
  const gone = new Set(txIds);
  let changed = false;
  const documents = data.documents.map(d => {
    if (d.type !== 'invoice' || !d.payments?.length) return d;
    let touched = false;
    const payments = paymentsOf(d).map(p => {
      const tx = ledgerEntryFor(data, d, p);
      if (!tx || !gone.has(tx.id) || !tx.accountId || p.accountId === tx.accountId) return p;
      touched = true;
      return { ...p, accountId: tx.accountId };
    });
    if (!touched) return d;
    changed = true;
    return { ...d, payments };
  });
  return changed ? { ...data, documents } : data;
}

/**
 * Takes the link off again. The Ledger line and the payment both stay, and the payment keeps its account.
 * Works on any line that belongs to the payment, including ones matched only by amount and date.
 */
export function unlinkPaymentFromLedger(data: CRMData, docId: string, paymentId: string): CRMData {
  const doc = data.documents.find(d => d.id === docId);
  const p = doc && paymentsOf(doc).find(x => x.id === paymentId);
  if (!doc || !p) return data;
  const tx = ledgerEntryFor(data, doc, p);
  if (!tx) return data;
  const accountId = tx.accountId || p.accountId;
  const documents = data.documents.map(d => d.id !== docId ? d : { ...d, payments: paymentsOf(d).map(x => {
    if (x.id !== paymentId) return x;
    const { transactionId, ...rest } = x;
    return { ...rest, ledgered: false, ...(accountId ? { accountId } : {}) };
  }) });
  const transactions = (data.transactions || []).map(t => {
    if (t.id !== tx.id) return t;
    const { documentId, paymentId: _p, ...rest } = t;
    return rest as Transaction;
  });
  return { ...data, documents, transactions };
}

export interface HomeAmountDifference { docId: string; number: string; client?: string; currency: string; paymentId: string; paymentDate: string; txId: string; onPayment: number; inLedger: number }

/**
 * Payments whose home amount differs from their own Ledger line (one line for one payment): the line is what reached the account,
 * so it is the figure to keep. Only reports; `fixHomeAmounts` writes the payment's home amount and nothing else.
 */
export function findHomeAmountDifferences(data: CRMData, businessId?: string | null): HomeAmountDifference[] {
  const out: HomeAmountDifference[] = [];
  const clientName = new Map((data.clients || []).map(c => [c.id, c.name]));
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  for (const d of data.documents || []) {
    if (d.type !== 'invoice' || !d.payments?.length) continue;
    if (businessId && d.businessId !== businessId) continue;
    for (const p of paymentsOf(d)) {
      if (p.amountHome === undefined) continue;
      const tx = ledgerEntryFor(data, d, p);
      if (!tx || ids(tx).length !== 1 || tx.category === 'Provisional Tax Withheld') continue;
      // Only a line that is this payment's alone: its original amount (or, for home-currency invoices, its amount) is the payment.
      if (Math.abs((tx.originalAmount ?? tx.amount) - p.amount) > 0.01) continue;
      if (Math.abs(tx.amount - p.amountHome) <= 0.01) continue;
      out.push({ docId: d.id, number: d.documentNumber, client: clientName.get(d.clientId), currency: d.currency || home, paymentId: p.id, paymentDate: p.date, txId: tx.id, onPayment: round2(p.amountHome), inLedger: round2(tx.amount) });
    }
  }
  return out;
}

/** Sets each listed payment's home amount to its Ledger line's (the ones named in `only`, as "docId:paymentId", or all). */
export function fixHomeAmounts(data: CRMData, only?: string[]): { data: CRMData; fixed: number } {
  const list = findHomeAmountDifferences(data).filter(x => !only || only.includes(`${x.docId}:${x.paymentId}`));
  if (!list.length) return { data, fixed: 0 };
  const byDoc = new Map<string, Map<string, number>>();
  for (const x of list) { const m = byDoc.get(x.docId) || new Map<string, number>(); m.set(x.paymentId, x.inLedger); byDoc.set(x.docId, m); }
  const documents = data.documents.map(d => {
    const m = byDoc.get(d.id);
    return m ? { ...d, payments: paymentsOf(d).map(p => m.has(p.id) ? { ...p, amountHome: m.get(p.id)! } : p) } : d;
  });
  return { data: { ...data, documents }, fixed: list.length };
}

/**
 * After a Ledger line is edited, brings the home amount of the payment it belongs to in line with it
 * (one line for one payment only; shared lines are left alone).
 */
export function syncPaymentHomeFromLedger(data: CRMData, txIds: string[]): CRMData {
  const set = new Set(txIds);
  const list = findHomeAmountDifferences(data).filter(x => set.has(x.txId));
  return list.length ? fixHomeAmounts(data, list.map(x => `${x.docId}:${x.paymentId}`)).data : data;
}

export interface LedgerMismatch { docId: string; number: string; client?: string; currency: string; received: number; inLedger: number; difference: number; kind: 'over' | 'under' }

/**
 * Invoices whose linked Ledger lines don't add up to what was received on them. A missing line is a gap
 * (see findLedgerGaps); this finds lines that add up to more or less than the payments, so a typo or a
 * double entry shows. Lines shared by several invoices are left alone.
 */
export function findLedgerMismatches(data: CRMData, businessId?: string | null): LedgerMismatch[] {
  const out: LedgerMismatch[] = [];
  const byDoc = new Map<string, Transaction[]>();
  for (const t of data.transactions || []) for (const id of ids(t)) { const l = byDoc.get(id); if (l) l.push(t); else byDoc.set(id, [t]); }
  const clientName = new Map((data.clients || []).map(c => [c.id, c.name]));
  for (const d of data.documents || []) {
    if (d.type !== 'invoice' || (d.status !== 'paid' && d.status !== 'partial')) continue;
    if (businessId && d.businessId !== businessId) continue;
    const linked = (byDoc.get(d.id) || []).filter(t => t.category !== 'Provisional Tax Withheld');
    if (!linked.length || linked.some(t => ids(t).length > 1)) continue;
    const received = round2(paymentsOf(d).reduce((s, p) => s + p.amount, 0));
    const inLedger = round2(linked.reduce((s, t) => s + (t.originalAmount ?? t.amount), 0));
    const diff = round2(inLedger - received);
    // Under by a whole payment is a gap, not a mismatch.
    if (Math.abs(diff) <= 0.01 || (diff < 0 && gapFor(data, d, byDoc))) continue;
    out.push({ docId: d.id, number: d.documentNumber, client: clientName.get(d.clientId), currency: d.currency || data.userProfile?.defaultCurrency || PACK_CURRENCY, received, inLedger, difference: diff, kind: diff > 0 ? 'over' : 'under' });
  }
  return out;
}


export { EXTRA_KINDS };
export type { ExtraKind };

/**
 * Splits the extra out of an invoice's single Ledger line when it is larger than what was received: the line keeps the
 * invoice's amount (and its share of the VAT), and the difference becomes its own Ledger line of the chosen kind, with no VAT and no
 * link to the invoice. Home-currency invoices with exactly one linked line only; nothing else is touched.
 */
export function splitLedgerDifference(data: CRMData, docId: string, kind: ExtraKind = 'tip'): { data: CRMData; error?: string; difference?: number } {
  const doc = data.documents.find(d => d.id === docId);
  if (!doc || doc.type !== 'invoice') return { data, error: 'That invoice was not found.' };
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  if ((doc.currency || home) !== home) return { data, error: 'Split foreign-currency lines by hand: record the foreign amount and what arrived on the payment.' };
  const linked = (data.transactions || []).filter(t => ids(t).includes(doc.id) && t.category !== 'Provisional Tax Withheld');
  if (linked.length !== 1 || ids(linked[0]).length > 1) return { data, error: 'This works when exactly one Ledger line is linked to the invoice.' };
  const tx = linked[0];
  const received = round2(paymentsOf(doc).reduce((s, p) => s + p.amount, 0));
  const diff = round2(tx.amount - received);
  if (diff <= 0.01) return { data, error: 'The Ledger line is not larger than what was received.' };
  const treatment = tx.vatTreatment ?? invoiceTreatment(doc);
  const kept: Transaction = {
    ...tx, amount: received, originalAmount: received,
    vatAmount: treatment === 'standard' && doc.total > 0 ? Math.min(round2(received * (doc.vatAmount / doc.total)), round2(doc.vatAmount || 0)) : 0,
  };
  const extra = extraLine({ id: `${tx.id}-extra`, date: tx.date, amount: diff, kind, docNumber: doc.documentNumber, bankName: tx.bankName, paymentMethod: tx.paymentMethod, accountId: tx.accountId, businessId: tx.businessId, clientId: tx.clientId, projectId: tx.projectId });
  const transactions = (data.transactions || []).flatMap(t => t.id === tx.id ? [kept, extra] : [t]);
  return { data: { ...data, transactions }, difference: diff };
}


export interface PaymentLinkProposal { docId: string; number: string; paymentId: string; paymentDate: string; amount: number; txId: string; txDescription: string }

/**
 * Payments whose Ledger line exists (it names the invoice, on the same day or within a week, for the same amount) but was never linked
 * to the payment, which is why the payment window said "no Ledger line". Only reports; `applyPaymentLinks` writes the links, and only
 * the links: no amount, date or category changes.
 */
export function findPaymentLinkProposals(data: CRMData, businessId?: string | null): PaymentLinkProposal[] {
  const out: PaymentLinkProposal[] = [];
  const claimed = new Set<string>();
  for (const d of data.documents || []) {
    if (d.type !== 'invoice' || (businessId && d.businessId !== businessId)) continue;
    for (const p of paymentsOf(d)) {
      if (p.transactionId || !(p.amount > 0)) continue;
      const tx = ledgerEntryFor(data, d, p);
      if (!tx || claimed.has(tx.id) || tx.paymentId) continue;
      claimed.add(tx.id);
      out.push({ docId: d.id, number: d.documentNumber, paymentId: p.id, paymentDate: p.date, amount: p.amount, txId: tx.id, txDescription: tx.description || '' });
    }
  }
  return out;
}

/** Writes the proposed links (all of them, or only the named payments). Nothing else about the payment or the line changes. */
export function applyPaymentLinks(data: CRMData, only?: string[]): { data: CRMData; linked: number } {
  const picks = findPaymentLinkProposals(data).filter(x => !only || only.includes(`${x.docId}:${x.paymentId}`));
  let next = data;
  let linked = 0;
  for (const x of picks) {
    const doc = next.documents.find(d => d.id === x.docId);
    const tx = (next.transactions || []).find(t => t.id === x.txId);
    if (!doc || !tx) continue;
    next = {
      ...next,
      documents: next.documents.map(d => d.id !== x.docId ? d : { ...d, payments: paymentsOf(d).map(p => p.id === x.paymentId ? { ...p, transactionId: x.txId, ledgered: true } : p) }),
      transactions: (next.transactions || []).map(t => t.id !== x.txId ? t : { ...t, paymentId: x.paymentId }),
    };
    linked++;
  }
  return { data: next, linked };
}

export interface MissingLinePreview { docId: string; txId: string; number: string; client?: string; date: string; currency: string; original: number; amount: number; estimated: boolean }

/** What `addMissingLedgerEntries` would add, line by line, without changing anything. Foreign lines made from the app's own rate are flagged as estimates. */
export function previewMissingLedgerLines(data: CRMData): MissingLinePreview[] {
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const before = new Set((data.transactions || []).map(t => t.id));
  const after = addMissingLedgerEntries(data).data;
  const docs = new Map(data.documents.map(d => [d.id, d]));
  const clientName = new Map((data.clients || []).map(c => [c.id, c.name]));
  const out: MissingLinePreview[] = [];
  for (const t of after.transactions || []) {
    if (before.has(t.id) || !t.documentId) continue;
    const d = docs.get(t.documentId);
    if (!d) continue;
    const cur = d.currency || home;
    const p = paymentsOf(d).find(x => !x.transactionId && x.date === t.date);
    out.push({ docId: d.id, txId: t.id, number: d.documentNumber, client: clientName.get(d.clientId), date: t.date, currency: cur, original: t.originalAmount ?? t.amount, amount: t.amount, estimated: cur !== home && p?.amountHome === undefined });
  }
  return out;
}

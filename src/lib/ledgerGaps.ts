import type { CRMData, CRMDocument, DocumentPayment, Transaction } from '../types';
import { paymentsOf, round2, TOLERANCE } from './documentPayments';
import { invoiceTreatment, isInvoicePaymentLine, paymentVatShare } from './vatTreatment';
import { convertCurrency } from './currencies';

// Paid invoices that never reached the Ledger (a status changed by hand, or an old import) are found here and can be
// added with one press. Nothing is changed on its own: `findLedgerGaps` only reports, `addMissingLedgerEntries` adds.

export interface LedgerGap { docId: string; number: string; client?: string; currency: string; paid: number; inLedger: number; missing: number; payments: number }

const ids = (t: Transaction) => (t.documentId || '').split(',').map(s => s.trim()).filter(Boolean);

function gapFor(data: CRMData, d: CRMDocument, byDoc?: Map<string, Transaction[]>): { missing: number; inLedger: number; paid: number } | null {
  if (d.type !== 'invoice' || (d.status !== 'paid' && d.status !== 'partial')) return null;
  const paid = round2(paymentsOf(d).reduce((s, p) => s + p.amount, 0));
  if (paid <= TOLERANCE) return null;
  const linked = (byDoc ? (byDoc.get(d.id) || []) : (data.transactions || []).filter(t => ids(t).includes(d.id))).filter(t => t.category !== 'Provisional Tax Withheld');
  // A ledger line that covers several invoices at once is left alone: how it is shared out is the owner's call.
  if (linked.some(t => ids(t).length > 1)) return null;
  const inLedger = round2(linked.reduce((s, t) => s + (t.originalAmount ?? t.amount), 0));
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
    out.push({ docId: d.id, number: d.documentNumber, client: clientName.get(d.clientId), currency: d.currency || data.userProfile?.defaultCurrency || 'FJD',
      paid: g.paid, inLedger: g.inLedger, missing: g.missing, payments: paymentsOf(d).length });
  }
  return out;
}

/** Adds the missing Ledger entries (one per payment that has none) for the given invoices, or for every gap found. */
export function addMissingLedgerEntries(data: CRMData, only?: string[]): { data: CRMData; added: number } {
  const home = data.userProfile?.defaultCurrency || 'FJD';
  let transactions = data.transactions || [];
  let added = 0;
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
  return { data: added ? { ...data, documents, transactions } : data, added };
}

export interface PaymentVatMismatch { txId: string; docId: string; number: string; date: string; amount: number; recorded: number; correct: number }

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
    const correct = treatment === 'standard' ? round2(t.amount * (d.vatAmount / d.total)) : 0;
    const recorded = t.vatAmount || 0;
    if (Math.abs(recorded - correct) > 0.01) out.push({ txId: t.id, docId: d.id, number: d.documentNumber, date: (t.date || '').slice(0, 10), amount: t.amount, recorded, correct });
  }
  return out;
}

/** Sets the VAT on those lines to the payment's share, and records the treatment they follow. Changes nothing else. */
export function fixPaymentLineVat(data: CRMData): { data: CRMData; fixed: number } {
  const bad = new Map(findPaymentVatMismatches(data).map(m => [m.txId, m]));
  if (!bad.size) return { data, fixed: 0 };
  const docs = new Map((data.documents || []).map(d => [d.id, d]));
  const transactions = (data.transactions || []).map(t => {
    const m = bad.get(t.id);
    return m ? { ...t, vatAmount: m.correct, vatTreatment: t.vatTreatment ?? invoiceTreatment(docs.get(m.docId)!) } : t;
  });
  return { data: { ...data, transactions }, fixed: bad.size };
}

import type { CRMData, CRMDocument, DocumentPayment } from '../types';

// Payments received against an invoice. Money only ever sits on invoices: a quote holds none, and a
// receipt is evidence of a payment, not income of its own. Each payment keeps its own date and amount;
// amountPaid and balanceDue are worked out from them by withPaymentTotals, in one place.
//
// Invoices saved by older versions kept payment details on the invoice itself (status, paymentDate,
// partiallyPaidAmount). paymentsOf() reads those as payments without changing anything, and
// migrateDocumentPayments() writes them down as payments[] (only adding fields, never removing any).

export const round2 = (n: number) => Math.round(n * 100) / 100;
const day = (s?: string) => (s || '').slice(0, 10);
/** Amounts within half a cent of each other are the same amount. */
export const TOLERANCE = 0.005;

/** The payments on an invoice: its payments list, or one read from the older fields. Never a quote's. */
export function paymentsOf(doc: Pick<CRMDocument, 'type' | 'status' | 'total' | 'payments' | 'partiallyPaidAmount' | 'partialLoggedAmount' | 'paymentDate' | 'issueDate' | 'paymentMethod' | 'id'>): DocumentPayment[] {
  if (doc.type !== 'invoice') return [];
  if (Array.isArray(doc.payments)) return doc.payments;
  const date = day(doc.paymentDate) || day(doc.issueDate);
  if (doc.status === 'paid') {
    // Paid before payments were listed: the part payments before the last one are not known separately.
    return [{ id: `legacy-${doc.id}`, date, amount: round2(doc.total || 0), method: doc.paymentMethod, legacy: true, ledgered: true }];
  }
  if (doc.status === 'partial' && (doc.partiallyPaidAmount || 0) > 0) {
    const amount = round2(doc.partiallyPaidAmount || 0);
    return [{ id: `legacy-${doc.id}`, date, amount, method: doc.paymentMethod, legacy: true, ledgered: (doc.partialLoggedAmount || 0) >= amount - TOLERANCE }];
  }
  return [];
}

export const amountPaidOf = (doc: Parameters<typeof paymentsOf>[0]) => round2(paymentsOf(doc).reduce((s, p) => s + p.amount, 0));

/** What is still owed on an invoice (zero for anything that isn't an open invoice). */
export function balanceDueOf(doc: Parameters<typeof paymentsOf>[0] & { status: string }) {
  if (doc.type !== 'invoice' || doc.status === 'cancelled') return 0;
  return Math.max(0, round2((doc.total || 0) - amountPaidOf(doc)));
}

/**
 * Brings status, amountPaid, balanceDue and the older partiallyPaidAmount into line with payments[].
 * A draft or cancelled invoice keeps its status; anything with money on it is partial or paid.
 */
export function withPaymentTotals(doc: CRMDocument): CRMDocument {
  if (doc.type !== 'invoice') return doc;
  const payments = paymentsOf(doc);
  const paid = round2(payments.reduce((s, p) => s + p.amount, 0));
  const balance = Math.max(0, round2((doc.total || 0) - paid));
  const next: CRMDocument = { ...doc, payments, amountPaid: paid, balanceDue: balance };
  if (doc.status !== 'cancelled' && payments.length) {
    next.status = balance <= TOLERANCE ? 'paid' : paid > TOLERANCE ? 'partial' : (doc.status === 'paid' || doc.status === 'partial' ? 'sent' : doc.status);
  }
  if (next.status === 'partial') next.partiallyPaidAmount = paid; else delete next.partiallyPaidAmount;
  return next;
}

/**
 * Writes payments[] on every invoice that still keeps its payment in the older fields. Idempotent: an
 * invoice that already has payments[] is left as it is. Only adds fields.
 */
export function migrateDocumentPayments(data: CRMData): CRMData {
  let changed = false;
  const documents = (data.documents || []).map(d => {
    if (d.type !== 'invoice' || Array.isArray(d.payments)) return d;
    if (d.status !== 'paid' && d.status !== 'partial') return d;
    changed = true;
    return withPaymentTotals({ ...d, payments: paymentsOf(d) });
  });
  return changed ? { ...data, documents } : data;
}

/**
 * Quotes can't hold payments: money sits on invoices. A quote saved as "paid" or "partial" (an older
 * status menu allowed it) is fixed once:
 *  - with an invoice made from it (sourceQuoteId), the payment moves to that invoice (as a payment on its own
 *    date, unless the invoice already shows that money) and the ledger entries that pointed at the quote now
 *    point at the invoice;
 *  - with no invoice, the quote is flagged `needsReview` and keeps its payment details for a person to deal with.
 * Either way the quote becomes "accepted" and keeps a `movedPayment` note of what was found. Nothing is deleted,
 * and an already fixed quote is left alone, so this can run on every load.
 */
export function migrateQuotePayments(data: CRMData): CRMData {
  const quotes = (data.documents || []).filter(d => d.type === 'quote' && (d.status === 'paid' || d.status === 'partial'));
  if (!quotes.length) return data;
  const now = new Date().toISOString();
  let documents = data.documents;
  let transactions = data.transactions || [];
  for (const q of quotes) {
    const amount = round2(q.status === 'paid' ? (q.total || 0) : (q.partiallyPaidAmount || q.amountPaid || 0));
    const date = day(q.paymentDate) || day(q.issueDate);
    const linked = documents.filter(d => d.type === 'invoice' && d.sourceQuoteId === q.id && d.status !== 'cancelled');
    const target = linked.find(d => !d.isDeposit) || linked[0];
    let movedTo: string | undefined;
    if (target && amount > 0) {
      movedTo = target.id;
      const have = amountPaidOf(target);
      const add = Math.min(round2(amount - have), balanceDueOf(target));
      if (add > TOLERANCE) {
        const hasTx = transactions.some(t => (t.documentId || '').split(',').map(x => x.trim()).includes(q.id));
        const moved = withPaymentTotals({
          ...target,
          payments: [...paymentsOf(target), { id: `moved-${q.id}`, date, amount: add, method: q.paymentMethod, notes: `Moved from quote #${q.documentNumber}`, legacy: true, ledgered: hasTx }],
          paymentMethod: q.paymentMethod || target.paymentMethod,
          paymentDate: date,
          updatedAt: now
        });
        documents = documents.map(d => d.id === target.id ? moved : d);
      }
      // Ledger entries that pointed at the quote point at the invoice now.
      transactions = transactions.map(t => {
        const ids = (t.documentId || '').split(',').map(x => x.trim()).filter(Boolean);
        return ids.includes(q.id) ? { ...t, documentId: ids.map(i => i === q.id ? target.id : i).join(',') } : t;
      });
    }
    documents = documents.map(d => d.id !== q.id ? d : {
      ...d,
      status: 'accepted' as const,
      movedPayment: { amount, date, method: q.paymentMethod, ...(movedTo ? { toInvoiceId: movedTo } : {}), movedAt: now },
      ...(movedTo ? {} : { needsReview: `This quote was marked ${q.status} (${amount.toFixed(2)} on ${date}). Money only sits on invoices: create the invoice from this quote and record the payment on it.` }),
      updatedAt: now
    });
  }
  return { ...data, documents, transactions };
}

import type { CRMData, CRMDocument, DocumentPayment, PaymentAttachment, Transaction } from '../types';
import { balanceDueOf, round2, TOLERANCE, withPaymentTotals } from './documentPayments';
import { suggestDocumentNumber } from './documentNumbers';
import { generateShareToken } from './documentLinks';
import { convertCurrency } from './currencies';
import { invoiceTreatment } from './vatTreatment';
import { extraLine, type ExtraKind } from './extraMoney';
import { PACK_CURRENCY } from './countryPack';

export interface ConfirmedPaymentDetails {
  paymentMethod: string;
  paidAmountForeign?: number;
  paidAmountHome?: number;
  exchangeRate?: number;
  bankFeesDeduction?: number;
  netReceivedHome?: number;
  paymentExchangeNotes?: string;
  notes?: string;
  paymentDate?: string;
  autoLogTransaction?: boolean;
  paymentAttachments?: PaymentAttachment[];
  /** Provisional tax the client withheld (home currency). The invoice is still paid in full. */
  withholdingTax?: number;
  withholdingRate?: number;
  withholdingCertificate?: boolean;
  /** The bank, cash or mobile money account the money went into. */
  accountId?: string;
  /** What the person typed in Reference (a bank reference, "Second half"…): kept on the payment itself. */
  reference?: string;
  /** Money received on top of the invoice (home-currency invoices): its own Ledger line of this kind, never counted as the invoice's payment. */
  extra?: { amount: number; kind: ExtraKind };
}

export interface PaymentInput {
  /** This payment's amount, in the document's currency. Negative only with `correction`. */
  amount: number;
  date?: string;
  method: string;
  reference?: string;
  notes?: string;
  paymentAttachments?: PaymentAttachment[];
  paidAmountHome?: number;
  exchangeRate?: number;
  bankFeesDeduction?: number;
  netReceivedHome?: number;
  paymentExchangeNotes?: string;
  withholdingTax?: number;
  withholdingRate?: number;
  withholdingCertificate?: boolean;
  accountId?: string;
  autoLogTransaction?: boolean;
  /** Issue a receipt for this payment (its amount, with its share of the VAT). */
  makeReceipt?: boolean;
  /** Correct an earlier entry down (a negative amount). */
  correction?: boolean;
  descriptionPrefix?: string;
}

export interface PaymentResult { data: CRMData; payment?: DocumentPayment; receipt?: CRMDocument | null; error?: string }

/**
 * Records one payment against an invoice, the single place where money is put on a document. The payment
 * keeps its own date and amount; the invoice becomes "partial" until the payments add up to the total,
 * then "paid". Each payment gets its own ledger entry (on its own date) and, if asked, its own receipt.
 * Quotes, receipts and credit notes never hold payments. An amount above the balance is refused.
 */
export function recordPayment(data: CRMData, docId: string, input: PaymentInput): PaymentResult {
  const found = data.documents.find(d => d.id === docId);
  if (!found) return { data, error: 'Document not found.' };
  if (found.type !== 'invoice') return { data, error: 'Only an invoice can be paid. Convert the quote to an invoice first.' };
  if (found.status === 'cancelled') return { data, error: 'A cancelled invoice cannot be paid.' };
  const doc = withPaymentTotals(found);
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount === 0 || (amount < 0 && !input.correction)) return { data, error: 'Enter an amount greater than zero.' };
  const balance = balanceDueOf(doc);
  if (amount > balance + TOLERANCE) return { data, error: `That is more than the balance due (${balance.toFixed(2)}).` };

  const home = data.userProfile.defaultCurrency || PACK_CURRENCY;
  const docCur = doc.currency || home;
  const date = (input.date || new Date().toISOString().split('T')[0]).slice(0, 10);
  const now = new Date().toISOString();
  const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const withheld = round2(Math.max(0, Number(input.withholdingTax) || 0));
  const attachments = input.paymentAttachments || doc.paymentAttachments || [];

  // Older payments that never reached the ledger go in with this one (as they did before payments were listed).
  const earlier = doc.payments || [];
  const unledgered = earlier.filter(p => p.ledgered === false);
  const unledgeredAmount = round2(unledgered.reduce((s, p) => s + p.amount, 0));

  // What reached the account, in the home currency, for this payment.
  const rates = data.businesses.find(b => b.id === doc.businessId)?.customExchangeRates;
  const rate = docCur === home ? 1 : (input.exchangeRate || doc.exchangeRate || convertCurrency(1, docCur, home, rates?.[docCur]).rate);
  const homeThis = round2(input.netReceivedHome ?? input.paidAmountHome ?? amount * rate);
  const homeRate = amount !== 0 ? homeThis / amount : rate;

  let transactions = data.transactions || [];
  let transactionId: string | undefined;
  if (input.autoLogTransaction !== false) {
    const logAmount = round2(amount + unledgeredAmount);
    const firstImgAtt = attachments.find(a => a.type?.startsWith('image/') || a.dataUrl?.startsWith('data:image/'));
    const label = input.descriptionPrefix || (input.correction ? 'Payment correction' : balance - amount > TOLERANCE ? 'Part payment' : (earlier.length ? 'Final payment' : 'Payment received'));
    transactionId = `tx-${uid}`;
    const tx: Transaction = {
      id: transactionId,
      date,
      description: `${label} for ${doc.type.toUpperCase()} #${doc.documentNumber} (${docCur} ${logAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })})`,
      amount: round2(homeThis + unledgeredAmount * homeRate),
      category: 'Consulting Revenue',
      status: 'reconciled',
      confidence: 100,
      bankName: input.method.includes('Bank') ? 'Bank Transfer' : input.method,
      currency: docCur,
      originalAmount: logAmount,
      exchangeRate: docCur === home ? undefined : (input.exchangeRate ?? homeRate),
      bankFee: input.bankFeesDeduction,
      netReceived: input.netReceivedHome,
      documentId: doc.id,
      referenceNumber: input.reference || input.paymentExchangeNotes,
      paymentMethod: input.method,
      notes: input.notes || input.paymentExchangeNotes,
      businessId: doc.businessId || data.activeBusinessId,
      projectId: doc.projectId,
      clientId: doc.clientId,
      // Its share of the invoice's VAT (in the home currency), not the whole invoice's.
      vatAmount: doc.total > 0 && doc.vatAmount > 0 ? round2(round2(homeThis + unledgeredAmount * homeRate) * (doc.vatAmount / doc.total)) : 0,
      vatTreatment: invoiceTreatment(doc),
      receiptImage: firstImgAtt?.dataUrl,
      receiptFileName: firstImgAtt?.name,
      paymentAttachments: attachments,
      ...(input.accountId ? { accountId: input.accountId } : {})
    };
    transactions = [tx, ...transactions];
    if (withheld > 0) {
      // Not money in the bank: tax the client paid to FRCS for you, which counts towards your income tax.
      transactions = [{
        id: `tx-${uid}-pt`, date, category: 'Provisional Tax Withheld', status: 'reconciled', confidence: 100, bankName: 'FRCS tax credit',
        description: `Provisional tax withheld by the client on ${doc.type.toUpperCase()} #${doc.documentNumber} (claim in your income tax return)`,
        amount: withheld, documentId: doc.id, businessId: doc.businessId || data.activeBusinessId, projectId: doc.projectId, clientId: doc.clientId
      } as Transaction, ...transactions];
    }
  }

  const payment: DocumentPayment = {
    id: `pay-${uid}`, date, amount, method: input.method,
    ...(input.reference ? { reference: input.reference } : {}),
    ...(input.notes ? { notes: input.notes } : {}),
    amountHome: homeThis,
    ...(input.accountId ? { accountId: input.accountId } : {}),
    ...(transactionId ? { transactionId } : {}),
    ledgered: transactionId !== undefined,
    ...(input.correction ? { correction: true } : {})
  };
  const payments = [...earlier.map(p => (transactionId && p.ledgered === false ? { ...p, ledgered: true } : p)), payment];

  let updated: CRMDocument = withPaymentTotals({
    ...doc,
    payments,
    paymentMethod: input.method,
    paymentDate: date,
    paymentExchangeNotes: input.paymentExchangeNotes ?? doc.paymentExchangeNotes,
    paymentAttachments: attachments,
    notes: input.notes !== undefined && input.notes !== '' && !input.correction ? input.notes : doc.notes,
    updatedAt: now
  });
  // The document-level settlement fields describe how a payment in full was settled (they drive foreign-currency values).
  if (updated.status === 'paid' && payments.filter(p => !p.correction).length === 1) {
    updated = { ...updated, paidAmountForeign: amount, paidAmountHome: input.paidAmountHome, exchangeRate: input.exchangeRate, bankFeesDeduction: input.bankFeesDeduction, netReceivedHome: input.netReceivedHome };
  } else if (updated.status === 'partial') {
    updated = { ...updated, paidAmountForeign: updated.amountPaid };
  }
  updated.partialLoggedAmount = round2(payments.filter(p => p.ledgered !== false).reduce((s, p) => s + p.amount, 0));
  if (withheld > 0) {
    const before = doc.withholdingTax?.amount || 0;
    updated = { ...updated, withholdingTax: { amount: round2(before + withheld), rate: input.withholdingRate || doc.withholdingTax?.rate || 0, date, certificateReceived: !!input.withholdingCertificate } };
  }
  Object.keys(updated).forEach(k => (updated as any)[k] === undefined && delete (updated as any)[k]);

  let next: CRMData = { ...data, documents: data.documents.map(d => d.id === docId ? updated : d), transactions };
  let receipt: CRMDocument | null = null;
  if (input.makeReceipt && !input.correction) {
    receipt = buildPaymentReceipt(next, updated, payment);
    payment.receiptId = receipt.id;
    updated = { ...updated, payments: updated.payments!.map(p => p.id === payment.id ? { ...p, receiptId: receipt!.id } : p), receiptId: receipt.id };
    next = { ...next, documents: [receipt, ...next.documents.map(d => d.id === docId ? updated : d)] };
  }
  return { data: next, payment: { ...payment }, receipt };
}

/**
 * Marks a document as paid (or part paid) and, by default, logs the bookkeeping transaction.
 * Shared by Billing's "Record Payment", the payments inbox and Pay now.
 * `paidAmountForeign` is the amount of THIS payment in the invoice's currency; left out, it is the whole
 * balance. An amount at or above the balance settles the invoice; a smaller one makes it "partial".
 * Quotes (and anything that isn't an invoice) are returned unchanged.
 */
export function applyConfirmedPayment(data: CRMData, docId: string, paymentDetails: ConfirmedPaymentDetails & { makeReceipt?: boolean }): CRMData {
  const target = data.documents.find(d => d.id === docId);
  if (!target || target.type !== 'invoice') return data;
  const doc = withPaymentTotals(target);
  const balance = balanceDueOf(doc);
  const requested = paymentDetails.paidAmountForeign && paymentDetails.paidAmountForeign > 0 ? paymentDetails.paidAmountForeign : balance;
  // Older callers sent the amount paid in total; anything above the balance settles the invoice, no more.
  const amount = Math.min(requested, balance);
  if (amount <= 0) return data;
  const scale = requested > 0 ? amount / requested : 1;
  const scaled = (n?: number) => (n === undefined ? undefined : round2(n * scale));
  const result = recordPayment(data, docId, {
    amount,
    date: paymentDetails.paymentDate,
    method: paymentDetails.paymentMethod,
    reference: paymentDetails.reference?.trim() || undefined,
    notes: paymentDetails.notes,
    paymentAttachments: paymentDetails.paymentAttachments,
    paidAmountHome: scaled(paymentDetails.paidAmountHome),
    exchangeRate: paymentDetails.exchangeRate,
    bankFeesDeduction: scaled(paymentDetails.bankFeesDeduction),
    netReceivedHome: scaled(paymentDetails.netReceivedHome),
    paymentExchangeNotes: paymentDetails.paymentExchangeNotes,
    withholdingTax: paymentDetails.withholdingTax,
    withholdingRate: paymentDetails.withholdingRate,
    withholdingCertificate: paymentDetails.withholdingCertificate,
    accountId: paymentDetails.accountId,
    autoLogTransaction: paymentDetails.autoLogTransaction,
    makeReceipt: paymentDetails.makeReceipt
  });
  const extra = paymentDetails.extra;
  const home = data.userProfile.defaultCurrency || PACK_CURRENCY;
  if (!extra || !(extra.amount > 0) || result.error || (doc.currency || home) !== home || paymentDetails.autoLogTransaction === false) return result.data;
  // The extra is its own Ledger line, dated with the payment, so the invoice's line stays exactly the invoice's amount.
  const date = (paymentDetails.paymentDate || new Date().toISOString().split('T')[0]).slice(0, 10);
  const line = extraLine({ id: `tx-extra-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, date, amount: round2(extra.amount), kind: extra.kind, docNumber: doc.documentNumber,
    paymentMethod: paymentDetails.paymentMethod, bankName: paymentDetails.paymentMethod.includes('Bank') ? 'Bank Transfer' : paymentDetails.paymentMethod,
    accountId: paymentDetails.accountId, businessId: doc.businessId || data.activeBusinessId, clientId: doc.clientId, projectId: doc.projectId });
  return { ...result.data, transactions: [line, ...(result.data.transactions || [])] };
}

/**
 * Part payment by running total: `amountSoFar` is the total received so far, in the document's currency.
 * Records the difference as a payment (a negative one, marked as a correction, if it is lower).
 */
export function applyPartialPayment(
  data: CRMData,
  docId: string,
  p: { amountSoFar: number; paymentMethod: string; paymentDate: string; notes?: string; paymentAttachments?: PaymentAttachment[]; makeReceipt?: boolean }
): CRMData {
  const target = data.documents.find(d => d.id === docId);
  if (!target || target.type !== 'invoice') return data;
  const doc = withPaymentTotals(target);
  const delta = round2(p.amountSoFar - (doc.amountPaid || 0));
  if (delta === 0) return data;
  return recordPayment(data, docId, {
    amount: delta, correction: delta < 0, date: p.paymentDate, method: p.paymentMethod, notes: p.notes,
    paymentAttachments: p.paymentAttachments, makeReceipt: p.makeReceipt
  }).data;
}

/**
 * A receipt for one payment: the amount received, with its share of the VAT, linked to the invoice and the
 * payment. Receipts are evidence of a payment; income and VAT are counted from the payments, never from them.
 * A payment that settles the whole invoice in one go copies the invoice's items, as receipts always have.
 */
export function buildPaymentReceipt(data: CRMData, invoice: CRMDocument, payment: DocumentPayment): CRMDocument {
  const whole = Math.abs(payment.amount - invoice.total) <= TOLERANCE;
  if (whole) return { ...buildReceiptFor(data, invoice, { paymentMethod: payment.method, paymentDate: payment.date }), paymentId: payment.id };
  const share = invoice.total > 0 ? payment.amount / invoice.total : 1;
  const vat = round2((invoice.vatAmount || 0) * share);
  const now = new Date().toISOString();
  const paidBefore = round2((invoice.payments || []).filter(x => x.id !== payment.id).reduce((s, x) => s + x.amount, 0));
  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'receipt',
    documentNumber: suggestDocumentNumber(data, 'receipt', invoice.businessId) || `REC-${invoice.documentNumber}-${(invoice.payments || []).length}`,
    businessId: invoice.businessId,
    clientId: invoice.clientId,
    projectId: invoice.projectId,
    currency: invoice.currency,
    issueDate: payment.date,
    items: [{ id: `item-${payment.id}`, name: `Payment towards invoice #${invoice.documentNumber}`, description: payment.reference || '', quantity: 1, rate: round2(payment.amount - vat), total: round2(payment.amount - vat) }],
    subtotal: round2(payment.amount - vat),
    vatRate: invoice.vatRate,
    vatAmount: vat,
    isTaxExempt: invoice.isTaxExempt,
    ...(invoice.vatCode ? { vatCode: invoice.vatCode } : {}),
    total: payment.amount,
    status: 'paid',
    paymentMethod: payment.method,
    paymentDate: payment.date,
    originalInvoiceId: invoice.id,
    paymentId: payment.id,
    shareToken: generateShareToken(),
    notes: `Receipt of payment for invoice #${invoice.documentNumber}. Received ${payment.amount.toFixed(2)}${paidBefore > 0 ? `; ${paidBefore.toFixed(2)} was paid before` : ''}. Vinaka!`,
    updatedAt: now
  };
}

/**
 * Builds a receipt for a paid invoice: same items, totals, client and business, its own number from
 * the venture's receipt series, and its own share link. Invoice-only state such
 * as the invoice's share token, email history and payment report is not copied.
 */
export function buildReceiptFor(
  data: CRMData,
  invoice: CRMDocument,
  payment: { paymentMethod?: string; paymentDate?: string } = {}
): CRMDocument {
  const paymentDate = payment.paymentDate || invoice.paymentDate || new Date().toISOString().split('T')[0];
  const now = new Date().toISOString();
  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'receipt',
    documentNumber: suggestDocumentNumber(data, 'receipt', invoice.businessId) || `REC-${invoice.documentNumber}`,
    businessId: invoice.businessId,
    clientId: invoice.clientId,
    projectId: invoice.projectId,
    currency: invoice.currency,
    issueDate: paymentDate,
    items: invoice.items,
    subtotal: invoice.subtotal,
    vatRate: invoice.vatRate,
    vatAmount: invoice.vatAmount,
    isTaxExempt: invoice.isTaxExempt,
    ...(invoice.vatCode ? { vatCode: invoice.vatCode } : {}),
    appliedTaxes: invoice.appliedTaxes,
    taxBreakdown: invoice.taxBreakdown,
    appliedFees: invoice.appliedFees,
    taxTotal: invoice.taxTotal,
    feeTotal: invoice.feeTotal,
    discount: invoice.discount,
    roundingAdjustment: invoice.roundingAdjustment,
    total: invoice.total,
    status: 'paid',
    paymentMethod: payment.paymentMethod || invoice.paymentMethod,
    paymentDate,
    originalInvoiceId: invoice.id,
    shareToken: generateShareToken(),
    notes: `Receipt of payment for invoice #${invoice.documentNumber}. Vinaka!`,
    updatedAt: now
  };
}

/** Adds a receipt for an invoice unless it already has one; returns the new data and the receipt. */
export function addReceiptForInvoice(
  data: CRMData,
  invoiceId: string,
  payment: { paymentMethod?: string; paymentDate?: string } = {}
): { data: CRMData; receipt: CRMDocument | null } {
  const invoice = data.documents.find(d => d.id === invoiceId);
  if (!invoice || invoice.type !== 'invoice') return { data, receipt: null };
  if (invoice.receiptId && data.documents.some(d => d.id === invoice.receiptId)) {
    return { data, receipt: data.documents.find(d => d.id === invoice.receiptId) || null };
  }
  const receipt = buildReceiptFor(data, invoice, payment);
  return {
    receipt,
    data: {
      ...data,
      documents: [
        receipt,
        ...data.documents.map(d => d.id === invoiceId ? { ...d, receiptId: receipt.id, updatedAt: receipt.updatedAt } : d)
      ]
    }
  };
}

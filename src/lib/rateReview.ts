import type { CRMData } from '../types';
import { collected, type FigureRecord } from './figures';
import { editPayment, type PaymentChangeResult } from './paymentEdits';
import { PACK_CURRENCY } from './countryPack';

// Needs review: foreign payments whose exchange rate was never saved. Their home amount is an estimate, so the
// books show them as estimated until the person confirms what actually reached the account.

export interface RateReviewItem extends FigureRecord { docId: string; paymentId: string }

/** Foreign payments (all time, for the business) still on an estimated rate and that can be confirmed one by one. */
export function paymentsOnEstimatedRate(data: CRMData, businessId: string | null | undefined, today: string): RateReviewItem[] {
  const fig = collected({ data, businessId, period: { from: '', to: today }, today });
  return fig.estimated
    .filter(r => r.docId && r.id.includes(':'))
    .map(r => ({ ...r, docId: r.docId as string, paymentId: r.id.split(':')[1] }));
}

/** Saves the home amount that really arrived, so the payment carries its own rate from now on (ledger entry and receipt follow). */
export function confirmPaymentRate(data: CRMData, docId: string, paymentId: string, homeAmount: number): PaymentChangeResult {
  if (!Number.isFinite(homeAmount) || homeAmount <= 0) return { data, error: 'Enter the amount that reached your account.' };
  return editPayment(data, docId, paymentId, { amountHome: homeAmount }, {});
}

export interface PaidQuoteItem { docId: string; number: string; client: string; status: string; total: number; currency: string }

/** Quotes marked paid or part paid. Money only sits on invoices, so these need converting to an invoice. */
export function paidQuotes(data: CRMData, businessId: string | null | undefined): PaidQuoteItem[] {
  return data.documents
    .filter(d => d.type === 'quote' && (d.status === 'paid' || d.status === 'partial') && (!businessId || d.businessId === businessId))
    .map(d => ({ docId: d.id, number: d.documentNumber, client: data.clients.find(c => c.id === d.clientId)?.name || '', status: d.status, total: d.total, currency: d.currency || data.userProfile?.defaultCurrency || PACK_CURRENCY }));
}

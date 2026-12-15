import type { CRMDocument } from '../types';

// Quote statuses: draft, sent, accepted, declined, expired. "Expired" is worked out from the valid-until date (the quote's due date),
// never stored, so it needs no job and nothing is written. An accepted, declined or converted quote never expires.

export type QuoteState = 'draft' | 'sent' | 'accepted' | 'declined' | 'expired' | 'cancelled';

/** The status to show for a quote today. For other documents, the stored status. */
export function effectiveStatus(doc: Pick<CRMDocument, 'type' | 'status' | 'dueDate' | 'convertedToInvoiceId'>, today: string): CRMDocument['status'] {
  if (doc.type !== 'quote') return doc.status;
  if (doc.status === 'sent' && !doc.convertedToInvoiceId && doc.dueDate && doc.dueDate.slice(0, 10) < today) return 'expired';
  return doc.status;
}

/** A quote that still counts in the pipeline: drafted or sent, not past its valid-until date, not converted. */
export function isOpenQuote(doc: Pick<CRMDocument, 'type' | 'status' | 'dueDate' | 'convertedToInvoiceId'>, today: string): boolean {
  if (doc.type !== 'quote' || doc.convertedToInvoiceId) return false;
  const s = effectiveStatus(doc, today);
  return s === 'draft' || s === 'sent';
}

/** Marks a quote declined, with the client's reason if there is one. */
export function declineQuote(doc: CRMDocument, reason: string, now = new Date().toISOString()): CRMDocument {
  const r = (reason || '').trim().slice(0, 500);
  return { ...doc, status: 'declined', declinedAt: now, ...(r ? { declineReason: r } : {}), updatedAt: now };
}

/** Extends a quote's valid-until date. A quote that was "sent" stays sent, so it stops showing as expired. Nothing is emailed. */
export function extendQuote(doc: CRMDocument, validUntil: string, now = new Date().toISOString()): CRMDocument {
  return { ...doc, dueDate: validUntil, updatedAt: now };
}

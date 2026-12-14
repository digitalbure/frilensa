import type { Business, CRMDocument, DocumentItem } from '../types';

/**
 * Terms and conditions by document and kind of work (round 5, item 25). A business keeps separate terms for quotes, invoices and
 * receipts, each with a Services block and a Rentals block, and an optional one-line summary. The rentals block prints only on a
 * document that has a rental line. The terms are copied onto a document when it is saved (`document.terms`), so changing them later
 * never changes a document already issued, and a quote's acceptance records which version the client agreed to.
 */
export type TermsDocType = 'quote' | 'invoice' | 'receipt';
export interface DocTerms { services?: string; rentals?: string; summary?: string }
export interface BusinessTerms {
  quote?: DocTerms;
  invoice?: DocTerms;
  receipt?: DocTerms;
  /** Print only the summary and a link to the full terms on the public rate card page, instead of a full terms page. */
  linkToRateCard?: boolean;
}

/** The terms copied onto a document. */
export interface DocumentTerms { version: string; services?: string; rentals?: string; summary?: string; link?: string }

export const TERMS_DOC_TYPES: { id: TermsDocType; label: string }[] = [{ id: 'quote', label: 'Quotes' }, { id: 'invoice', label: 'Invoices' }, { id: 'receipt', label: 'Receipts' }];

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');

export function cleanTerms(raw: unknown): BusinessTerms | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: BusinessTerms = {};
  for (const k of ['quote', 'invoice', 'receipt'] as const) {
    const t = (raw as any)[k];
    if (!t) continue;
    const services = clean(t.services, 8000), rentals = clean(t.rentals, 8000), summary = clean(t.summary, 240).replace(/\s*\n\s*/g, ' ');
    if (services || rentals || summary) out[k] = { ...(services ? { services } : {}), ...(rentals ? { rentals } : {}), ...(summary ? { summary } : {}) };
  }
  if ((raw as any).linkToRateCard === true) out.linkToRateCard = true;
  return Object.keys(out).length ? out : undefined;
}

/** A short code that changes only when the text of the terms changes (FNV-1a over the words), for example "T-3f9a21c4". */
export function termsVersion(t: { services?: string; rentals?: string; summary?: string }): string {
  const s = `${t.services || ''}\u0001${t.rentals || ''}\u0001${t.summary || ''}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `T-${h.toString(16).padStart(8, '0')}`;
}

/** True when a document has a rental line (a rental from the catalogue, or equipment hire). */
export function hasRentalLine(items: Pick<DocumentItem, 'catalogueKind' | 'itemType'>[]): boolean {
  return items.some(i => i.catalogueKind === 'rental' || (!i.catalogueKind && i.itemType === 'equipment_rental'));
}

/**
 * The terms to copy onto a document being saved, or undefined when the business has none for this kind of document. The rentals block is
 * left out unless the document has a rental line. `rateCardLink` is used (when the business chose to link) so a short version can point
 * to the full terms.
 */
export function snapshotTerms(business: Pick<Business, 'terms'> | null | undefined, type: string, items: DocumentItem[], rateCardLink?: string): DocumentTerms | undefined {
  if (type !== 'quote' && type !== 'invoice' && type !== 'receipt') return undefined;
  const t = business?.terms?.[type];
  if (!t) return undefined;
  const rentals = t.rentals && hasRentalLine(items) ? t.rentals : undefined;
  const useLink = !!business?.terms?.linkToRateCard && !!rateCardLink && !!t.summary;
  const body = useLink ? { summary: t.summary } : { services: t.services, rentals, summary: t.summary };
  if (!body.summary && !(body as any).services && !(body as any).rentals) return undefined;
  return { version: termsVersion({ services: body.services, rentals: (body as any).rentals, summary: body.summary }), ...(body.services ? { services: body.services } : {}), ...((body as any).rentals ? { rentals: (body as any).rentals } : {}), ...(body.summary ? { summary: body.summary } : {}), ...(useLink ? { link: rateCardLink } : {}) };
}

/** Which snapshot a document keeps when saved: an issued document keeps what it was issued with; a draft takes the current terms. */
export function termsForSave(existing: Pick<CRMDocument, 'status' | 'terms'> | null | undefined, fresh: DocumentTerms | undefined): DocumentTerms | undefined {
  if (existing && existing.status !== 'draft') return existing.terms;
  return fresh;
}

/** The text blocks a document prints on its terms page (not including the summary line). */
export function termsBlocks(t: DocumentTerms | undefined): { title: string; text: string }[] {
  if (!t) return [];
  const out: { title: string; text: string }[] = [];
  if (t.services) out.push({ title: t.rentals ? 'Services' : 'Terms and conditions', text: t.services });
  if (t.rentals) out.push({ title: 'Rentals', text: t.rentals });
  return out;
}

/** What a quote's acceptance records about the terms. */
export function acceptedTermsOf(doc: Pick<CRMDocument, 'terms'>): string | undefined {
  return doc.terms?.version;
}

/** The terms (services and rentals) shown on the public rate card page: quote terms in full. */
export function publicTerms(b: { terms?: BusinessTerms } | null | undefined): { services?: string; rentals?: string } {
  const t = b?.terms?.quote;
  return { ...(t?.services ? { services: t.services } : {}), ...(t?.rentals ? { rentals: t.rentals } : {}) };
}


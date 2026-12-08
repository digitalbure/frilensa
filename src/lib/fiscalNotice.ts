// A heads-up for businesses that may have to issue fiscal invoices through an FRCS-accredited system
// (the VAT Monitoring System, VMS). Frilensa is not an accredited system. This only suggests: it is worked out
// from what the business says it does and whether it charges VAT, grants nothing, and is not legal advice.
// Source: FRCS "VMS Frequently Asked Questions" (groups of businesses the Minister has gazetted under
// Regulation 28 of the Tax Administration (Electronic Fiscal Device) Regulations 2017). Check FRCS for the
// current list, dates and thresholds; keep this list in step with it.

export interface FiscalIndustry { id: string; label: string; group: 1 | 2 | 3; words: string[] }

export const FISCAL_INDUSTRIES: FiscalIndustry[] = [
  { id: 'supermarket', label: 'Supermarkets', group: 1, words: ['supermarket'] },
  { id: 'pharmacy', label: 'Pharmacies', group: 1, words: ['pharmacy', 'pharmacist', 'chemist'] },
  { id: 'accounting', label: 'Accounting firms', group: 2, words: ['accounting', 'accountant', 'bookkeep', 'audit'] },
  { id: 'medical', label: 'Medical centres', group: 2, words: ['medical', 'clinic', 'doctor', 'dental', 'dentist'] },
  { id: 'travel', label: 'Travel agencies', group: 2, words: ['travel agen', 'travel agent', 'tour operator'] },
  { id: 'legal', label: 'Law firms', group: 2, words: ['law firm', 'lawyer', 'legal', 'solicitor', 'barrister'] },
  { id: 'hardware', label: 'Hardware', group: 2, words: ['hardware'] },
  { id: 'accommodation', label: 'Accommodation', group: 3, words: ['accommodation', 'hotel', 'resort', 'guesthouse', 'guest house', 'hostel', 'homestay', 'villa', 'bnb', 'airbnb'] },
  { id: 'architecture', label: 'Architecture and engineering', group: 3, words: ['architect', 'engineer', 'surveyor', 'quantity survey'] },
  { id: 'healthcare', label: 'Commercial health care', group: 3, words: ['health care', 'healthcare', 'physio', 'clinic', 'wellness centre'] },
  { id: 'construction', label: 'Construction', group: 3, words: ['construction', 'builder', 'building contractor', 'carpent', 'plumb', 'electrician'] },
  { id: 'food', label: 'Food services', group: 3, words: ['restaurant', 'cafe', 'café', 'catering', 'takeaway', 'food service', 'bakery'] },
  { id: 'freight', label: 'Freight operators', group: 3, words: ['freight', 'logistics', 'courier', 'cargo'] },
  { id: 'realestate', label: 'Real estate agents', group: 3, words: ['real estate', 'realtor', 'property agent', 'property management'] },
  { id: 'servicestation', label: 'Service stations', group: 3, words: ['service station', 'fuel', 'petrol'] },
  { id: 'wholesale', label: 'Wholesalers and manufacturers', group: 3, words: ['wholesale', 'manufactur'] }
];

export interface FiscalNotice {
  /** Industries the business's own words match. */
  matches: FiscalIndustry[];
  /** True when the business has charged VAT on an invoice. */
  chargesVat: boolean;
  /** "check": looks like a listed industry that charges VAT. "info": otherwise a general reminder. */
  level: 'check' | 'info';
}

const clean = (s: unknown) => (typeof s === 'string' ? s.toLowerCase() : '');

/** Which listed industries a free-text description matches (words matched as text, no guessing beyond that). */
export function matchIndustries(text: string): FiscalIndustry[] {
  const t = ` ${clean(text)} `;
  if (t.trim() === '') return [];
  return FISCAL_INDUSTRIES.filter(i => i.words.some(w => t.includes(w)));
}

export function fiscalNotice(
  business: { category?: string; ventureCategory?: string; saasAppCategory?: string; name?: string; directoryBio?: string; id?: string } | undefined,
  documents: Array<{ type?: string; businessId?: string; vatAmount?: number; status?: string; isTaxExempt?: boolean }> = []
): FiscalNotice {
  const text = [business?.category, business?.ventureCategory, business?.saasAppCategory, business?.name].filter(Boolean).join(' ');
  const matches = matchIndustries(text);
  const chargesVat = documents.some(d => d.type === 'invoice' && d.status !== 'draft' && d.status !== 'cancelled' && !d.isTaxExempt && (d.vatAmount || 0) > 0 && (!business?.id || !d.businessId || d.businessId === business.id));
  return { matches, chargesVat, level: matches.length > 0 && chargesVat ? 'check' : 'info' };
}

/** The wording shown in the app: plain, short, and never says Frilensa files or signs anything. */
export function fiscalNoticeText(n: FiscalNotice): { title: string; body: string } {
  if (n.level === 'check') {
    const names = n.matches.map(m => m.label.toLowerCase()).join(', ');
    return {
      title: 'Check whether you must issue fiscal invoices',
      body: `Your business looks like it could be in an industry FRCS has listed for the VAT Monitoring System (${names}). Businesses on that list must issue fiscal invoices (signed and reported to FRCS) through an FRCS-accredited system. Frilensa is not an accredited system yet, so its invoices are not fiscal invoices. Ask FRCS (efdenquiry@frcs.org.fj) or your accountant whether this applies to you and by when.`
    };
  }
  return {
    title: 'Fiscal invoices (FRCS VMS)',
    body: 'FRCS requires some industries (for example accounting and law firms, architects and engineers, builders, real estate agents, hotels and food services) to issue fiscal invoices through an FRCS-accredited system. Frilensa is not an accredited system yet, so its invoices are not fiscal invoices. If your business is on FRCS\'s list, ask FRCS (efdenquiry@frcs.org.fj) or your accountant what you need.'
  };
}

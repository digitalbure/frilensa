import type { CRMData, CRMDocument, ProductService } from '../types';
import { invoiceTreatment, type VatTreatment } from './vatTreatment';
import type { RateCondition } from './rateConditions';

/**
 * VAT codes: Standard 12.5%, Zero-rated 0% (such as exported services), Exempt, Out of scope. They replace the "No VAT" tick box
 * on services, rate conditions and documents. The code is a label that decides which line of the VAT return a sale sits on; the VAT
 * amount itself is still worked out from the document, so changing a code never changes a total.
 */
export type VatCode = VatTreatment;
export const VAT_CODES = ['standard', 'zero_rated', 'exempt', 'out_of_scope'] as const;
export const isVatCode = (v: unknown): v is VatCode => typeof v === 'string' && (VAT_CODES as readonly string[]).includes(v);

export const VAT_CODE_LABEL: Record<VatCode, string> = {
  standard: 'Standard (12.5%)',
  zero_rated: 'Zero-rated (0%)',
  exempt: 'Exempt',
  out_of_scope: 'Out of scope'
};
export const VAT_CODE_HINT: Record<VatCode, string> = {
  standard: 'VAT is added at the standard rate',
  zero_rated: 'A taxable sale at 0%, such as work for an overseas client',
  exempt: 'No VAT, and not a taxable sale',
  out_of_scope: 'Outside Fiji VAT; left off the return'
};

/** How VAT applies to a document: its saved code, otherwise worked out from the VAT charged and the old "tax exempt" switch. */
export function docVatCode(d: Pick<CRMDocument, 'vatCode' | 'vatAmount' | 'isTaxExempt'>): VatCode {
  if (isVatCode(d.vatCode)) return d.vatCode;
  return invoiceTreatment(d);
}

/** The fields to save on a document for a chosen code. Standard turns VAT on; any other code turns it off. */
export function docFieldsForCode(code: VatCode): Pick<CRMDocument, 'vatCode' | 'isTaxExempt'> {
  return code === 'standard' ? { vatCode: 'standard', isTaxExempt: false } : { vatCode: code, isTaxExempt: true };
}

/** A rate condition's code: the saved one, otherwise zero-rated if it was marked "No VAT". */
export function conditionVatCode(c?: Pick<RateCondition, 'noVat' | 'vatCode'> | null): VatCode {
  if (c && isVatCode(c.vatCode)) return c.vatCode;
  return c?.noVat ? 'zero_rated' : 'standard';
}

/** A service's code: the saved one, otherwise zero-rated if it was marked not taxable. */
export function serviceVatCode(s?: Pick<ProductService, 'isTaxable' | 'vatCode'> | null): VatCode {
  if (s && isVatCode(s.vatCode)) return s.vatCode;
  return s?.isTaxable === false ? 'zero_rated' : 'standard';
}

export interface VatCodeProposal {
  kind: 'service' | 'condition';
  id: string;
  name: string;
  from: string;
  suggested: VatCode;
  why: string;
}

const OVERSEAS = /overseas|international|abroad|export|travel|offshore/i;

/** What to suggest for a "No VAT" item: zero-rated if it is for overseas clients or work, otherwise exempt. */
export function suggestCode(name: string, currency: string | undefined, home: string): { code: VatCode; why: string } {
  if ((currency && currency !== home) || OVERSEAS.test(name)) return { code: 'zero_rated', why: 'for overseas clients or work, which is usually zero-rated' };
  return { code: 'exempt', why: 'no VAT and no sign it is for an overseas client' };
}

/**
 * Items still on the old "No VAT" tick box (and with no code yet), each with a suggested code. Nothing is proposed for items
 * that already have a code or that charge VAT. The owner reviews them and confirms; nothing is changed until then.
 */
export function vatCodeProposals(data: Pick<CRMData, 'services' | 'userProfile' | 'businesses'>, businessId?: string | null): VatCodeProposal[] {
  const home = data.userProfile?.defaultCurrency || 'FJD';
  const out: VatCodeProposal[] = [];
  for (const s of data.services || []) {
    if (businessId && s.businessId && s.businessId !== businessId) continue;
    if (s.isTaxable !== false || isVatCode(s.vatCode)) continue;
    const g = suggestCode(`${s.name} ${s.category || ''}`, s.currency, home);
    out.push({ kind: 'service', id: s.id, name: s.name, from: 'No VAT', suggested: g.code, why: g.why });
  }
  for (const b of data.businesses || []) {
    if (businessId && b.id !== businessId) continue;
    for (const c of (b as any).rateConditions || []) {
      if (!c.noVat || isVatCode(c.vatCode)) continue;
      const g = suggestCode(`${c.name} ${c.description || ''}`, c.currency, home);
      out.push({ kind: 'condition', id: `${b.id}:${c.id}`, name: `${c.name} (${b.name})`, from: 'No VAT', suggested: g.code, why: g.why });
    }
  }
  return out;
}

/** Applies confirmed codes (id → code). Keeps the old fields in step so rate cards and booking pages keep working. Prices are never touched. */
export function applyVatCodes<T extends Pick<CRMData, 'services' | 'businesses'>>(data: T, chosen: Record<string, VatCode>): T {
  const services = (data.services || []).map(s => {
    const code = chosen[s.id];
    if (!code) return s;
    return { ...s, vatCode: code, isTaxable: code === 'standard', ...(code === 'standard' ? {} : { priceIncludesVat: undefined }) };
  });
  const businesses = (data.businesses || []).map(b => {
    const conds = (b as any).rateConditions as any[] | undefined;
    if (!conds?.some(c => chosen[`${b.id}:${c.id}`])) return b;
    return { ...b, rateConditions: conds.map(c => {
      const code = chosen[`${b.id}:${c.id}`];
      return code ? { ...c, vatCode: code, noVat: code !== 'standard' ? true : undefined } : c;
    }) };
  });
  return { ...data, services, businesses };
}

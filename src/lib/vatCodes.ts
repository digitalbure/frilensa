import type { CRMData, CRMDocument, ProductService } from '../types';
import { invoiceTreatment, type VatTreatment } from './vatTreatment';
import type { RateCondition } from './rateConditions';
import { filedReason, FILED_BEFORE } from './vatFilings';
import { paymentsOf } from './documentPayments';
import { computeVatReturn, type VatBasis } from './vatReturn';
import { PACK_CURRENCY } from './countryPack';

export { FILED_BEFORE };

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

/** True for a document made with the tax switch off and no VAT code yet: whether it is zero-rated or exempt is not known. */
export function isVatDocUncoded(d: Pick<CRMDocument, 'vatCode' | 'isTaxExempt'>): boolean {
  return !isVatCode(d.vatCode) && d.isTaxExempt === true;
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

/** A review choice: one of the four codes, or (issued documents only) "VAT was missed", which changes nothing but flags the document. */
export type VatChoice = VatCode | 'missed';
export const MISSED_LABEL = 'VAT was missed';
export const MISSED_HINT = 'VAT should have been charged on this sale. Nothing is recoded. It goes on a list on the VAT return page, and the fix is a credit note and a corrected invoice that you make yourself.';
export const LOCAL_SALE_HINT = 'Most local sales by a VAT-registered business are Standard. Exempt is only for supplies the VAT law lists as exempt.';
const DOC_OPTIONS: VatChoice[] = ['zero_rated', 'exempt', 'out_of_scope', 'missed'];
const ITEM_OPTIONS: VatChoice[] = [...VAT_CODES];

export interface VatCodeProposal {
  kind: 'service' | 'condition' | 'document';
  id: string;
  name: string;
  from: string;
  /** The suggested code, or null when nothing points to one: the owner must choose. */
  suggested: VatCode | null;
  why: string;
  /** Which choices this row offers. Issued documents can't be made Standard (that would change a total the client already has). */
  options: VatChoice[];
}

const OVERSEAS = /overseas|international|abroad|export|travel|offshore/i;

/**
 * What to suggest for a "No VAT" item: zero-rated when something points overseas (another currency, or overseas wording in its name),
 * otherwise nothing. A local sale is usually Standard, and Exempt covers only what the VAT law lists, so Frilensa doesn't guess.
 */
export function suggestCode(name: string, currency: string | undefined, home: string): { code: VatCode | null; why: string } {
  if ((currency && currency !== home) || OVERSEAS.test(name)) return { code: 'zero_rated', why: 'for overseas clients or work, which is usually zero-rated' };
  return { code: null, why: 'nothing says it is for an overseas client, so there is no default' };
}

export const DOC_TYPES_WITH_VAT = ['invoice', 'receipt', 'credit_note'];

/** An issued sale made with the tax switch off, with no code yet and not marked "VAT was missed": the kind the review screen can offer. */
const isCodable = (d: any) => d.status !== 'draft' && d.status !== 'cancelled' && DOC_TYPES_WITH_VAT.includes(d.type) && isVatDocUncoded(d) && !d.vatMissed;

export interface VatCodeReview {
  proposals: VatCodeProposal[];
  /** Issued sales that would be offered but sit in a VAT period marked as filed (2026 or later). */
  hiddenFiled: number;
  /** The same, dated in 2025 or earlier, which is always filed. */
  hiddenBefore2026: number;
}

/**
 * Items still on the old "No VAT" tick box (and with no code yet), each with a suggestion where one exists, and issued sales made with tax off.
 * Nothing is proposed for items that already have a code or that charge VAT. Documents in a filed VAT period (any date they count on, either
 * basis) or dated before 2026 are left out and only counted. The owner reviews and confirms; nothing is changed until then.
 */
export function vatCodeReview(data: Pick<CRMData, 'services' | 'userProfile' | 'businesses'> & { documents?: CRMDocument[]; clients?: CRMData['clients']; vatFilings?: CRMData['vatFilings'] }, businessId?: string | null): VatCodeReview {
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const out: VatCodeProposal[] = [];
  let hiddenFiled = 0, hiddenBefore2026 = 0;
  for (const s of data.services || []) {
    if (businessId && s.businessId && s.businessId !== businessId) continue;
    if (s.isTaxable !== false || isVatCode(s.vatCode)) continue;
    const g = suggestCode(`${s.name} ${s.category || ''}`, s.currency, home);
    out.push({ kind: 'service', id: s.id, name: s.name, from: 'No VAT', suggested: g.code, why: g.why, options: ITEM_OPTIONS });
  }
  for (const b of data.businesses || []) {
    if (businessId && b.id !== businessId) continue;
    for (const c of (b as any).rateConditions || []) {
      if (!c.noVat || isVatCode(c.vatCode)) continue;
      const g = suggestCode(`${c.name} ${c.description || ''}`, c.currency, home);
      out.push({ kind: 'condition', id: `${b.id}:${c.id}`, name: `${c.name} (${b.name})`, from: 'No VAT', suggested: g.code, why: g.why, options: ITEM_OPTIONS });
    }
  }
  const cname = (id: string) => (data as any).clients?.find((c: any) => c.id === id);
  for (const d of (data as any).documents || []) {
    if (!isCodable(d)) continue;
    if (businessId && d.businessId && d.businessId !== businessId) continue;
    const why = filedReason(data, d);
    if (why === 'before_2026') { hiddenBefore2026++; continue; }
    if (why === 'filed_period') { hiddenFiled++; continue; }
    const cl = cname(d.clientId);
    const overseas = (d.currency && d.currency !== home) || (cl?.currency && cl.currency !== home);
    out.push({
      kind: 'document', id: d.id, name: `${d.documentNumber}${cl?.name ? ` (${cl.name})` : ''}`, from: 'Tax off',
      suggested: overseas ? 'zero_rated' : null,
      why: overseas ? 'the client is billed in another currency, so this is usually an export at 0%' : 'it has no VAT and nothing says it is for an overseas client, so there is no default',
      options: DOC_OPTIONS
    });
  }
  return { proposals: out, hiddenFiled, hiddenBefore2026 };
}

export const vatCodeProposals = (data: Parameters<typeof vatCodeReview>[0], businessId?: string | null): VatCodeProposal[] => vatCodeReview(data, businessId).proposals;

export interface VatCodeLogContext { by?: string; screen?: string; now?: string }

// TODO(part D): write these through the audit_log from PR #6 once it is merged; until then they go to the existing activity log (activityLogs).
const logEntry = (kind: string, name: string, entityId: string, from: string, to: string, ctx: VatCodeLogContext, entityType?: 'invoice' | 'receipt' | 'service') => ({
  id: `log-vat-${entityId}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  type: 'general' as const,
  title: kind === 'missed' ? 'VAT marked as missed' : 'VAT code changed',
  description: `${name}: ${from} → ${to} (from ${ctx.screen || 'the app'})`,
  timestamp: ctx.now || new Date().toISOString(),
  ...(ctx.by ? { userEmail: ctx.by } : {}),
  ...(entityType ? { entityType } : {}),
  entityId,
  metadata: { audit: 'vat_code', who: ctx.by || null, when: ctx.now || new Date().toISOString(), document: name, from, to, screen: ctx.screen || null }
});

const codeName = (c: string | undefined | null) => c ? (VAT_CODE_LABEL as any)[c] || c : 'no code';

/**
 * Applies confirmed choices (id → code, or 'missed' for an issued document). Keeps the old fields in step so rate cards and booking pages keep
 * working. Prices and totals are never touched. A document is changed only if it is a codable issued sale (see `vatCodeReview`) that is neither
 * in a filed VAT period nor dated before 2026, even if its id is passed in. Documents can't be made Standard here. Each change is added to the
 * activity log with who, when, what, old and new code and the screen.
 */
export function applyVatCodes<T extends Pick<CRMData, 'services' | 'businesses'>>(data: T, chosen: Record<string, VatChoice>, ctx: VatCodeLogContext = {}): T {
  const documents = (data as any).documents as CRMDocument[] | undefined;
  const logs: any[] = [];
  const services = (data.services || []).map(s => {
    const code = chosen[s.id];
    if (!code || code === 'missed') return s;
    logs.push(logEntry('code', s.name, s.id, codeName(s.vatCode ?? serviceVatCode(s)), codeName(code), ctx, 'service'));
    return { ...s, vatCode: code, isTaxable: code === 'standard', ...(code === 'standard' ? {} : { priceIncludesVat: undefined }) };
  });
  const businesses = (data.businesses || []).map(b => {
    const conds = (b as any).rateConditions as any[] | undefined;
    if (!conds?.some(c => chosen[`${b.id}:${c.id}`] && chosen[`${b.id}:${c.id}`] !== 'missed')) return b;
    return { ...b, rateConditions: conds.map(c => {
      const code = chosen[`${b.id}:${c.id}`];
      if (!code || code === 'missed') return c;
      logs.push(logEntry('code', `${c.name} (${b.name})`, `${b.id}:${c.id}`, codeName(c.vatCode ?? conditionVatCode(c)), codeName(code), ctx, 'service'));
      return { ...c, vatCode: code, noVat: code !== 'standard' ? true : undefined };
    }) };
  });
  const when = ctx.now || new Date().toISOString();
  const docs = documents?.map(d => {
    const code = chosen[d.id];
    if (!code || !isCodable(d) || filedReason(data as any, d)) return d;
    if (code === 'missed') {
      logs.push(logEntry('missed', d.documentNumber, d.id, codeName(undefined), MISSED_LABEL, ctx, d.type === 'receipt' ? 'receipt' : 'invoice'));
      return { ...d, vatMissed: { at: when, ...(ctx.by ? { by: ctx.by } : {}) } };
    }
    if (code === 'standard') return d; // would change a total the client already has
    logs.push(logEntry('code', d.documentNumber, d.id, codeName(undefined), codeName(code), ctx, d.type === 'receipt' ? 'receipt' : 'invoice'));
    return { ...d, vatCode: code };
  });
  const activityLogs = logs.length ? [...logs, ...((data as any).activityLogs || [])].slice(0, 500) : (data as any).activityLogs;
  return { ...data, services, businesses, ...(docs ? { documents: docs } : {}), ...(logs.length ? { activityLogs } : {}) };
}

// ---- Preview: what the chosen codes do to each VAT period ----

export interface VatPreviewFigures { zeroRated: number; exempt: number; outOfScope: number; uncoded: number; totalSales: number; netVat: number }
export interface VatPreviewRow { from: string; to: string; basis: VatBasis; before: VatPreviewFigures; after: VatPreviewFigures; filed: boolean; netVatMoved: boolean }

const monthOf = (date: string) => {
  const [y, m] = [Number(date.slice(0, 4)), Number(date.slice(5, 7))];
  return { from: `${date.slice(0, 7)}-01`, to: `${date.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` };
};
const figures = (r: ReturnType<typeof computeVatReturn>): VatPreviewFigures => ({
  zeroRated: r.sales.zeroRated, exempt: r.sales.exempt, outOfScope: r.sales.outOfScope, uncoded: r.sales.uncoded,
  totalSales: Math.round((r.sales.standardRated + r.sales.zeroRatedOrExempt) * 100) / 100, netVat: r.netVat
});

/**
 * The VAT months touched by the chosen documents (on either basis), each worked out in memory on the data as it is and as it would be after
 * `applyVatCodes(data, chosen)`. Net VAT must not move: if it does a code changed a VAT amount, so `netVatMoved` is true and Confirm is blocked.
 * Nothing is saved. `after` is passed in so the screen applies the same choices it will save.
 */
export function vatCodePreview(data: CRMData, after: CRMData, docIds: string[], businessId?: string | null, basis: VatBasis = 'invoice'): VatPreviewRow[] {
  const ids = new Set(docIds);
  const months = new Map<string, { from: string; to: string }>();
  for (const d of data.documents || []) {
    if (!ids.has(d.id)) continue;
    const issued = (d.issueDate || '').slice(0, 10);
    // Invoice basis: the issue date. Payments basis: each payment's date (a stand-alone receipt still counts on its issue date).
    const dates = basis === 'invoice' || d.type !== 'invoice' ? [issued] : paymentsOf(d).map(p => (p.date || '').slice(0, 10) || issued);
    for (const dt of dates) if (dt) { const m = monthOf(dt); months.set(m.from, m); }
  }
  return [...months.values()].sort((a, b) => a.from.localeCompare(b.from)).map(p => {
    const opts = { ...p, basis, businessId: businessId || null };
    const b = figures(computeVatReturn(data, opts));
    const a = figures(computeVatReturn(after, opts));
    const filed = !!businessId && (data.vatFilings || []).some(f => !f.reopened && f.businessId === businessId && f.from <= p.to && p.from <= f.to);
    return { ...p, basis, before: b, after: a, filed, netVatMoved: Math.abs(a.netVat - b.netVat) > 0.004 };
  });
}

/**
 * "VAT was missed" on one issued sale (from the document editor): nothing is recoded and no number changes. The sale goes on the list on the VAT
 * return page and into Books health as a reminder that the fix is a credit note and a corrected invoice, which are never made automatically
 * and never emailed. Refused (data returned as it was) for drafts, cancelled sales, quotes, and sales in a filed VAT period or dated before 2026.
 */
export function markVatMissed<T extends Pick<CRMData, 'services' | 'businesses'>>(data: T, docId: string, ctx: VatCodeLogContext = {}): T {
  const documents = (data as any).documents as CRMDocument[] | undefined;
  const d = documents?.find(x => x.id === docId);
  if (!d || d.vatMissed || d.status === 'draft' || d.status === 'cancelled' || !DOC_TYPES_WITH_VAT.includes(d.type) || filedReason(data as any, d)) return data;
  const when = ctx.now || new Date().toISOString();
  const entry = logEntry('missed', d.documentNumber, d.id, codeName(d.vatCode), MISSED_LABEL, ctx, d.type === 'receipt' ? 'receipt' : 'invoice');
  return {
    ...data,
    documents: documents!.map(x => x.id === docId ? { ...x, vatMissed: { at: when, ...(ctx.by ? { by: ctx.by } : {}) } } : x),
    activityLogs: [entry, ...((data as any).activityLogs || [])].slice(0, 500)
  };
}

/**
 * Audit entries for code changes made in the document editor on an ISSUED sale (drafts and quotes aren't logged): the document's own code and each
 * line's code, old → new. Returns [] when nothing changed.
 */
export function docCodeChangeEntries(oldDoc: CRMDocument | undefined, newDoc: CRMDocument, ctx: VatCodeLogContext = {}) {
  if (!oldDoc || oldDoc.status === 'draft' || !DOC_TYPES_WITH_VAT.includes(oldDoc.type)) return [];
  const out: ReturnType<typeof logEntry>[] = [];
  const kind = oldDoc.type === 'receipt' ? 'receipt' : 'invoice';
  if ((oldDoc.vatCode || '') !== (newDoc.vatCode || '')) out.push(logEntry('code', oldDoc.documentNumber, oldDoc.id, codeName(oldDoc.vatCode), codeName(newDoc.vatCode), ctx, kind));
  (newDoc.items || []).forEach((it, i) => {
    const before = (oldDoc.items || []).find(o => o.id === it.id) || (oldDoc.items || [])[i];
    if ((before?.vatCode || '') !== (it.vatCode || '')) out.push(logEntry('code', `${oldDoc.documentNumber} line ${i + 1}`, oldDoc.id, codeName(before?.vatCode), codeName(it.vatCode), ctx, kind));
  });
  return out;
}

// ---- Per-line codes on a printed document ----

export const VAT_CODE_LETTER: Record<VatCode, string> = { standard: 'S', zero_rated: 'Z', exempt: 'E', out_of_scope: 'O' };

/** The code a line counts under: its own, otherwise the document's. */
export const lineVatCode = (d: Pick<CRMDocument, 'vatCode' | 'vatAmount' | 'isTaxExempt'>, it: { vatCode?: VatCode }): VatCode => isVatCode(it.vatCode) ? it.vatCode : docVatCode(d);

/** True when the lines of a document sit under more than one code (costs passed on at cost are left out). */
export function hasMixedVatCodes(d: Pick<CRMDocument, 'items' | 'vatCode' | 'vatAmount' | 'isTaxExempt'>): boolean {
  return (vatCodeSummary(d)?.length || 0) > 1;
}

/** Totals of the lines under each code, for the summary above the total on a mixed document; null when there is one code or none. VAT is on the Standard row only. */
export function vatCodeSummary(d: Pick<CRMDocument, 'items' | 'vatCode' | 'vatAmount' | 'isTaxExempt'>): { code: VatCode; letter: string; label: string; net: number; vat: number }[] | null {
  const items = (d.items || []).filter(it => !(it.kind === 'reimbursement' && !it.taxable));
  if (!items.some(it => isVatCode(it.vatCode))) return null;
  const sums = new Map<VatCode, number>();
  for (const it of items) { const c = lineVatCode(d, it); sums.set(c, (sums.get(c) || 0) + (it.total || 0)); }
  if (sums.size < 2) return null;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return VAT_CODES.filter(c => sums.has(c)).map(c => ({ code: c, letter: VAT_CODE_LETTER[c], label: VAT_CODE_LABEL[c], net: r2(sums.get(c)!), vat: c === 'standard' ? r2(d.vatAmount || 0) : 0 }));
}

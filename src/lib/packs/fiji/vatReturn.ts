import { lineVat, type VatTreatment } from '../../vatTreatment';
import { docVatCode, isVatDocUncoded, isVatCode } from '../../vatCodes';
import type { CRMData, CRMDocument } from '../../../types';
import { claimableOf, claimableVatOf } from '../../expenseUse';
import { getDocumentHomeValues } from '../../currencies';
import { paymentsOf } from '../../documentPayments';
import { lineTotals, isReimbursement } from '../../invoiceTotals';

// Fiji's VAT return (part of the Fiji country pack, src/lib/countryPack.ts; reached through activePack().tax). Figures for a period, shared by Bookkeeping → VAT return, the CSV export, the API and
// the MCP server. Amounts are in the home currency. Frilensa doesn't file anything: these are the
// figures to check and copy into the return.
//
// Sales
//   invoice basis:  invoices issued in the period (not drafts or cancelled), plus stand-alone receipts
//   payments basis: invoices paid in the period (part payments in proportion), plus stand-alone receipts
// Takings (sales recorded without an invoice) count on the day the money came in, on either basis.
// Credit notes (invoice basis only) reduce the period they're issued in, when the invoice they cancel
//   was issued in an earlier period. If the invoice is from the same period it's simply left out.
// Purchases: expenses dated in the period marked "VAT claimable", and bank transactions marked
//   claimable that aren't already expenses. Nothing is claimed without that flag. Supplier bills count on
//   their date (invoice basis) or as they're paid (payments basis); void bills don't count.

export type VatBasis = 'invoice' | 'payments';

export interface VatReturnOptions {
  from: string;          // YYYY-MM-DD
  to: string;            // YYYY-MM-DD
  basis?: VatBasis;      // default 'invoice'
  businessId?: string | null; // null or undefined: all businesses
}

export interface VatReturnLine {
  kind: 'sale' | 'credit_note' | 'purchase';
  id: string;
  date: string;
  reference: string;     // document number or vendor
  party: string;         // client or supplier
  currency: string;      // original currency
  gross: number;         // home currency, including VAT
  net: number;           // home currency, excluding VAT
  vat: number;           // home currency
  note?: string;
}

export interface VatReturn {
  period: { from: string; to: string };
  basis: VatBasis;
  currency: string;
  businessIds: string[];
  /** reimbursedNoVat: costs passed on to clients without VAT (not part of your sales). */
  sales: { standardRated: number; zeroRatedOrExempt: number; reimbursedNoVat: number; outputVat: number; count: number;
    /** The zero-rated and exempt parts of `zeroRatedOrExempt`, so the return can show them apart. */
    zeroRated: number; exempt: number;
    /** Sales with no VAT whose document was made with the tax switch off and has no VAT code yet: zero-rated or exempt, to be chosen on the review screen. */
    uncoded: number;
    /** Sales outside Fiji VAT. A memo only: not part of any total on the return. */
    outOfScope: number };
  creditNotes: { net: number; vat: number; count: number };
  purchases: { gross: number; net: number; inputVat: number; count: number; notClaimedGross: number; notClaimedCount: number };
  /** Output VAT less credit-note VAT less input VAT. Negative means a refund is due. */
  netVat: number;
  /** Sales in this period the owner marked "VAT was missed": VAT should have been charged. Nothing is recoded; the fix is a credit note and a corrected invoice. */
  vatMissed: { id: string; reference: string; party: string; date: string }[];
  lines: VatReturnLine[];
  warnings: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

type LineBucket = VatTreatment | 'uncoded';
const BUCKET_NAME: Record<LineBucket, string> = { standard: 'Standard', zero_rated: 'Zero-rated', exempt: 'Exempt', out_of_scope: 'Out of scope', uncoded: 'No code yet' };

/**
 * A document with VAT codes on its lines, as the share of its lines under each code. Lines with no code of their own take the
 * document's code. Costs passed on at cost are left out (they are reported on their own line). Null when no line has a code of its
 * own (the document is then counted whole, exactly as before), or when the codes can't explain the VAT charged.
 */
export function lineCodeShares(d: CRMDocument): { code: LineBucket; weight: number }[] | null {
  const items = d.items || [];
  if (!items.some(it => isVatCode(it.vatCode))) return null;
  const uncodedDoc = isVatDocUncoded(d);
  const docCode = docVatCode(d);
  const weights = new Map<LineBucket, number>();
  for (const it of items) {
    if (isReimbursement(it) && !it.taxable) continue;
    const key: LineBucket = isVatCode(it.vatCode) ? it.vatCode : uncodedDoc ? 'uncoded' : docCode;
    weights.set(key, (weights.get(key) || 0) + (it.total || 0));
  }
  const total = [...weights.values()].reduce((a, b) => a + b, 0);
  if (!(total > 0) || [...weights.values()].some(w => w < 0)) return null;
  if ((d.vatAmount || 0) > 0 && !(weights.get('standard') || 0)) return null; // VAT was charged but no line is Standard: keep the document whole
  return [...weights].filter(([, w]) => w > 0).map(([code, weight]) => ({ code, weight }));
}

const day = (s?: string) => (s || '').slice(0, 10);
const inRange = (d: string, from: string, to: string) => d >= from && d <= to;

export function computeVatReturn(data: CRMData, opts: VatReturnOptions): VatReturn {
  const basis: VatBasis = opts.basis || 'invoice';
  const { from, to } = opts;
  const home = data.userProfile?.defaultCurrency || 'FJD';
  const inBusiness = (bid?: string) => !opts.businessId || bid === opts.businessId;
  const rates = (bid?: string) => data.businesses.find(b => b.id === bid)?.customExchangeRates;
  const clientName = (id: string) => data.clients.find(c => c.id === id)?.name || '';
  const conv = (d: CRMDocument) => getDocumentHomeValues(d, home, rates(d.businessId), data.transactions);

  const lines: VatReturnLine[] = [];
  const warnings: string[] = [];
  const sales = { standardRated: 0, zeroRatedOrExempt: 0, reimbursedNoVat: 0, outputVat: 0, count: 0, zeroRated: 0, exempt: 0, outOfScope: 0, uncoded: 0 };
  const creditNotes = { net: 0, vat: 0, count: 0 };
  let foreign = 0, drafts = 0, partials = 0, skippedCreditNotes = 0;

  const addSale = (d: CRMDocument, date: string, share = 1, note?: string, noVat = false, code: VatTreatment = docVatCode(d), choiceCoded = false) => {
    const c = conv(d);
    if (code === 'out_of_scope' && (choiceCoded || noVat || !lineCodeShares(d))) {
      // Outside Fiji VAT: not on the return, only shown as a memo.
      sales.outOfScope += c.homeTotal * share;
      return;
    }
    const gross = c.homeTotal * share;
    const vat = noVat ? 0 : c.vatHome * share;
    // Costs passed on without VAT aren't sales; they're reported on their own line.
    const ratio = d.total > 0 ? c.homeTotal / d.total : 1;
    const passedOn = lineTotals(d.items || []).reimbursementsNoVat * ratio * share;
    const net = gross - vat - passedOn;
    sales.reimbursedNoVat += passedOn;
    const shares = choiceCoded || noVat ? null : lineCodeShares(d);
    if (shares) {
      // Codes on the lines: each code's share of the sale (discounts, fees and rounding follow the lines pro rata); only Standard lines carry VAT.
      const totalW = shares.reduce((a, x) => a + x.weight, 0);
      const mixed = shares.length > 1;
      let counted = false, first = true;
      for (const sh of shares) {
        const part = net * sh.weight / totalW;
        let bucket: LineBucket = sh.code;
        if (bucket === 'out_of_scope') { sales.outOfScope += part; continue; }
        const partVat = bucket === 'standard' ? vat : 0;
        if (bucket === 'standard' && !(vat > 0)) bucket = isVatDocUncoded(d) ? 'uncoded' : docVatCode(d) === 'standard' ? 'zero_rated' : docVatCode(d);
        if (bucket === 'standard') sales.standardRated += part;
        else { sales.zeroRatedOrExempt += part; if (bucket === 'uncoded') sales.uncoded += part; else if (bucket === 'exempt') sales.exempt += part; else sales.zeroRated += part; }
        sales.outputVat += partVat;
        counted = true;
        lines.push({ kind: 'sale', id: d.id, date, reference: d.documentNumber, party: clientName(d.clientId), currency: d.currency || home, gross: r2(part + partVat), net: r2(part), vat: r2(partVat),
          note: [note, mixed ? `VAT code: ${BUCKET_NAME[sh.code]}` : '', first && passedOn > 0 ? `includes ${r2(passedOn).toFixed(2)} reimbursed without VAT` : ''].filter(Boolean).join('; ') || undefined });
        first = false;
      }
      if (counted) { sales.count++; if ((d.currency || home) !== home) foreign++; }
      return;
    }
    if (vat > 0) sales.standardRated += net;
    else { sales.zeroRatedOrExempt += net; if (!choiceCoded && isVatDocUncoded(d)) sales.uncoded += net; else if (code === 'exempt') sales.exempt += net; else sales.zeroRated += net; }
    sales.outputVat += vat;
    sales.count++;
    if ((d.currency || home) !== home) foreign++;
    lines.push({ kind: 'sale', id: d.id, date, reference: d.documentNumber, party: clientName(d.clientId), currency: d.currency || home, gross: r2(gross), net: r2(net), vat: r2(vat), note: [note, passedOn > 0 ? `includes ${r2(passedOn).toFixed(2)} reimbursed without VAT` : ''].filter(Boolean).join('; ') || undefined });
  };

  const txById = new Map((data.transactions || []).map(t => [t.id, t]));
  const docs = (data.documents || []).filter(d => inBusiness(d.businessId));
  const byId = new Map(docs.map(d => [d.id, d]));

  for (const d of docs) {
    const issued = day(d.issueDate);
    if (d.type === 'invoice') {
      if (d.status === 'draft') {
        if (inRange(issued, from, to)) drafts++;
        continue;
      }
      if (d.status === 'cancelled') continue;
      if (basis === 'invoice') {
        if (inRange(issued, from, to)) addSale(d, issued);
      } else {
        // On the payments basis each payment is a sale on its own date, with its share of the VAT.
        const pays = paymentsOf(d);
        const whole = pays.length === 1 && d.status === 'paid';
        for (const p of pays) {
          const paidOn = day(p.date) || issued;
          if (!inRange(paidOn, from, to) || d.total <= 0) continue;
          // A payment whose ledger line was given a different VAT treatment (Ledger → VAT choice) follows it.
          const choice = p.transactionId ? txById.get(p.transactionId)?.vatTreatment : undefined;
          if (choice === 'out_of_scope') continue; // outside Fiji VAT: not on the return at all
          if (!whole) partials++;
          addSale(d, paidOn, Math.min(1, p.amount / d.total), whole ? undefined : 'Part payment', choice === 'exempt' || choice === 'zero_rated', choice === 'exempt' || choice === 'zero_rated' ? choice : docVatCode(d), choice === 'exempt' || choice === 'zero_rated');
        }
      }
    } else if (d.type === 'receipt') {
      // Receipts issued for an invoice are the same sale; only stand-alone receipts count.
      if (!d.originalInvoiceId && d.status !== 'cancelled' && inRange(issued, from, to)) addSale(d, issued, 1, 'Receipt');
    } else if (d.type === 'credit_note' && inRange(issued, from, to)) {
      const original = d.originalInvoiceId ? byId.get(d.originalInvoiceId) : undefined;
      const declaredEarlier = original && day(original.issueDate) < from;
      if (basis !== 'invoice' || !declaredEarlier) {
        skippedCreditNotes++;
        continue;
      }
      const c = conv(d);
      creditNotes.net += c.homeTotal - c.vatHome;
      creditNotes.vat += c.vatHome;
      creditNotes.count++;
      lines.push({ kind: 'credit_note', id: d.id, date: issued, reference: d.documentNumber, party: clientName(d.clientId), currency: d.currency || home, gross: r2(-c.homeTotal), net: r2(-(c.homeTotal - c.vatHome)), vat: r2(-c.vatHome), note: original ? `Cancels ${original.documentNumber}` : undefined });
    }
  }

  // Takings (sales recorded without an invoice) count on the day the money came in, on either basis.
  for (const t of data.transactions || []) {
    if (!t.takings || t.amount <= 0 || !inBusiness(t.businessId) || !inRange(day(t.date), from, to)) continue;
    if (t.vatTreatment === 'out_of_scope') continue; // outside Fiji VAT: not on the return at all
    const vat = Math.min(t.amount, lineVat(t));
    if (vat > 0) sales.standardRated += t.amount - vat;
    else { sales.zeroRatedOrExempt += t.amount; if (t.vatTreatment === 'exempt') sales.exempt += t.amount; else sales.zeroRated += t.amount; }
    sales.outputVat += vat;
    sales.count++;
    lines.push({ kind: 'sale', id: t.id, date: day(t.date), reference: 'Takings', party: t.paymentMethod || t.bankName || '', currency: home, gross: r2(t.amount), net: r2(t.amount - vat), vat: r2(vat), note: t.notes || undefined });
  }

  const purchases = { gross: 0, net: 0, inputVat: 0, count: 0, notClaimedGross: 0, notClaimedCount: 0 };
  let claimableWithoutVat = 0;
  const expenseIds = new Set<string>();
  const addPurchase = (e: NonNullable<CRMData['expenses']>[number], date: string, share: number, note?: string) => {
    const gross = (e.amount || 0) * share;
    const vat = (e.vatAmount || 0) * share;
    purchases.gross += gross;
    purchases.inputVat += vat;
    purchases.net += gross - vat;
    purchases.count++;
    lines.push({ kind: 'purchase', id: e.id, date, reference: e.description || e.vendor, party: e.vendor, currency: e.currency || home, gross: r2(gross), net: r2(gross - vat), vat: r2(vat), ...(note ? { note } : {}) });
  };
  for (const e of data.expenses || []) {
    expenseIds.add(e.id);
    if (e.bill?.voided || !inBusiness(e.businessId)) continue;
    // A supplier's bill on the payments basis: its VAT is claimed as it's paid.
    if (basis === 'payments' && e.bill && e.isVatClaimable && (e.amount || 0) > 0) {
      for (const p of e.bill.payments) if (inRange(day(p.date), from, to)) addPurchase(e, day(p.date), Math.min(1, p.amount / e.amount), 'Bill payment');
      continue;
    }
    if (!inRange(day(e.date), from, to)) continue;
    // Only the business share of a part-private expense counts (the full charge stays on the expense).
    const gross = claimableOf(e);
    if (!e.isVatClaimable) {
      purchases.notClaimedGross += gross;
      purchases.notClaimedCount++;
      continue;
    }
    const vat = claimableVatOf(e);
    if (vat <= 0) claimableWithoutVat++;
    purchases.gross += gross;
    purchases.inputVat += vat;
    purchases.net += gross - vat;
    purchases.count++;
    lines.push({ kind: 'purchase', id: e.id, date: day(e.date), reference: e.description || e.vendor, party: e.vendor, currency: e.currency || home, gross: r2(gross), net: r2(gross - vat), vat: r2(vat) });
  }
  for (const t of data.transactions || []) {
    if (t.amount >= 0 || expenseIds.has(t.id) || (t.expenseId && expenseIds.has(t.expenseId)) || !inBusiness(t.businessId) || !inRange(day(t.date), from, to)) continue;
    if (t.isVatClaimable !== true || !(lineVat(t) > 0)) continue;
    const gross = Math.abs(t.amount);
    purchases.gross += gross;
    purchases.inputVat += lineVat(t);
    purchases.net += gross - lineVat(t);
    purchases.count++;
    lines.push({ kind: 'purchase', id: t.id, date: day(t.date), reference: t.description, party: t.vendor || t.bankName || '', currency: home, gross: r2(gross), net: r2(gross - lineVat(t)), vat: r2(lineVat(t)), note: 'Bank transaction' });
  }

  const vatMissed: VatReturn['vatMissed'] = [];
  for (const d of docs) {
    if (!d.vatMissed || d.status === 'draft' || d.status === 'cancelled') continue;
    const dates = [day(d.issueDate), ...paymentsOf(d).map(p => day(p.date))].filter(Boolean);
    const hit = dates.find(x => inRange(x, from, to));
    if (hit) vatMissed.push({ id: d.id, reference: d.documentNumber, party: clientName(d.clientId), date: hit });
  }

  const passedOnWithoutVat = new Set<string>();
  for (const d of docs) {
    if (d.type !== 'invoice' || d.status === 'draft' || d.status === 'cancelled') continue;
    for (const it of d.items || []) if (isReimbursement(it) && !it.taxable && it.expenseId) passedOnWithoutVat.add(it.expenseId);
  }
  const claimedThenPassedOn = (data.expenses || []).filter(e => e.isVatClaimable && (e.vatAmount || 0) > 0 && passedOnWithoutVat.has(e.id)
    && inBusiness(e.businessId) && inRange(day(e.date), from, to)).length;

  const businessIds = opts.businessId ? [opts.businessId] : data.businesses.map(b => b.id);
  const missingTin = data.businesses.filter(b => businessIds.includes(b.id) && !(b.tin || '').trim());
  if (missingTin.length) warnings.push(`${missingTin.map(b => b.name).join(', ')} has no TIN. Add it in Settings so it shows on your tax invoices.`);
  if (claimableWithoutVat) warnings.push(`${claimableWithoutVat} expense${claimableWithoutVat === 1 ? ' is' : 's are'} marked VAT claimable but has no VAT amount, so nothing is claimed for ${claimableWithoutVat === 1 ? 'it' : 'them'}.`);
  if (claimedThenPassedOn) warnings.push(`${claimedThenPassedOn} expense${claimedThenPassedOn === 1 ? ' claims' : 's claim'} input VAT but ${claimedThenPassedOn === 1 ? 'was' : 'were'} billed to a client without VAT. Usually it's one or the other; check with your accountant.`);
  if (vatMissed.length) warnings.push(`${vatMissed.length} sale${vatMissed.length === 1 ? ' is' : 's are'} marked "VAT was missed" (${vatMissed.map(m => m.reference).join(', ')}). They are counted as entered. Fix each with a credit note and a corrected invoice; Frilensa never makes these for you.`);
  if (drafts) warnings.push(`${drafts} draft invoice${drafts === 1 ? '' : 's'} dated in this period ${drafts === 1 ? 'is' : 'are'} not included.`);
  if (foreign) warnings.push(`${foreign} sale${foreign === 1 ? ' is' : 's are'} in another currency and converted to ${home} at the payment or exchange rate on record. Check the rate your accountant uses.`);
  if (partials) warnings.push(`${partials} part-paid invoice${partials === 1 ? ' is' : 's are'} included in proportion to the amount received.`);
  if (skippedCreditNotes) {
    warnings.push(basis === 'payments'
      ? `${skippedCreditNotes} credit note${skippedCreditNotes === 1 ? '' : 's'} in this period ${skippedCreditNotes === 1 ? 'is' : 'are'} not used on the payments basis; any refund you paid should be adjusted separately.`
      : `${skippedCreditNotes} credit note${skippedCreditNotes === 1 ? ' cancels an invoice' : 's cancel invoices'} from this same period, which ${skippedCreditNotes === 1 ? 'is' : 'are'} already left out.`);
  }

  lines.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
  const outputVat = r2(sales.outputVat);
  const cnVat = r2(creditNotes.vat);
  const inputVat = r2(purchases.inputVat);
  return {
    period: { from, to },
    basis,
    currency: home,
    businessIds,
    sales: { standardRated: r2(sales.standardRated), zeroRatedOrExempt: r2(sales.zeroRatedOrExempt), reimbursedNoVat: r2(sales.reimbursedNoVat), outputVat, count: sales.count, zeroRated: r2(sales.zeroRated), exempt: r2(sales.exempt), uncoded: r2(sales.uncoded), outOfScope: r2(sales.outOfScope) },
    creditNotes: { net: r2(creditNotes.net), vat: cnVat, count: creditNotes.count },
    purchases: { gross: r2(purchases.gross), net: r2(purchases.net), inputVat, count: purchases.count, notClaimedGross: r2(purchases.notClaimedGross), notClaimedCount: purchases.notClaimedCount },
    netVat: r2(outputVat - cnVat - inputVat),
    vatMissed,
    lines,
    warnings
  };
}

/** Common VAT periods, as [from, to] for the period containing `today` (YYYY-MM-DD). */
export function vatPeriod(kind: 'this_month' | 'last_month' | 'this_quarter' | 'last_quarter' | 'this_half' | 'last_half' | 'this_year' | 'last_year', today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)); // 1-12
  const pad = (n: number) => String(n).padStart(2, '0');
  const lastDay = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const range = (yy: number, startM: number, months: number) => {
    const endM = startM + months - 1;
    const endY = yy + Math.floor((endM - 1) / 12);
    const endMonth = ((endM - 1) % 12) + 1;
    return { from: `${yy}-${pad(startM)}-01`, to: `${endY}-${pad(endMonth)}-${pad(lastDay(endY, endMonth))}` };
  };
  const shift = (yy: number, mm: number, by: number) => { const t = yy * 12 + (mm - 1) + by; return [Math.floor(t / 12), (t % 12) + 1] as const; };
  switch (kind) {
    case 'this_month': return range(y, m, 1);
    case 'last_month': { const [yy, mm] = shift(y, m, -1); return range(yy, mm, 1); }
    case 'this_quarter': return range(y, Math.floor((m - 1) / 3) * 3 + 1, 3);
    case 'last_quarter': { const [yy, mm] = shift(y, Math.floor((m - 1) / 3) * 3 + 1, -3); return range(yy, mm, 3); }
    case 'this_half': return range(y, m <= 6 ? 1 : 7, 6);
    case 'last_half': return m <= 6 ? range(y - 1, 7, 6) : range(y, 1, 6);
    case 'this_year': return range(y, 1, 12);
    case 'last_year': return range(y - 1, 1, 12);
  }
}

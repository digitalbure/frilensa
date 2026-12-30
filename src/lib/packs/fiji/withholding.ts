import type { Contractor } from '../../withholding';

// Fiji's rules for tax withheld from payments to contractors (part of the Fiji country pack, src/lib/countryPack.ts;
// reached through activePack().withholding):
// Provisional tax (PT) on payments to resident contractors (FRCS Practice Statement 29). A business that pays someone for
// services under a written agreement, where the person will be paid FJD 1,000 or more in the year, deducts PT (5%) from the
// gross payment (excluding VAT) and pays it to FRCS by the end of the next month. People with a certificate of exemption (COE)
// are exempt. The rate and the yearly threshold come from the platform config so admins can follow changes.
//
// Non-resident withholding tax (NRWHT, Income Tax Act 2015 s.10, FRCS SIG 2021/29): a business that pays a non-resident for
// professional or other independent services from Fiji withholds 15% of the invoice (or the rate in a tax treaty) and pays it
// to FRCS when it applies for tax clearance to send the money overseas. It's a final tax for the non-resident. People with a
// permanent establishment in Fiji aren't charged it.

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface WithholdingSettings {
  /** PT rate, percent. */
  rate: number;
  /** Yearly total (FJD, excluding VAT) at which PT applies. */
  threshold: number;
  /** NRWHT on fees for services paid to non-residents, percent (when no tax treaty sets another rate). */
  nonResidentRate: number;
}

export const FIJI_WITHHOLDING_DEFAULTS: WithholdingSettings = { rate: 5, threshold: 1000, nonResidentRate: 15 };

export function cleanFijiWithholding(raw: any): WithholdingSettings {
  const rate = Number(raw?.rate);
  const threshold = Number(raw?.threshold);
  const nr = Number(raw?.nonResidentRate);
  return {
    nonResidentRate: Number.isFinite(nr) && nr >= 0 && nr <= 50 ? Math.round(nr * 100) / 100 : FIJI_WITHHOLDING_DEFAULTS.nonResidentRate,
    rate: Number.isFinite(rate) && rate >= 0 && rate <= 50 ? Math.round(rate * 100) / 100 : FIJI_WITHHOLDING_DEFAULTS.rate,
    threshold: Number.isFinite(threshold) && threshold >= 0 && threshold <= 1_000_000 ? Math.round(threshold * 100) / 100 : FIJI_WITHHOLDING_DEFAULTS.threshold
  };
}

/**
 * How Fiji's tax treaties treat fees for services (FRCS SIG 2021/29, paragraph 30). A number is the rate
 * Fiji may withhold; null means the treaty doesn't let Fiji tax the fee (unless the person has a permanent
 * establishment here or stays beyond the treaty's day limit, when other rules apply).
 */
export const FIJI_TAX_TREATIES: Record<string, { name: string; enterprise: number | null; individual: number | null }> = {
  AU: { name: 'Australia', enterprise: null, individual: null },
  NZ: { name: 'New Zealand', enterprise: null, individual: null },
  PG: { name: 'Papua New Guinea', enterprise: 15, individual: null },
  GB: { name: 'United Kingdom', enterprise: null, individual: null },
  KR: { name: 'South Korea', enterprise: null, individual: null },
  JP: { name: 'Japan', enterprise: null, individual: null },
  MY: { name: 'Malaysia', enterprise: 15, individual: null },
  SG: { name: 'Singapore', enterprise: null, individual: null },
  IN: { name: 'India', enterprise: 10, individual: null },
  QA: { name: 'Qatar', enterprise: null, individual: null },
  AE: { name: 'United Arab Emirates', enterprise: null, individual: null }
};
export const fijiCountryName = (c: Pick<Contractor, 'country' | 'countryName'>) =>
  (c.country && FIJI_TAX_TREATIES[c.country]?.name) || c.countryName?.trim() || 'another country';

export const fijiCoeValid = (c: Pick<Contractor, 'coeNumber' | 'coeExpiry'>, date: string) =>
  !!c.coeNumber?.trim() && (!c.coeExpiry || c.coeExpiry >= date);

/** Earlier payments to a contractor in the same calendar year (before `date`, or on it but saved earlier). */
export interface PtDecision { applies: boolean; underThreshold?: boolean; reason: string; base: number; withheld: number; net: number; warning?: string; catchUpAvailable: number }

/**
 * Whether PT applies to a payment and how much. `gross` includes VAT when the contractor is VAT
 * registered; `vat` is the VAT in it. `paidThisYear` is the base of earlier payments this year.
 */
export function fijiPtFor(
  contractor: Contractor,
  p: { date: string; gross: number; vat: number; catchUp?: boolean },
  earlier: { base: number; notWithheldBase: number },
  settings: WithholdingSettings = FIJI_WITHHOLDING_DEFAULTS
): PtDecision {
  const gross = round2(Math.max(0, p.gross));
  const vat = round2(Math.min(gross, Math.max(0, contractor.vatRegistered ? p.vat : 0)));
  const base = round2(gross - vat);
  const none = (reason: string, warning?: string): PtDecision => ({ applies: false, reason, base, withheld: 0, net: gross, warning, catchUpAvailable: 0 });

  if (!contractor.writtenAgreement) return none('No written agreement, so provisional tax doesn\'t apply. Invoices and purchase orders don\'t count as an agreement.');
  if (fijiCoeValid(contractor, p.date)) return none(`Exempt: certificate of exemption ${contractor.coeNumber}${contractor.coeExpiry ? ` (valid to ${contractor.coeExpiry})` : ''}.`);
  const yearTotal = round2(earlier.base + base);
  const expected = Number(contractor.expectedYearly) || 0;
  if (expected < settings.threshold && yearTotal < settings.threshold) {
    return { ...none(`Under the FJD ${settings.threshold.toLocaleString()} yearly threshold so far (FJD ${yearTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })} this year). Provisional tax will apply once payments reach it.`), underThreshold: true };
  }
  const catchUpAvailable = earlier.notWithheldBase;
  const catchUp = p.catchUp && catchUpAvailable > 0 ? catchUpAvailable : 0;
  const withheld = Math.min(gross, round2((base + catchUp) * settings.rate / 100));
  const expiredNote = contractor.coeNumber?.trim() && contractor.coeExpiry && contractor.coeExpiry < p.date ? ` The certificate of exemption ran out on ${contractor.coeExpiry}.` : '';
  const why = expected >= settings.threshold
    ? `Written agreement and expected yearly total of FJD ${expected.toLocaleString()} (FJD ${settings.threshold.toLocaleString()} or more).`
    : `Written agreement and payments this year reach FJD ${yearTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })} (FJD ${settings.threshold.toLocaleString()} or more).`;
  return {
    applies: true,
    reason: `${settings.rate}% provisional tax. ${why}${expiredNote}`,
    base, withheld, net: round2(gross - withheld), catchUpAvailable,
    warning: catchUpAvailable > 0 && !catchUp ? `Earlier payments this year (FJD ${catchUpAvailable.toLocaleString(undefined, { minimumFractionDigits: 2 })} excluding VAT) were paid without provisional tax. You can withhold on them in this payment.` : undefined
  };
}

/** The last day of the month after `month` (YYYY-MM): when PT withheld in `month` is due. */
export function fijiPtDueDate(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
}

export interface NrwhtDecision {
  applies: boolean;
  rate: number;
  reason: string;
  /** The amount the tax is worked out on (the grossed-up amount with gross-up). */
  base: number;
  tax: number;
  /** What the non-resident receives (FJD). */
  paidToThem: number;
  /** What the payment costs the business (FJD): the invoice, plus the tax with gross-up. */
  cost: number;
}

/** NRWHT on a payment to a non-resident. `invoice` is the invoice in FJD. */
export function fijiNrwhtFor(
  contractor: Contractor,
  p: { invoice: number; method: 'gross_up' | 'net_off' },
  settings: WithholdingSettings = FIJI_WITHHOLDING_DEFAULTS
): NrwhtDecision {
  const invoice = round2(Math.max(0, p.invoice));
  const none = (reason: string): NrwhtDecision => ({ applies: false, rate: 0, reason, base: invoice, tax: 0, paidToThem: invoice, cost: invoice });
  const where = fijiCountryName(contractor);
  if (contractor.permanentEstablishment) {
    return none('They have a permanent establishment in Fiji, so non-resident withholding tax doesn\'t apply: the fee is part of their Fiji business income.');
  }
  const treaty = contractor.country ? FIJI_TAX_TREATIES[contractor.country] : undefined;
  let rate = settings.nonResidentRate;
  let why = `${where} has no tax treaty with Fiji.`;
  if (treaty) {
    const t = contractor.payeeType === 'individual' ? treaty.individual : treaty.enterprise;
    const who = contractor.payeeType === 'individual' ? 'a person working on their own' : 'a company or other enterprise';
    if (t === null) {
      return none(`Fiji's tax treaty with ${treaty.name}: fees for services to ${who} aren't taxed in Fiji, unless they have a permanent establishment here or stay longer than the treaty allows. Keep their certificate of tax residence with the payment.`);
    }
    rate = Math.min(t, settings.nonResidentRate);
    why = `Fiji's tax treaty with ${treaty.name} allows ${t}% on fees to ${who}.`;
  }
  const r = rate / 100;
  if (p.method === 'gross_up') {
    const base = r < 1 ? round2(invoice / (1 - r)) : invoice;
    const tax = round2(base * r);
    return { applies: true, rate, reason: `${rate}% non-resident withholding tax. ${why} Grossed up: you pay the tax on top, and they get the full invoice.`, base, tax, paidToThem: invoice, cost: round2(invoice + tax) };
  }
  const tax = round2(invoice * r);
  return { applies: true, rate, reason: `${rate}% non-resident withholding tax. ${why} Taken off the invoice: they get the invoice less the tax.`, base: invoice, tax, paidToThem: round2(invoice - tax), cost: invoice };
}


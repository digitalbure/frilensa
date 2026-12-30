import { computeVatReturn as fijiComputeVatReturn, vatPeriod as fijiVatPeriod } from './packs/fiji/vatReturn';
import type { WithholdingSettings } from './packs/fiji/withholding';
import { FIJI_WITHHOLDING_DEFAULTS, cleanFijiWithholding, FIJI_TAX_TREATIES, fijiCountryName, fijiCoeValid, fijiPtFor, fijiPtDueDate, fijiNrwhtFor } from './packs/fiji/withholding';
import { FIJI_PAYROLL_DEFAULTS, cleanFijiPayroll, fijiEmployerFnpfRate, fijiAnnualTax, fijiPaye, FIJI_RESIDENT_BANDS, FIJI_NON_RESIDENT_BANDS, type PayrollSettings, type PayeInput } from './packs/fiji/payroll';

// Country packs: everything that is true because the business is in one country (money, tax, the tax office, payment
// methods, payroll schemes, the calendar) lives in one pack, so another Pacific version is a new pack, not a search
// through the code. Frilensa ships one pack, Fiji, and every place that used to say "FJD", "12.5", "Pacific/Fiji" or
// "FRCS" for a default now reads it. Behaviour is unchanged (tests/countryPack.test.ts keeps the Fiji values pinned).
// The tax and payroll formulas themselves (vatReturn, payroll, withholding) are Fiji's and move into the pack in later
// steps, one at a time; a business's own settings (its VAT rate, home currency) still win over the pack's defaults.

export interface PaymentMethodChoice { value: string; label: string }

export interface CountryPack {
  code: string;                 // ISO 3166-1 alpha-2
  name: string;
  currency: string;             // home currency, ISO 4217
  currencyName: string;
  timeZone: string;             // IANA
  phoneCode: string;            // calling code without +
  tax: {
    name: string;               // what the sales tax is called
    defaultRate: number;        // percent, the standard rate new accounts start with
    authority: string;          // short name of the tax office
    authorityName: string;
    idLabel: string;            // what a business's tax number is called
    documentTitle: string;      // wording on a tax invoice
    computeReturn: typeof fijiComputeVatReturn; // the tax return's figures for a period (Fiji: the VAT return)
    period: typeof fijiVatPeriod;               // the usual return periods (month, quarter, half, year)
  };
  paymentMethods: readonly PaymentMethodChoice[];
  expenseCategories: readonly string[];
  payroll: {
    pension: string; incomeTax: string;           // names of the pension fund and income tax withheld from pay
    defaults: PayrollSettings;                    // pension and secondary-income rates a new platform config starts with
    clean: (raw: unknown) => PayrollSettings;     // cleans rates an admin saved
    employerPensionRate: (s: PayrollSettings, payDate: string) => number;
    annualTax: (income: number, residency?: 'resident' | 'non_resident') => number;
    incomeTaxBands: { resident: { upTo: number; rate: number }[]; nonResident: { upTo: number; rate: number }[] };
    paye: (p: PayeInput, ytd: { normal: number; extra: number; paye: number }, settings: PayrollSettings) => number; // income tax withheld from one pay
  };
  withholding: {
    defaults: WithholdingSettings;                // rates and threshold a new platform config starts with
    clean: (raw: unknown) => WithholdingSettings; // cleans settings an admin saved
    treaties: typeof FIJI_TAX_TREATIES;           // how the country's tax treaties treat fees for services
    countryName: typeof fijiCountryName;
    coeValid: typeof fijiCoeValid;                // a certificate of exemption is valid on a date
    ptFor: typeof fijiPtFor;                      // tax to withhold from a payment to a resident contractor
    ptDueDate: typeof fijiPtDueDate;              // when tax withheld in a month is due
    nrwhtFor: typeof fijiNrwhtFor;                // tax to withhold from a payment to a non-resident
  };
  yearStart: { month: number; day: number };       // the tax year's first day (1 Jan = month 1, day 1)
}

const FIJI_CATEGORIES: readonly string[] = [
  'Office Supplies', 'Internet & Utilities', 'Software SaaS', 'Travel & Transport', 'Meals & Entertainment',
  'Electricity & Utilities', 'Hardware & Equipment', 'Tax & Licensing', 'Subcontractors', 'Wages & Salaries',
  'Marketing & Ads', 'Rent', 'Materials', 'Other Expense',
];
const FIJI_PAYMENT_METHODS: readonly PaymentMethodChoice[] = [
  { value: 'Vodafone M-PAiSA', label: 'Vodafone M-PAiSA' },
  { value: 'Digicel MyCash', label: 'Digicel MyCash' },
  { value: 'Cash', label: 'Cash' },
  { value: 'BSP Fiji', label: 'BSP Fiji' },
  { value: 'ANZ Fiji', label: 'ANZ Fiji' },
  { value: 'Westpac Fiji', label: 'Westpac Fiji' },
  { value: 'HFC Bank', label: 'HFC Bank' },
  { value: 'Credit Card', label: 'Credit or debit card' },
  { value: 'Bank Transfer', label: 'Bank transfer' },
  { value: 'Cheque', label: 'Cheque' },
];

export const FIJI_PACK: CountryPack = {
  code: 'FJ', name: 'Fiji', currency: 'FJD', currencyName: 'Fijian dollar', timeZone: 'Pacific/Fiji', phoneCode: '679',
  tax: { name: 'VAT', defaultRate: 12.5, authority: 'FRCS', authorityName: 'Fiji Revenue and Customs Service', idLabel: 'TIN', documentTitle: 'Tax Invoice',
    // Wrapped, not referenced directly, so the pack can load before the modules the VAT return uses finish loading.
    computeReturn: (data, opts) => fijiComputeVatReturn(data, opts), period: (kind, today) => fijiVatPeriod(kind, today) },
  paymentMethods: FIJI_PAYMENT_METHODS,
  expenseCategories: FIJI_CATEGORIES,
  payroll: {
    pension: 'FNPF', incomeTax: 'PAYE', defaults: FIJI_PAYROLL_DEFAULTS, clean: raw => cleanFijiPayroll(raw), employerPensionRate: (s, d) => fijiEmployerFnpfRate(s, d),
    annualTax: (i, r) => fijiAnnualTax(i, r), incomeTaxBands: { resident: FIJI_RESIDENT_BANDS, nonResident: FIJI_NON_RESIDENT_BANDS }, paye: (p, y, s) => fijiPaye(p, y, s)
  },
  withholding: {
    defaults: FIJI_WITHHOLDING_DEFAULTS, clean: raw => cleanFijiWithholding(raw), treaties: FIJI_TAX_TREATIES, countryName: (c) => fijiCountryName(c),
    coeValid: (c, d) => fijiCoeValid(c, d), ptFor: (...a) => fijiPtFor(...a), ptDueDate: m => fijiPtDueDate(m), nrwhtFor: (...a) => fijiNrwhtFor(...a)
  },
  yearStart: { month: 1, day: 1 }
};

/** Every pack the app knows. Add a country here (and nowhere else) to offer it. */
export const COUNTRY_PACKS: Record<string, CountryPack> = { FJ: FIJI_PACK };

/** The pack for a country code; Fiji when the code is missing or has no pack yet. */
export function packFor(code?: string | null): CountryPack {
  return COUNTRY_PACKS[(code || '').trim().toUpperCase()] || FIJI_PACK;
}

/** The pack in use. Fiji is the only one shipped, so this is where a business's country will choose later. */
export const activePack = (): CountryPack => FIJI_PACK;

// The values most of the app needs, read once from the pack.
export const PACK_CURRENCY = FIJI_PACK.currency;
export const PACK_VAT_RATE = FIJI_PACK.tax.defaultRate;
export const PACK_TIME_ZONE = FIJI_PACK.timeZone;

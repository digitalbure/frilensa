import { PERIODS_PER_YEAR, periodNumber, type PayFrequency } from '../../payPeriods';

// Fiji's pay rules (part of the Fiji country pack, src/lib/countryPack.ts; reached through activePack().payroll):
// PAYE (income tax withheld from pay) and FNPF (the national provident fund).
//
// PAYE follows the FRCS Employer Guide 2026 and Regulation 6 of the Income Tax (Withholding Tax)
// Regulations 2013: tax code P (primary employment) uses the year-to-date formula
//   tax = (A1 / F × G) − B1 + Tax(C2) − Tax(C1)
// where C1 is the projected year's normal pay, C2 adds bonuses and overtime to date, and B1 is tax withheld
// so far. Code S (secondary employment) and no tax code declaration are taxed at a flat 20%.
// PAYE is paid to FRCS by the last day of the month after the pay date.
// FNPF: 8% from the employee, 10% from the employer, temporarily 8% from 1 August 2026 to 31 July 2027
// (2026–2027 National Budget). Rates are in the platform config so admins can follow changes.

export interface PayrollSettings {
  fnpfEmployee: number;
  fnpfEmployer: number;
  /** A temporary employer rate between two dates (by pay date), e.g. 8% from 2026-08-01 to 2027-07-31. */
  fnpfEmployerTemporary: { rate: number; from: string; to: string } | null;
  /** Code S (secondary employment) and no-declaration rate. */
  secondaryRate: number;
}

export const FIJI_PAYROLL_DEFAULTS: PayrollSettings = {
  fnpfEmployee: 8,
  fnpfEmployer: 10,
  fnpfEmployerTemporary: { rate: 8, from: '2026-08-01', to: '2027-07-31' },
  secondaryRate: 20
};

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const pct = (v: unknown, fallback: number) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 50 ? Math.round(n * 100) / 100 : fallback; };

export function cleanFijiPayroll(raw: any): PayrollSettings {
  const r = raw && typeof raw === 'object' ? raw : {};
  const t = r.fnpfEmployerTemporary;
  return {
    fnpfEmployee: pct(r.fnpfEmployee, FIJI_PAYROLL_DEFAULTS.fnpfEmployee),
    fnpfEmployer: pct(r.fnpfEmployer, FIJI_PAYROLL_DEFAULTS.fnpfEmployer),
    fnpfEmployerTemporary: t === null ? null
      : t && isDate(t.from) && isDate(t.to) && t.from <= t.to ? { rate: pct(t.rate, FIJI_PAYROLL_DEFAULTS.fnpfEmployer), from: t.from, to: t.to }
      : FIJI_PAYROLL_DEFAULTS.fnpfEmployerTemporary,
    secondaryRate: pct(r.secondaryRate, FIJI_PAYROLL_DEFAULTS.secondaryRate)
  };
}

/** The employer's FNPF rate on a pay date. */
export const fijiEmployerFnpfRate = (s: PayrollSettings, payDate: string) =>
  s.fnpfEmployerTemporary && payDate >= s.fnpfEmployerTemporary.from && payDate <= s.fnpfEmployerTemporary.to ? s.fnpfEmployerTemporary.rate : s.fnpfEmployer;

// ---------- Income tax tables (FRCS, from the 2024 tax year) ----------

type Band = { upTo: number; rate: number };
export const FIJI_RESIDENT_BANDS: Band[] = [
  { upTo: 30_000, rate: 0 }, { upTo: 50_000, rate: 18 }, { upTo: 270_000, rate: 20 }, { upTo: 300_000, rate: 33 },
  { upTo: 350_000, rate: 34 }, { upTo: 400_000, rate: 35 }, { upTo: 450_000, rate: 36 }, { upTo: 500_000, rate: 37 },
  { upTo: 1_000_000, rate: 38 }, { upTo: Infinity, rate: 39 }
];
export const FIJI_NON_RESIDENT_BANDS: Band[] = [
  { upTo: 270_000, rate: 20 }, { upTo: 300_000, rate: 33 }, { upTo: 350_000, rate: 34 }, { upTo: 400_000, rate: 35 },
  { upTo: 450_000, rate: 36 }, { upTo: 500_000, rate: 37 }, { upTo: 1_000_000, rate: 38 }, { upTo: Infinity, rate: 39 }
];

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Income tax on a year's chargeable income. */
export function fijiAnnualTax(income: number, residency: 'resident' | 'non_resident' = 'resident') {
  let tax = 0, from = 0;
  for (const b of residency === 'non_resident' ? FIJI_NON_RESIDENT_BANDS : FIJI_RESIDENT_BANDS) {
    if (income <= from) break;
    tax += (Math.min(income, b.upTo) - from) * b.rate / 100;
    from = b.upTo;
  }
  return round2(tax);
}

export interface PayeInput { taxCode: string; residency: 'resident' | 'non_resident'; frequency: PayFrequency; payDate: string; normalPay: number; extraPay: number }

/**
 * PAYE for one pay (Regulation 6 for code P; a flat rate for S and no declaration).
 * `ytd` is pay and tax in earlier pay periods this year.
 */
export function fijiPaye(p: PayeInput, ytd: { normal: number; extra: number; paye: number }, settings: PayrollSettings) {
  const gross = p.normalPay + p.extraPay;
  if (p.taxCode !== 'P') return round2(Math.max(0, gross) * settings.secondaryRate / 100);
  const F = PERIODS_PER_YEAR[p.frequency];
  const G = periodNumber(p.payDate, p.frequency);
  const C1 = p.normalPay * (F - G + 1) + ytd.normal;
  const A1 = fijiAnnualTax(C1, p.residency);
  const C2 = C1 + ytd.extra + p.extraPay;
  const tax = (A1 / F) * G - ytd.paye + fijiAnnualTax(C2, p.residency) - fijiAnnualTax(C1, p.residency);
  return Math.max(0, round2(tax));
}

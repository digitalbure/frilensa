import type { CRMData, ExpenseRecord } from '../types';
import { activePack } from './countryPack';
import type { WithholdingSettings, PtDecision, NrwhtDecision } from './packs/fiji/withholding';

// Tax withheld from payments: contractors (provisional tax), non-residents (NRWHT) and what clients withheld from you. The country's own
// rules (rates, thresholds, treaties, the decision functions) are in the country pack; Fiji's are in packs/fiji/withholding.ts. What stays
// here is the bookkeeping: the records, yearly totals and summaries.

export type { WithholdingSettings, PtDecision, NrwhtDecision };
export const DEFAULT_WITHHOLDING: WithholdingSettings = activePack().withholding.defaults;
export const cleanWithholding = (raw: any): WithholdingSettings => activePack().withholding.clean(raw);
export const TAX_TREATIES = activePack().withholding.treaties;
export const countryName = (c: Pick<Contractor, 'country' | 'countryName'>) => activePack().withholding.countryName(c);
export const coeValid = (c: Pick<Contractor, 'coeNumber' | 'coeExpiry'>, date: string) => activePack().withholding.coeValid(c, date);
export const ptFor = (...a: Parameters<typeof import('./packs/fiji/withholding').fijiPtFor>): PtDecision => activePack().withholding.ptFor(...a);
export const ptDueDate = (month: string) => activePack().withholding.ptDueDate(month);
export const nrwhtFor = (...a: Parameters<typeof import('./packs/fiji/withholding').fijiNrwhtFor>): NrwhtDecision => activePack().withholding.nrwhtFor(...a);

/** Someone a business pays for services (crew, freelancers, suppliers of services). */
export interface Contractor {
  id: string;
  businessId: string;
  name: string;
  tin: string;
  email?: string;
  phone?: string;
  vatRegistered: boolean;
  /** There's a written agreement (contract, deal memo, crew agreement). Invoices and LPOs don't count. */
  writtenAgreement: boolean;
  /** Expected total for the year, excluding VAT (FJD). Empty when not known. */
  expectedYearly?: number;
  /** Certificate of exemption from FRCS. */
  coeNumber?: string;
  coeExpiry?: string;
  notes?: string;
  /** Fiji resident (provisional tax) or non-resident (NRWHT). Missing means resident. */
  residency?: 'resident' | 'non_resident';
  /** Non-residents: the country they're resident in for tax (ISO code), or OTHER. */
  country?: string;
  countryName?: string;
  /** Non-residents: a company or other enterprise, or a person working on their own. */
  payeeType?: 'enterprise' | 'individual';
  /** Non-residents: they have a permanent establishment (a fixed place of business) in Fiji. */
  permanentEstablishment?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export const isNonResident = (c: Pick<Contractor, 'residency'>) => c.residency === 'non_resident';

/** The PT details kept on the expense for a contractor payment. */
export interface ContractorPayment {
  contractorId: string;
  contractorName: string;
  tin: string;
  /** What the contractor charged, including VAT. */
  gross: number;
  vat: number;
  /** What PT is worked out on: the gross less VAT. */
  base: number;
  rate: number;
  /** Earlier payments this year that weren't withheld, caught up in this payment. */
  catchUpBase?: number;
  withheld: number;
  /** Paid to the contractor: gross less PT. */
  net: number;
  applied: boolean;
  /** Not withheld only because the yearly total hadn't reached the threshold yet. */
  underThreshold?: boolean;
  reason: string;
  /** The user changed what the rules worked out. */
  override?: boolean;
  overrideReason?: string;
  coeNumber?: string;
  /** Withholding certificate number (one per deduction). */
  certificateNo: string;
  invoiceRef?: string;
  /** 'nrwht' for a payment to a non-resident; missing means provisional tax. */
  kind?: 'pt' | 'nrwht';
  /** NRWHT: the invoice in its own currency and the rate used to convert it to FJD. */
  currency?: string;
  foreignAmount?: number;
  exchangeRate?: number;
  /** NRWHT: gross-up (you bear the tax and they get the full invoice) or net-off (the tax comes off the invoice). */
  method?: 'gross_up' | 'net_off';
  country?: string;
  /** NRWHT: reverse-charge VAT on the imported service, for VAT-registered businesses. */
  vatReverseCharge?: number;
  /** NRWHT: paid to FRCS (at tax clearance). */
  paidToFrcs?: { date: string; reference?: string };
}

export const isNrwht = (cp: Pick<ContractorPayment, 'kind'>) => cp.kind === 'nrwht';

/** PT paid to FRCS for a month. */
export interface PtRemittance {
  id: string;
  businessId: string;
  /** YYYY-MM the tax was withheld in. */
  month: string;
  amount: number;
  date: string;
  reference?: string;
  accountId?: string;
  updatedAt?: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
export const contractorPaymentsOf = (data: Pick<CRMData, 'expenses'>, businessId?: string) =>
  (data.expenses || []).filter((e): e is ExpenseRecord & { contractorPayment: ContractorPayment } =>
    !!e?.contractorPayment && (!businessId || (e.businessId || '') === businessId));

export function earlierThisYear(data: Pick<CRMData, 'expenses'>, contractorId: string, date: string, exceptExpenseId?: string) {
  const year = date.slice(0, 4);
  const list = contractorPaymentsOf(data).filter(e => !isNrwht(e.contractorPayment) && e.contractorPayment.contractorId === contractorId && e.id !== exceptExpenseId && e.date.slice(0, 4) === year && e.date <= date);
  return {
    base: round2(list.reduce((s, e) => s + e.contractorPayment.base, 0)),
    /** Paid without PT although PT would have applied had the yearly total been known. */
    notWithheldBase: round2(Math.max(0,
      list.filter(e => e.contractorPayment.underThreshold && !e.contractorPayment.applied).reduce((s, e) => s + e.contractorPayment.base, 0)
      - list.reduce((s, e) => s + (e.contractorPayment.catchUpBase || 0), 0))),
    count: list.length
  };
}

/** The next withholding certificate number for a business in a year: WHT-YYYY-0001. */
export function nextCertificateNo(data: Pick<CRMData, 'expenses'>, businessId: string, year: string) {
  const prefix = `WHT-${year}-`;
  const max = contractorPaymentsOf(data, businessId)
    .map(e => e.contractorPayment.certificateNo)
    .filter(n => n?.startsWith(prefix))
    .reduce((m, n) => Math.max(m, Number(n.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

export interface PtSummaryRow { contractorId: string; name: string; tin: string; coeNumber: string; gross: number; base: number; withheld: number; payments: number }
export interface PtSummary { month: string; due: string; rows: PtSummaryRow[]; gross: number; withheld: number; remitted: number; remittances: PtRemittance[] }

/** The monthly PT summary: every contractor paid in the month (exempt ones too), with gross, COE and PT. */
export function ptMonthSummary(data: Pick<CRMData, 'expenses'> & { ptRemittances?: PtRemittance[] }, businessId: string, month: string): PtSummary {
  const byId = new Map<string, PtSummaryRow>();
  for (const e of contractorPaymentsOf(data, businessId)) {
    if (e.date.slice(0, 7) !== month || isNrwht(e.contractorPayment)) continue;
    const cp = e.contractorPayment;
    const row = byId.get(cp.contractorId) || { contractorId: cp.contractorId, name: cp.contractorName, tin: cp.tin, coeNumber: '', gross: 0, base: 0, withheld: 0, payments: 0 };
    row.gross = round2(row.gross + cp.gross);
    row.base = round2(row.base + cp.base);
    row.withheld = round2(row.withheld + cp.withheld);
    row.payments += 1;
    if (cp.coeNumber) row.coeNumber = cp.coeNumber;
    byId.set(cp.contractorId, row);
  }
  const rows = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  const remittances = (data.ptRemittances || []).filter(r => r.businessId === businessId && r.month === month);
  return {
    month, due: ptDueDate(month), rows, remittances,
    gross: round2(rows.reduce((s, r) => s + r.gross, 0)),
    withheld: round2(rows.reduce((s, r) => s + r.withheld, 0)),
    remitted: round2(remittances.reduce((s, r) => s + r.amount, 0))
  };
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The monthly summary as CSV, ready to copy into the FRCS return. */
export function ptSummaryCsv(s: PtSummary) {
  const lines = [['Contractor', 'TIN', 'COE number', 'Gross paid (incl. VAT)', 'Gross excl. VAT', 'PT withheld', 'Payments'].map(csvCell).join(',')];
  for (const r of s.rows) lines.push([r.name, r.tin, r.coeNumber, r.gross.toFixed(2), r.base.toFixed(2), r.withheld.toFixed(2), r.payments].map(csvCell).join(','));
  lines.push(['Total', '', '', s.gross.toFixed(2), '', s.withheld.toFixed(2), ''].map(csvCell).join(','));
  return lines.join('\n');
}

/** A contractor's year: for the annual certificate (due to them by the end of February). */
export function contractorYear(data: Pick<CRMData, 'expenses'>, contractorId: string, year: string) {
  const list = contractorPaymentsOf(data).filter(e => e.contractorPayment.contractorId === contractorId && e.date.slice(0, 4) === year).sort((a, b) => a.date.localeCompare(b.date));
  return {
    payments: list,
    gross: round2(list.reduce((s, e) => s + e.contractorPayment.gross, 0)),
    base: round2(list.reduce((s, e) => s + e.contractorPayment.base, 0)),
    withheld: round2(list.reduce((s, e) => s + e.contractorPayment.withheld, 0))
  };
}

// ---------- Non-resident withholding tax ----------

/** NRWHT withheld but not yet paid to FRCS (it's paid when you apply for tax clearance to send the money). */
export function nrwhtUnpaid(data: Pick<CRMData, 'expenses'>, businessId: string) {
  const list = contractorPaymentsOf(data, businessId).filter(e => isNrwht(e.contractorPayment) && e.contractorPayment.withheld > 0 && !e.contractorPayment.paidToFrcs).sort((a, b) => a.date.localeCompare(b.date));
  return { payments: list, total: round2(list.reduce((s, e) => s + e.contractorPayment.withheld, 0)) };
}

// ---------- The other side: tax a client withheld from you ----------

/** PT a client deducted from a payment to you, kept on the invoice. It counts towards your income tax. */
export interface WithheldFromYou {
  amount: number;
  rate: number;
  date: string;
  certificateReceived: boolean;
  certificateNo?: string;
}

/** PT clients withheld from you in a year, with how many certificates you still need. */
export function withheldFromYou(data: Pick<CRMData, 'documents' | 'clients'>, year: string, businessId?: string) {
  const list = (data.documents || []).filter(d => d?.withholdingTax && d.withholdingTax.amount > 0 && String(d.withholdingTax.date || d.paymentDate || '').slice(0, 4) === year && (!businessId || d.businessId === businessId));
  const rows = list.map(d => ({
    docId: d.id, number: d.documentNumber,
    client: (data.clients || []).find(c => c.id === d.clientId)?.name || '',
    date: d.withholdingTax!.date, amount: d.withholdingTax!.amount,
    certificateReceived: !!d.withholdingTax!.certificateReceived, certificateNo: d.withholdingTax!.certificateNo || ''
  })).sort((a, b) => a.date.localeCompare(b.date));
  return { rows, total: round2(rows.reduce((s, r) => s + r.amount, 0)), missing: rows.filter(r => !r.certificateReceived).length };
}

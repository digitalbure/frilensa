import { lineVat } from './vatTreatment';
import type { CRMData, CRMDocument, ExpenseRecord, Business } from '../types';
import { receivedIncome, getDocumentHomeValues } from './currencies';
import { paymentsOf } from './documentPayments';
import { claimableOf, claimableVatOf, isOwnerLine } from './expenseUse';
import { lineTotals } from './invoiceTotals';
import { computeVatReturn, type VatBasis } from './vatReturn';
import { buildJournal, balances } from './journal';
import { agedReceivables } from './reports';
import { PACK_CURRENCY, PACK_VAT_RATE } from './countryPack';

// The figures service. Every headline number in the app (Home, Profit and loss, Ledger, VAT return,
// Reports) comes from here, so two screens that say the same thing always show the same amount.
//
// A Figure is a number plus what it is: its basis (cash received, invoiced, ledger, VAT return, journal),
// its period and currency, and the records it is made of. `records` always add up to `value`, so tapping a
// number can list exactly what is behind it. This file adds nothing to the bookkeeping rules: it wraps the
// calculations that already exist (receivedIncome, computeVatReturn, the journal) and the P&L's own rules,
// moved here so they are written once.

const r2 = (n: number) => Math.round(n * 100) / 100;
const day = (s?: string) => (s || '').slice(0, 10);
const inRange = (d: string, from: string, to: string) => d >= from && d <= to;

// ---------- Periods ----------

export type PeriodKind = 'fytd' | 'this_month' | 'last_month' | 'quarter' | 'all' | 'custom';
export interface Period { kind: PeriodKind; from: string; to: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** "1 Jan", or "1 Jan 2025" when `withYear`. */
export function shortDay(isoDay: string, withYear = false): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  if (!y || !m || !d) return isoDay;
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

/** "1 Jan to 12 Dec 2026", or with both years when it spans two. */
export function periodLabel(p: { from: string; to: string }): string {
  if (!p.from) return `up to ${shortDay(p.to, true)}`;
  const same = p.from.slice(0, 4) === p.to.slice(0, 4);
  return `${shortDay(p.from, !same)} to ${shortDay(p.to, true)}`;
}

/** The day the business's financial year starts, for the year that contains `today`. Calendar year when none is set. */
export function financialYearStart(business: Pick<Business, 'financialYearStartMonth'> | undefined, today: string): string {
  const month = business?.financialYearStartMonth && business.financialYearStartMonth >= 1 && business.financialYearStartMonth <= 12 ? business.financialYearStartMonth : 1;
  const [y, m] = today.split('-').map(Number);
  return iso(m >= month ? y : y - 1, month, 1);
}

/** The period for a choice on a screen. The default everywhere is the business's financial year to date. */
export function periodFor(kind: PeriodKind, business: Pick<Business, 'financialYearStartMonth'> | undefined, today: string, custom?: { from: string; to: string }): Period {
  const [y, m] = today.split('-').map(Number);
  if (kind === 'custom' && custom) return { kind, ...custom };
  if (kind === 'all') return { kind, from: '', to: today };
  if (kind === 'this_month') return { kind, from: iso(y, m, 1), to: today };
  if (kind === 'last_month') { const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1; return { kind, from: iso(py, pm, 1), to: iso(py, pm, lastDay(py, pm)) }; }
  if (kind === 'quarter') { const qm = Math.floor((m - 1) / 3) * 3 + 1; return { kind, from: iso(y, qm, 1), to: today }; }
  return { kind: 'fytd', from: financialYearStart(business, today), to: today };
}

// ---------- The shape of a figure ----------

export type Basis = 'received' | 'invoiced' | 'owed' | 'profit_cash' | 'ledger' | 'vat_return_invoice' | 'vat_return_payments' | 'journal';

export const BASIS_LABEL: Record<Basis, string> = {
  received: 'Received, cash basis',
  invoiced: 'Invoiced, accrual basis',
  owed: 'Still owed',
  profit_cash: 'Cash basis',
  ledger: 'Ledger entries',
  vat_return_invoice: 'VAT return, invoice basis',
  vat_return_payments: 'VAT return, payments basis',
  journal: 'Accounts (journal)'
};

export interface ForeignInfo {
  amount: number;
  currency: string;
  rate: number;
  /** 'saved': recorded with the payment. 'estimated': worked out from the business's rate or the built-in table. */
  rateSource: 'saved' | 'estimated';
}

export interface FigureRecord {
  kind: 'payment' | 'receipt' | 'invoice' | 'expense' | 'ledger' | 'vat' | 'journal' | 'balance';
  id: string;
  /** The invoice or expense this belongs to, so the app can open it. */
  docId?: string;
  date: string;
  label: string;
  party?: string;
  /** In the home currency, with its sign as it counts toward the figure. */
  amount: number;
  foreign?: ForeignInfo;
}

export interface Figure {
  key: string;
  label: string;
  value: number;
  currency: string;
  basis: Basis;
  period: { from: string; to: string };
  /** "Received, cash basis · 1 Jan to 12 Dec 2026 · FJD" */
  caption: string;
  records: FigureRecord[];
  /** Records whose exchange rate was never saved. They are estimates and are listed in Needs review. */
  estimated: FigureRecord[];
}

export interface Ctx {
  data: CRMData;
  /** The business the screen is on. Omit for all businesses. */
  businessId?: string | null;
  period: { from: string; to: string };
  /** Today, YYYY-MM-DD (passed in so tests and "as at" figures are repeatable). */
  today: string;
}

const homeOf = (data: CRMData) => (data.userProfile?.defaultCurrency || PACK_CURRENCY).trim().toUpperCase();
const businessOf = (c: Ctx) => c.data.businesses.find(b => b.id === c.businessId);
const ratesOf = (c: Ctx) => businessOf(c)?.customExchangeRates;
const partyOf = (data: CRMData, doc?: CRMDocument) => data.clients.find(x => x.id === doc?.clientId)?.name || '';

function make(c: Ctx, key: string, label: string, basis: Basis, records: FigureRecord[], opts: { value?: number; asAt?: boolean } = {}): Figure {
  const currency = homeOf(c.data);
  const value = opts.value ?? r2(records.reduce((s, r) => s + r.amount, 0));
  const when = opts.asAt ? `as at ${shortDay(c.today, true)}` : periodLabel(c.period);
  return {
    key, label, value, currency, basis, period: c.period,
    caption: `${BASIS_LABEL[basis]} · ${when} · ${currency}`,
    records,
    estimated: records.filter(r => r.foreign?.rateSource === 'estimated')
  };
}

const foreignOf = (l: { isForeign: boolean; foreignAmount: number; currency: string; effectiveRate: number; rateSource: string }): ForeignInfo | undefined =>
  l.isForeign ? { amount: l.foreignAmount, currency: l.currency, rate: l.effectiveRate, rateSource: l.rateSource === 'saved' ? 'saved' : 'estimated' } : undefined;

// ---------- Money received, invoiced, owed (Home) ----------

/** Money received in the period, each payment once (receipts are evidence of a payment, never extra money). */
export function collected(c: Ctx): Figure {
  const home = homeOf(c.data);
  const lines = receivedIncome(c.data.documents, c.data.transactions, {
    businessId: c.businessId || undefined, baseCurrency: home, customExchangeRates: ratesOf(c), from: c.period.from || undefined, to: c.period.to
  });
  const docs = new Map(c.data.documents.map(d => [d.id, d]));
  const records: FigureRecord[] = lines.map(l => {
    const d = docs.get(l.docId);
    return {
      kind: l.kind, id: l.paymentId ? `${l.docId}:${l.paymentId}` : l.docId, docId: l.docId, date: l.date,
      label: `${l.kind === 'receipt' ? 'Receipt' : 'Payment'} · ${d?.documentNumber || ''}`.trim(), party: partyOf(c.data, d),
      amount: r2(l.homeAmount), foreign: foreignOf(l)
    };
  });
  return make(c, 'collected', 'Collected', 'received', records);
}

/** Invoices issued in the period (not drafts or cancelled), at their home-currency value. */
export function invoiced(c: Ctx): Figure {
  const home = homeOf(c.data);
  const records: FigureRecord[] = [];
  for (const d of c.data.documents) {
    if (d.type !== 'invoice' || d.status === 'draft' || d.status === 'cancelled') continue;
    if (c.businessId && d.businessId !== c.businessId) continue;
    const date = day(d.issueDate);
    if (c.period.from && date < c.period.from) continue;
    if (date > c.period.to) continue;
    const conv = getDocumentHomeValues(d, home, ratesOf(c), c.data.transactions);
    records.push({
      kind: 'invoice', id: d.id, docId: d.id, date, label: `Invoice · ${d.documentNumber}`, party: partyOf(c.data, d), amount: r2(conv.homeTotal),
      foreign: conv.isForeign ? { amount: conv.foreignTotal, currency: conv.currency, rate: conv.effectiveRate, rateSource: conv.rateSource === 'saved' ? 'saved' : 'estimated' } : undefined
    });
  }
  return make(c, 'invoiced', 'Invoiced', 'invoiced', records);
}

/** What clients still owe on sent and part-paid invoices, as at today. A draft is not owed. */
export function outstanding(c: Ctx): Figure {
  const home = homeOf(c.data);
  const records: FigureRecord[] = [];
  for (const d of c.data.documents) {
    if (d.type !== 'invoice' || (d.status !== 'sent' && d.status !== 'partial')) continue;
    if (c.businessId && d.businessId !== c.businessId) continue;
    const total = Number(d.total) || 0;
    if (total <= 0) continue;
    const paid = Math.min(total, paymentsOf(d).reduce((s, p) => s + p.amount, 0));
    const conv = getDocumentHomeValues(d, home, ratesOf(c), c.data.transactions);
    const owed = r2(conv.homeTotal * ((total - paid) / total));
    if (owed <= 0) continue;
    records.push({
      kind: 'invoice', id: d.id, docId: d.id, date: day(d.dueDate || d.issueDate), label: `Invoice · ${d.documentNumber}${paid > 0 ? ` (part paid)` : ''}`, party: partyOf(c.data, d), amount: owed,
      foreign: conv.isForeign ? { amount: r2(total - paid), currency: conv.currency, rate: conv.effectiveRate, rateSource: conv.rateSource === 'saved' ? 'saved' : 'estimated' } : undefined
    });
  }
  return make(c, 'outstanding', 'Outstanding', 'owed', records, { asAt: true });
}

// ---------- Profit and loss (cash basis) ----------

/** Every cost: the expenses, plus money-out ledger lines that aren't already an expense. Owner lines are not costs. */
export function expenseRecords(data: CRMData, businessId?: string | null): ExpenseRecord[] {
  const list: ExpenseRecord[] = [];
  const seen = new Set<string>();
  const vatRate = data.userProfile?.defaultVatRate ?? PACK_VAT_RATE;
  for (const e of data.expenses || []) {
    if (e.bill?.voided) { seen.add(e.id); continue; }
    if (!businessId || e.businessId === businessId || !e.businessId) { list.push(e); seen.add(e.id); }
  }
  for (const tx of data.transactions || []) {
    // Bill payments belong to their bill, which is already counted.
    if (tx.amount < 0 && !seen.has(tx.id) && !tx.expenseId && !isOwnerLine(tx)) {
      if (!businessId || tx.businessId === businessId || !tx.businessId) {
        const cost = Math.abs(tx.amount);
        list.push({
          id: tx.id, date: tx.date, vendor: tx.vendor || tx.description.split(' - ')[0] || tx.description, description: tx.description, amount: cost,
          category: tx.category || 'Other Expense', paymentMethod: tx.paymentMethod || tx.bankName || 'Cash',
          vatAmount: tx.vatAmount !== undefined ? tx.vatAmount : (cost - (cost / (1 + vatRate / 100))),
          isTaxDeductible: tx.isTaxDeductible !== false, isVatClaimable: tx.isVatClaimable !== false,
          receiptImage: tx.receiptImage, receiptFileName: tx.receiptFileName, notes: tx.notes, businessId: tx.businessId, projectId: tx.projectId, clientId: tx.clientId
        } as ExpenseRecord);
        seen.add(tx.id);
      }
    }
  }
  return list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

/** The income side of the P&L: payments received less costs passed on to clients, plus money-in ledger lines with no invoice. */
function incomeParts(c: Ctx) {
  const home = homeOf(c.data);
  const docs = new Map(c.data.documents.map(d => [d.id, d]));
  const received = receivedIncome(c.data.documents, c.data.transactions, { businessId: c.businessId || undefined, baseCurrency: home, customExchangeRates: ratesOf(c) });
  const paidDocIds = new Set<string>(), settledDocIds = new Set<string>();
  const records: FigureRecord[] = [];
  let outputVat = 0, reimbursed = 0;
  for (const l of received) {
    paidDocIds.add(l.docId);
    if (l.settles) settledDocIds.add(l.docId);
    if (!inRange(l.date, c.period.from || '0000-00-00', c.period.to)) continue;
    const d = docs.get(l.docId)!;
    const recovered = d.total > 0 ? lineTotals(d.items || []).recoveredCost * (l.homeAmount / d.total) : 0;
    records.push({
      kind: l.kind, id: l.paymentId ? `${l.docId}:${l.paymentId}` : l.docId, docId: l.docId, date: l.date,
      label: `${l.kind === 'receipt' ? 'Receipt' : 'Payment'} · ${d.documentNumber}${recovered > 0 ? ' (less costs passed on)' : ''}`, party: partyOf(c.data, d),
      amount: r2(l.homeAmount - recovered), foreign: foreignOf(l)
    });
    outputVat += l.vatHome;
    reimbursed += recovered;
  }
  for (const tx of c.data.transactions || []) {
    if (tx.amount > 0 && !isOwnerLine(tx) && (!c.businessId || tx.businessId === c.businessId)) {
      const linked = tx.documentId && tx.documentId.split(',').some(id => paidDocIds.has(id.trim()));
      if (!linked && inRange(day(tx.date), c.period.from || '0000-00-00', c.period.to)) {
        records.push({ kind: 'ledger', id: tx.id, date: day(tx.date), label: `Ledger · ${tx.description}`, amount: r2(tx.netReceived ?? tx.amount) });
        if (lineVat(tx)) outputVat += lineVat(tx);
      }
    }
  }
  return { records, outputVat: r2(outputVat), reimbursed: r2(reimbursed), settledDocIds };
}

/** Costs clients paid back in the period (left out of income and of expenses). */
export function reimbursedCosts(c: Ctx): number { return incomeParts(c).reimbursed; }

/** Income for the period on the cash basis, before costs. */
export function income(c: Ctx): Figure {
  return make(c, 'income', 'Income', 'profit_cash', incomeParts(c).records);
}

/** Costs for the period: what the business can claim, less costs the client has paid back. */
export function expenses(c: Ctx): Figure {
  const { settledDocIds } = incomeParts(c);
  const records: FigureRecord[] = [];
  for (const e of expenseRecords(c.data, c.businessId)) {
    if (!inRange(day(e.date), c.period.from || '0000-00-00', c.period.to)) continue;
    const recovered = e.billedDocumentId && settledDocIds.has(e.billedDocumentId) ? e.amount : 0;
    records.push({ kind: 'expense', id: e.id, docId: e.id, date: day(e.date), label: `${e.vendor || e.description || 'Expense'} · ${e.category}`, amount: r2(claimableOf(e) - recovered) });
  }
  return make(c, 'expenses', 'Expenses', 'profit_cash', records);
}

/** Income less expenses, on the cash basis. Its records are the income lines then the expenses (as negatives). */
export function profit(c: Ctx): Figure {
  const inc = income(c), exp = expenses(c);
  const records = [...inc.records, ...exp.records.map(r => ({ ...r, amount: -r.amount }))];
  return make(c, 'profit', 'Net profit', 'profit_cash', records);
}

/** VAT charged on money received (output) and VAT claimable on costs (input), cash basis, for the P&L. */
export function pnlVat(c: Ctx) {
  const out = incomeParts(c).outputVat;
  let input = 0;
  for (const e of expenseRecords(c.data, c.businessId)) if (inRange(day(e.date), c.period.from || '0000-00-00', c.period.to) && e.isVatClaimable !== false) input += claimableVatOf(e);
  return { outputVat: out, inputVat: r2(input), net: r2(out - input) };
}

// ---------- Ledger ----------

export interface LedgerTotals { moneyIn: Figure; moneyOut: Figure; net: Figure; vat: Figure }

/** Ledger entries in the period. Owner entries (drawings, money put in) only move balances, so they are not here. */
export function ledgerTotals(c: Ctx): LedgerTotals {
  const inP = (t: { date: string; businessId?: string }) => inRange(day(t.date), c.period.from || '0000-00-00', c.period.to) && (!c.businessId || !t.businessId || t.businessId === c.businessId);
  const rec = (t: any, sign = 1): FigureRecord => ({ kind: 'ledger', id: t.id, date: day(t.date), label: t.description || 'Ledger entry', amount: r2(sign * Math.abs(t.amount)) });
  const txs = (c.data.transactions || []).filter(t => inP(t) && !isOwnerLine(t));
  const moneyIn = txs.filter(t => t.amount > 0).map(t => rec(t, 1));
  const moneyOut = txs.filter(t => t.amount < 0).map(t => rec(t, 1));
  // VAT as the journal reads it: VAT on money in is owed; VAT on money out counts only when it is marked claimable.
  const vatRecords: FigureRecord[] = [];
  for (const t of txs) {
    const v = lineVat(t) > 0 && (t.amount > 0 || t.isVatClaimable === true) ? Math.min(Math.abs(t.amount), lineVat(t)) : 0;
    if (v > 0) vatRecords.push({ kind: 'ledger', id: t.id, date: day(t.date), label: `${t.amount > 0 ? 'VAT charged' : 'VAT claimable'} · ${t.description || ''}`.trim(), amount: t.amount > 0 ? v : -v });
  }
  const mi = make(c, 'ledger_in', 'Money in', 'ledger', moneyIn);
  const mo = make(c, 'ledger_out', 'Money out', 'ledger', moneyOut);
  const net = make(c, 'ledger_net', 'Net', 'ledger', [...moneyIn, ...moneyOut.map(r => ({ ...r, amount: -r.amount }))]);
  const vat = make(c, 'ledger_vat', 'VAT in the ledger', 'ledger', vatRecords);
  return { moneyIn: mi, moneyOut: mo, net, vat };
}

// ---------- VAT return ----------

/** Net VAT payable (negative: refund due) from the VAT return, on the chosen basis. */
export function vatReturnNet(c: Ctx, basis: VatBasis): Figure {
  const r = computeVatReturn(c.data, { from: c.period.from, to: c.period.to, basis, businessId: c.businessId || undefined });
  const records: FigureRecord[] = r.lines.map(l => ({
    kind: 'vat', id: `${l.kind}:${l.id}:${l.date}`, docId: l.kind === 'purchase' ? undefined : l.id, date: l.date, label: `${l.kind === 'purchase' ? 'Input VAT' : l.kind === 'credit_note' ? 'Credit note' : 'Output VAT'} · ${l.reference}`, party: l.party,
    amount: l.kind === 'sale' ? l.vat : -l.vat
  }));
  return make(c, `vat_${basis}`, 'Net VAT', basis === 'invoice' ? 'vat_return_invoice' : 'vat_return_payments', records, { value: r.netVat });
}

export interface VatComparison {
  ledger: Figure; returnPayments: Figure; returnInvoice: Figure;
  /** The ledger and the payments-basis return are both "money as it moved", so they should match. True/false for that pair only. */
  agrees: boolean;
  /** Why they differ, in words, when they do. */
  note: string;
}

/**
 * The ledger's VAT and the VAT return's Net VAT side by side. They only have to equal each other when they are
 * on the same basis and period: the ledger and the payments-basis return are both money as it moved. The
 * invoice-basis return is a different basis and is shown for reference, never forced to match.
 */
export function vatComparison(c: Ctx): VatComparison {
  const ledger = ledgerTotals(c).vat;
  const returnPayments = vatReturnNet(c, 'payments');
  const returnInvoice = vatReturnNet(c, 'invoice');
  const agrees = Math.abs(ledger.value - returnPayments.value) < 0.01;
  return {
    ledger, returnPayments, returnInvoice, agrees,
    note: agrees
      ? ''
      : `The ledger (${ledger.value.toFixed(2)}) and the VAT return on the payments basis (${returnPayments.value.toFixed(2)}) differ by ${Math.abs(ledger.value - returnPayments.value).toFixed(2)}. Usually a payment has no ledger line, a line has no VAT choice, or sales were taken without an invoice. The invoice-basis return (${returnInvoice.value.toFixed(2)}) is a different basis.`
  };
}

// ---------- Reports (the journal) ----------

export interface JournalFigures { revenue: Figure; costs: Figure; profit: Figure; receivables: Figure; cash: Figure; vatBalance: Figure }

/** The journal's own figures: what the accountant reports are built from. Accrual: sales count when invoiced. */
export function journalFigures(c: Ctx): JournalFigures {
  const j = buildJournal(c.data, { businessId: c.businessId || null });
  const from = c.period.from || '0000-00-00';
  const inc = balances(j, from === '0000-00-00' ? undefined : from, c.period.to);
  const recs = (type: 'income' | 'expense'): FigureRecord[] => {
    const out: FigureRecord[] = [];
    for (const e of j.entries) {
      if (e.date < from || e.date > c.period.to) continue;
      for (const l of e.lines) {
        const a = j.accounts.get(l.account);
        if (a?.type !== type) continue;
        const amt = type === 'income' ? l.credit - l.debit : l.debit - l.credit;
        if (Math.abs(amt) >= 0.005) out.push({ kind: 'journal', id: `${e.id}:${l.account}`, docId: e.source.kind === 'invoice' || e.source.kind === 'receipt' ? e.source.id : undefined, date: e.date, label: `${a.name} · ${e.description}`, amount: r2(amt) });
      }
    }
    return out;
  };
  void inc;
  const revenue = make(c, 'journal_revenue', 'Revenue', 'journal', recs('income'));
  const costs = make(c, 'journal_costs', 'Costs', 'journal', recs('expense'));
  const profitFig = make(c, 'journal_profit', 'Profit', 'journal', [...revenue.records, ...costs.records.map(r => ({ ...r, amount: -r.amount }))]);

  const ar = agedReceivables(c.data, j, c.period.to);
  const receivables = make(c, 'journal_receivables', 'Owed to you', 'journal', ar.invoices.map(i => ({ kind: 'balance' as const, id: i.docId, docId: i.docId, date: i.due, label: `Invoice · ${i.number}`, party: i.client, amount: i.owing })), { asAt: true });

  const bal = balances(j, undefined, c.period.to);
  const cashRecords: FigureRecord[] = [];
  for (const [code, x] of bal) if (code.startsWith('cash:') && Math.abs(x.balance) >= 0.005) cashRecords.push({ kind: 'balance', id: code, date: c.period.to, label: j.accounts.get(code)?.name || code, amount: r2(x.balance) });
  const cash = make(c, 'journal_cash', 'In your accounts', 'journal', cashRecords, { asAt: true });
  const vb = bal.get('vat');
  const vatBalance = make(c, 'journal_vat', 'VAT owed (journal)', 'journal', vb ? [{ kind: 'balance', id: 'vat', date: c.period.to, label: 'VAT account', amount: r2(-vb.balance) }] : [], { asAt: true });
  return { revenue, costs, profit: profitFig, receivables, cash, vatBalance };
}

// ---------- Foreign amounts and rates ----------

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "AUD 5,500.00 (FJD 8,592.40 at 1.5622)", or "… at an estimated rate of 1.5622" when the rate was never saved. */
export function foreignText(f: ForeignInfo, homeAmount: number, home: string): string {
  const rate = f.rate.toFixed(4);
  return `${f.currency} ${money(f.amount)} (${home} ${money(homeAmount)} ${f.rateSource === 'saved' ? `at ${rate}` : `at an estimated rate of ${rate}`})`;
}

/** Records in any figure whose rate was never saved, de-duplicated by record id: the list for Needs review. */
export function estimatedRateRecords(figures: Figure[]): FigureRecord[] {
  const seen = new Map<string, FigureRecord>();
  for (const f of figures) for (const r of f.estimated) seen.set(r.id, r);
  return [...seen.values()];
}

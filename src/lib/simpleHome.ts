// The three answers Home gives in Simple mode: who owes me, what I owe FRCS, and what came in and went out
// this month. Pure functions over the workspace, for the active business.
import type { CRMData } from '../types';
import { balanceDueOf } from './documentPayments';
import { computeVatReturn, vatPeriod } from './vatReturn';
import { PACK_CURRENCY } from './countryPack';

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface OwedLine { currency: string; amount: number; count: number }

/** Open invoices of the business, added up in each invoice's own currency (nothing is converted). */
export function whoOwesMe(data: CRMData, businessId: string): { lines: OwedLine[]; invoices: number; overdue: number; today?: string } {
  const by = new Map<string, OwedLine>();
  let invoices = 0;
  for (const d of data.documents) {
    if (d.businessId !== businessId || d.type !== 'invoice' || d.status === 'draft' || d.status === 'cancelled') continue;
    const due = balanceDueOf(d as any);
    if (due <= 0) continue;
    const cur = d.currency || data.userProfile?.defaultCurrency || PACK_CURRENCY;
    const line = by.get(cur) || { currency: cur, amount: 0, count: 0 };
    line.amount = r2(line.amount + due); line.count += 1;
    by.set(cur, line);
    invoices += 1;
  }
  return { lines: [...by.values()].sort((a, b) => b.amount - a.amount), invoices, overdue: 0 };
}

/** VAT owed to FRCS for the current quarter, on the same figures as the VAT return. Null when VAT is off. */
export function taxOwed(data: CRMData, businessId: string, today: string) {
  if (data.userProfile?.enableTax === false) return null;
  const period = vatPeriod('this_quarter', today);
  const r = computeVatReturn(data, { ...period, basis: 'invoice', businessId });
  return { period, amount: r2(r.netVat), refund: r.netVat < 0, currency: r.currency };
}

/** Money in and out this month from the money records of the business (the Ledger, in plain words). Owner money in or out is left out. */
export function monthInOut(data: CRMData, businessId: string, today: string): { moneyIn: number; moneyOut: number; month: string } {
  const month = today.slice(0, 7);
  let moneyIn = 0, moneyOut = 0;
  for (const t of data.transactions || []) {
    if ((t.businessId && t.businessId !== businessId) || !t.date.startsWith(month) || t.ownerEntry || t.transferId) continue;
    if (t.amount >= 0) moneyIn += t.amount; else moneyOut += -t.amount;
  }
  return { moneyIn: r2(moneyIn), moneyOut: r2(moneyOut), month };
}

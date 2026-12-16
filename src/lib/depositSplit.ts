import type { CRMData } from '../types';
import { balanceDueOf, round2, TOLERANCE, withPaymentTotals } from './documentPayments';
import { recordPayment } from './payments';
import { PACK_CURRENCY } from './countryPack';

// One bank deposit that paid several invoices (some possibly in a foreign currency). The FJD that reached the account
// is shared out by the invoices' amounts at the bank's ACTUAL rate: home-currency invoices count at face value, and what
// is left of the deposit is divided over the foreign invoices in proportion to their foreign amounts. Each invoice gets its
// own payment and its own Ledger line (so each links one to one); the rounding difference goes on the last foreign invoice.

export interface DepositItem { documentId: string; /** What this invoice received, in its own currency (up to its balance). */ amount: number }
export interface DepositInput {
  /** What actually reached the account, in the home currency, after any bank fee. */
  receivedHome: number;
  date: string;
  method: string;
  reference?: string;
  accountId?: string;
  items: DepositItem[];
}
export interface DepositPart { documentId: string; number: string; currency: string; amount: number; home: number; rate: number }
export interface DepositPlan { parts: DepositPart[]; rate: number | null; foreignCurrency: string | null; error?: string }

export function planDeposit(data: CRMData, input: DepositInput): DepositPlan {
  const fail = (error: string): DepositPlan => ({ parts: [], rate: null, foreignCurrency: null, error });
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const received = round2(Number(input.receivedHome));
  if (!Number.isFinite(received) || received <= 0) return fail('Enter what reached the account.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date || '')) return fail('Pick the date of the deposit.');
  if (!Array.isArray(input.items) || input.items.length < 2) return fail('Pick at least two invoices.');
  const seen = new Set<string>();
  const rows: { doc: any; amount: number; cur: string }[] = [];
  for (const it of input.items) {
    const doc = data.documents.find(d => d.id === it.documentId);
    if (!doc || doc.type !== 'invoice') return fail('Only invoices can be paid.');
    if (seen.has(doc.id)) return fail(`${doc.documentNumber} is picked twice.`);
    seen.add(doc.id);
    if (doc.status === 'draft' || doc.status === 'cancelled') return fail(`${doc.documentNumber} is a ${doc.status}; it can't be paid.`);
    const amount = round2(Number(it.amount));
    if (!Number.isFinite(amount) || amount <= 0) return fail(`Enter an amount for ${doc.documentNumber}.`);
    const balance = balanceDueOf(withPaymentTotals(doc));
    if (amount > balance + TOLERANCE) return fail(`${doc.documentNumber}: that is more than its balance (${balance.toFixed(2)}).`);
    rows.push({ doc, amount, cur: doc.currency || home });
  }
  if (new Set(rows.map(r => r.doc.businessId)).size > 1) return fail('All the invoices must be from the same business.');
  const foreign = rows.filter(r => r.cur !== home);
  const currencies = [...new Set(foreign.map(r => r.cur))];
  if (currencies.length > 1) return fail(`One deposit has one bank rate, so the foreign invoices must share a currency (found ${currencies.join(' and ')}).`);

  const homeRows = rows.filter(r => r.cur === home);
  const homeSum = round2(homeRows.reduce((s, r) => s + r.amount, 0));
  const parts: DepositPart[] = [];
  homeRows.forEach(r => parts.push({ documentId: r.doc.id, number: r.doc.documentNumber, currency: home, amount: r.amount, home: r.amount, rate: 1 }));
  if (!foreign.length) {
    if (Math.abs(received - homeSum) > TOLERANCE) return fail(`These invoices add up to ${home} ${homeSum.toFixed(2)} but ${home} ${received.toFixed(2)} was received. Record the difference as a bank fee on one invoice instead.`);
    return { parts, rate: null, foreignCurrency: null };
  }
  const foreignHome = round2(received - homeSum);
  if (foreignHome <= 0) return fail(`The ${home} invoices already take all of what was received.`);
  const foreignSum = round2(foreign.reduce((s, r) => s + r.amount, 0));
  const rate = foreignHome / foreignSum;
  let used = 0;
  foreign.forEach((r, i) => {
    const last = i === foreign.length - 1;
    const h = last ? round2(foreignHome - used) : round2(r.amount * rate);
    used = round2(used + h);
    parts.push({ documentId: r.doc.id, number: r.doc.documentNumber, currency: r.cur, amount: r.amount, home: h, rate: h / r.amount });
  });
  // Keep the order the person picked.
  const order = new Map(input.items.map((it, i) => [it.documentId, i]));
  parts.sort((a, b) => (order.get(a.documentId) ?? 0) - (order.get(b.documentId) ?? 0));
  return { parts, rate: round2(rate * 1e6) / 1e6, foreignCurrency: currencies[0] };
}

/** Records one payment per invoice, each with its own Ledger line. Nothing is emailed. */
export function applyDeposit(data: CRMData, input: DepositInput): { data: CRMData; plan: DepositPlan; error?: string } {
  const plan = planDeposit(data, input);
  if (plan.error) return { data, plan, error: plan.error };
  let cur = data;
  const total = round2(plan.parts.reduce((s, p) => s + p.home, 0));
  for (const part of plan.parts) {
    const r = recordPayment(cur, part.documentId, {
      amount: part.amount, date: input.date, method: input.method, reference: input.reference,
      notes: `Part of one deposit of ${data.userProfile?.defaultCurrency || PACK_CURRENCY} ${total.toFixed(2)} that paid ${plan.parts.length} invoices`,
      paidAmountHome: part.home, netReceivedHome: part.home, exchangeRate: part.currency === (data.userProfile?.defaultCurrency || PACK_CURRENCY) ? undefined : part.rate,
      accountId: input.accountId, autoLogTransaction: true
    });
    if (r.error) return { data, plan, error: `${part.number}: ${r.error}` };
    cur = r.data;
  }
  return { data: cur, plan };
}

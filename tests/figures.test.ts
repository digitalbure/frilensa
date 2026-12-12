// The figures service: every number says what it is, lists what it is made of, and agrees with the other
// screens when they are on the same basis. Run: npm run test:unit
import assert from "node:assert/strict";
import { recordPayment } from "../src/lib/payments";
import { calculateBusinessFinancialStats } from "../src/lib/currencies";
import { computeVatReturn } from "../src/lib/vatReturn";
import {
  collected, invoiced, outstanding, income, expenses, profit, ledgerTotals, vatReturnNet, vatComparison, journalFigures,
  periodFor, financialYearStart, periodLabel, foreignText, estimatedRateRecords, type Ctx
} from "../src/lib/figures";

const TODAY = "2026-12-12";
const inv = (id: string, over: any = {}): any => ({
  id, type: "invoice", documentNumber: id.toUpperCase(), businessId: "b1", clientId: "c1", currency: "FJD", issueDate: "2026-03-01", dueDate: "2026-03-15",
  items: [], subtotal: 1000, vatRate: 12.5, vatAmount: 125, total: 1125, status: "sent", ...over
});
const base = (docs: any[], extra: any = {}): any => ({
  userProfile: { defaultCurrency: "FJD", defaultVatRate: 12.5 }, activeBusinessId: "b1",
  businesses: [{ id: "b1", name: "Biz", receiptPrefix: "REC", receiptStartNumber: 1, customExchangeRates: { AUD: 1.5 } }],
  clients: [{ id: "c1", name: "Client" }], transactions: [], expenses: [], documents: docs, ...extra
});
const pay = (d: any, id: string, amount: number, date: string, extra: any = {}) => recordPayment(d, id, { amount, date, method: "Bank Transfer", makeReceipt: true, ...extra }).data;
const ctx = (data: any, from = "2026-01-01", to = TODAY): Ctx => ({ data, businessId: "b1", period: { from, to }, today: TODAY });
const sums = (f: { value: number; records: { amount: number }[] }) => Math.round(f.records.reduce((s, r) => s + r.amount, 0) * 100) / 100;

// ---------- Periods ----------
{
  assert.equal(financialYearStart(undefined, TODAY), "2026-01-01", "calendar year when none is set");
  assert.equal(financialYearStart({ financialYearStartMonth: 7 }, TODAY), "2026-07-01");
  assert.equal(financialYearStart({ financialYearStartMonth: 7 }, "2026-03-10"), "2025-07-01", "before the start month: last year's");
  assert.deepEqual(periodFor("fytd", undefined, TODAY), { kind: "fytd", from: "2026-01-01", to: TODAY });
  assert.equal(periodLabel({ from: "2026-01-01", to: TODAY }), "1 Jan to 12 Dec 2026");
  assert.equal(periodLabel({ from: "2025-07-01", to: TODAY }), "1 Jul 2025 to 12 Dec 2026");
  assert.deepEqual(periodFor("last_month", undefined, "2026-01-15"), { kind: "last_month", from: "2025-12-01", to: "2025-12-31" });
}

// ---------- An FJD business: payments, a part payment, an unpaid invoice ----------
{
  let d = base([inv("i1"), inv("i2"), inv("i3", { status: "draft" })]);
  d = pay(d, "i1", 1125, "2026-04-02");                 // paid in full
  d = pay(d, "i2", 500, "2026-05-10");                  // part paid
  const c = ctx(d);

  const col = collected(c);
  assert.equal(col.value, 1625);
  assert.equal(col.caption, "Received, cash basis · 1 Jan to 12 Dec 2026 · FJD", "states basis, period and currency");
  assert.equal(sums(col), col.value, "the records are the figure");
  assert.equal(col.records.length, 2, "two payments; receipts are evidence, not extra income");
  // Home, the P&L and the shared stats all say the same.
  assert.equal(col.value, calculateBusinessFinancialStats(d.documents, d.transactions, "b1", "FJD").totalPaid);
  assert.equal(income(c).value, col.value, "P&L income = what Home collected (no costs passed on)");

  const owed = outstanding(c);
  assert.equal(owed.value, 625, "a part-paid invoice owes its balance; a draft owes nothing");
  assert.equal(owed.value, calculateBusinessFinancialStats(d.documents, d.transactions, "b1", "FJD").totalPending - 1125, "the old total counted the draft");
  assert.match(owed.caption, /as at 12 Dec 2026/);

  const invd = invoiced(c);
  assert.equal(invd.value, 2250, "issued invoices only, never drafts");
  assert.equal(sums(invd), invd.value);

  // Periods bound everything.
  assert.equal(collected(ctx(d, "2026-05-01")).value, 500);
  assert.equal(collected(ctx(d, "2026-01-01", "2026-04-30")).value, 1125);

  // Journal agrees with Home where they're on the same basis.
  const jf = journalFigures(c);
  assert.equal(jf.receivables.value, owed.value, "journal 'owed to you' = Home 'outstanding'");
  assert.equal(jf.cash.value, col.value, "journal cash = what was received (no other accounts here)");
  assert.equal(sums(jf.receivables), jf.receivables.value);
  assert.equal(jf.profit.value, Math.round((jf.revenue.value - jf.costs.value) * 100) / 100);
  assert.equal(jf.revenue.value + 0, Math.round((1000 + 1000) * 100) / 100, "journal revenue is accrual: both invoices' net, issued in the period");
  assert.equal(jf.revenue.basis, "journal");

  // Ledger VAT and the payments-basis VAT return are both 'money as it moved': they agree.
  const cmp = vatComparison(c);
  assert.equal(cmp.ledger.value, cmp.returnPayments.value);
  assert.equal(cmp.agrees, true);
  assert.equal(cmp.note, "");
  assert.equal(cmp.ledger.value, 125 + Math.round(500 * 125 / 1125 * 100) / 100, "VAT is each payment's share, never the whole invoice's");
  assert.equal(cmp.returnInvoice.value, computeVatReturn(d, { from: "2026-01-01", to: TODAY, basis: "invoice", businessId: "b1" }).netVat, "wraps the return exactly");
  assert.notEqual(cmp.returnInvoice.value, cmp.returnPayments.value, "different bases are shown, not forced to match");
  assert.equal(cmp.returnInvoice.basis, "vat_return_invoice");
  assert.equal(cmp.returnPayments.basis, "vat_return_payments");
  assert.equal(sums(cmp.returnPayments), cmp.returnPayments.value);

  // A payment with no ledger line: the two disagree, and the screen is told why.
  const gap = { ...d, transactions: d.transactions.filter((t: any) => t.amount !== 500) };
  const g = vatComparison(ctx(gap));
  assert.equal(g.agrees, false);
  assert.match(g.note, /differ by/);

  // Ledger totals leave owner entries out.
  const withOwner = { ...d, transactions: [...d.transactions, { id: "o1", date: "2026-06-01", description: "Drawings", amount: -300, category: "Director Loan & Drawings", ownerEntry: "drawing", businessId: "b1" }] };
  const lt = ledgerTotals(ctx(withOwner));
  assert.equal(lt.moneyOut.value, 0, "drawings are not a cost");
  assert.equal(lt.moneyIn.value, 1625);
  assert.equal(lt.net.value, 1625);
  assert.equal(sums(lt.moneyIn), lt.moneyIn.value);
}

// ---------- Costs and profit ----------
{
  let d = base([inv("i1")], {
    expenses: [
      { id: "e1", date: "2026-05-01", vendor: "Shop", description: "Paper", amount: 225, vatAmount: 25, category: "Office Supplies", paymentMethod: "Cash", isVatClaimable: true, isTaxDeductible: true, businessId: "b1" },
      { id: "e2", date: "2025-12-31", vendor: "Old", description: "Last year", amount: 100, vatAmount: 0, category: "Other Expense", paymentMethod: "Cash", businessId: "b1" }
    ]
  });
  d = pay(d, "i1", 1125, "2026-04-02");
  const c = ctx(d);
  const e = expenses(c);
  assert.equal(e.records.length, 1, "last year's expense is outside the period");
  assert.equal(sums(e), e.value);
  const p = profit(c);
  assert.equal(p.value, Math.round((income(c).value - e.value) * 100) / 100);
  assert.equal(sums(p), p.value, "profit's records (income, then costs as negatives) add up to it");
  assert.equal(expenses(ctx(d, "2025-01-01")).records.length, 2, "a wider period brings it in");
  assert.ok(vatReturnNet(c, "payments").records.some(r => r.amount < 0), "input VAT is listed as a negative");
}

// ---------- Foreign amounts: the rate saved on the payment, and estimates flagged ----------
{
  // AUD 1,000 invoice. First AUD 500 arrives with the real home amount saved (FJD 780 = 1.56). Then AUD 500 is recorded with no rate: estimated at the business rate 1.5.
  let d = base([inv("a1", { currency: "AUD", total: 1000, subtotal: 1000, vatAmount: 0, vatRate: 0 })]);
  d = pay(d, "a1", 500, "2026-06-01", { amountHome: 780, exchangeRate: 1.56 } as any);
  const doc = d.documents.find((x: any) => x.id === "a1");
  // Saved home amount for the first payment; none for the second.
  doc.payments = [{ ...doc.payments[0], amountHome: 780 }, { id: "p2", date: "2026-07-01", amount: 500, method: "Bank Transfer", ledgered: false }];
  doc.status = "paid";
  const col = collected(ctx(d));
  assert.equal(col.value, 780 + 750, "saved home amount used; the rest at the business rate");
  const saved = col.records.find(r => r.foreign?.rateSource === "saved")!;
  const est = col.records.find(r => r.foreign?.rateSource === "estimated")!;
  assert.equal(saved.foreign!.rate, 1.56);
  assert.equal(est.foreign!.rate, 1.5);
  assert.equal(foreignText(saved.foreign!, saved.amount, "FJD"), "AUD 500.00 (FJD 780.00 at 1.5600)");
  assert.equal(foreignText(est.foreign!, est.amount, "FJD"), "AUD 500.00 (FJD 750.00 at an estimated rate of 1.5000)");
  assert.deepEqual(col.estimated.map(r => r.id), [est.id], "only the estimate is flagged");
  assert.deepEqual(estimatedRateRecords([col, income(ctx(d))]).map(r => r.id), [est.id], "Needs review lists it once");
  // AUD is never added as FJD: the headline equals the dashboard's.
  assert.equal(col.value, calculateBusinessFinancialStats(d.documents, d.transactions, "b1", "FJD", { AUD: 1.5 }).totalPaid);
}

console.log("figures tests passed");

// Part payments, one count of money received, and quotes that can't hold payments. Run: npm run test:unit
import assert from "node:assert/strict";
import { recordPayment, applyConfirmedPayment, applyPartialPayment } from "../src/lib/payments";
import { migrateDocumentPayments, migrateQuotePayments, paymentsOf, balanceDueOf } from "../src/lib/documentPayments";
import { calculateBusinessFinancialStats, receivedIncome } from "../src/lib/currencies";
import { computeVatReturn } from "../src/lib/vatReturn";
import { buildJournal, balances } from "../src/lib/journal";
import { normalizeWorkspace } from "../src/lib/normalizeWorkspace";

const inv = (extra: any = {}): any => ({ id: "inv1", type: "invoice", documentNumber: "INV-1", businessId: "b1", clientId: "c1", currency: "FJD", issueDate: "2026-03-01",
  items: [{ id: "i", name: "Work", quantity: 1, rate: 7500, total: 7500 }], subtotal: 7500, vatRate: 12.5, vatAmount: 937.5, total: 8437.5, status: "sent", ...extra });
const books = (docs: any[]): any => ({ userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1", businesses: [{ id: "b1" }], clients: [{ id: "c1", name: "C" }],
  documents: docs, transactions: [], expenses: [] });
const get = (d: any, id = "inv1") => d.documents.find((x: any) => x.id === id);

// ---------- 1. Part payments ----------
{
  let d: any = books([inv()]);
  const r1 = recordPayment(d, "inv1", { amount: 4218.75, date: "2026-04-10", method: "Bank Transfer", makeReceipt: true });
  assert.equal(r1.error, undefined);
  d = r1.data;
  assert.equal(get(d).status, "partial", "smaller payment doesn't mark the invoice paid");
  assert.equal(get(d).amountPaid, 4218.75); assert.equal(get(d).balanceDue, 4218.75);
  assert.equal(get(d).payments.length, 1);
  assert.equal(r1.receipt!.total, 4218.75, "the receipt is for what was received");
  assert.equal(r1.receipt!.vatAmount, 468.75, "with its share of the VAT");
  assert.equal(r1.receipt!.originalInvoiceId, "inv1");
  assert.equal(d.transactions.length, 1); assert.equal(d.transactions[0].amount, 4218.75); assert.equal(d.transactions[0].date, "2026-04-10");

  // A second payment later keeps its own date and amount, and its own receipt.
  const r2 = recordPayment(d, "inv1", { amount: 4218.75, date: "2026-05-20", method: "Bank Transfer", makeReceipt: true });
  d = r2.data;
  assert.equal(get(d).status, "paid"); assert.equal(get(d).balanceDue, 0); assert.equal(get(d).amountPaid, 8437.5);
  assert.deepEqual(get(d).payments.map((p: any) => [p.date, p.amount]), [["2026-04-10", 4218.75], ["2026-05-20", 4218.75]]);
  assert.notEqual(r1.receipt!.id, r2.receipt!.id, "one receipt per payment");
  assert.notEqual(r1.receipt!.documentNumber, r2.receipt!.documentNumber);
  assert.equal(d.documents.filter((x: any) => x.type === "receipt").length, 2);

  // More than the balance is refused; so is paying a paid invoice.
  assert.ok(recordPayment(books([inv()]), "inv1", { amount: 9000, method: "Cash" }).error);
  assert.ok(recordPayment(d, "inv1", { amount: 1, method: "Cash" }).error);

  // VAT return on the payments basis: each payment on its own date, with half the VAT each.
  const april = computeVatReturn(d, { from: "2026-04-01", to: "2026-04-30", basis: "payments" } as any);
  const may = computeVatReturn(d, { from: "2026-05-01", to: "2026-05-31", basis: "payments" } as any);
  assert.equal(Math.round(april.sales.outputVat * 100) / 100, 468.75);
  assert.equal(Math.round(may.sales.outputVat * 100) / 100, 468.75);
  const march = computeVatReturn(d, { from: "2026-03-01", to: "2026-03-31", basis: "payments" } as any);
  assert.equal(march.sales.outputVat, 0, "nothing in the month before the first payment");

  // The journal books each payment on its own date and the invoice ends with nothing owing.
  const j = buildJournal(d);
  const ar = balances(j).get("ar");
  assert.equal(Math.round((ar?.balance || 0) * 100) / 100, 0);
  assert.deepEqual(j.entries.filter(e => e.source.kind === "payment").map(e => e.date).sort(), ["2026-04-10", "2026-05-20"]);
}

// The running-total API and the "Record payment" path agree with it.
{
  let d: any = books([inv({ total: 1000, subtotal: 1000, vatAmount: 0, vatRate: 0 })]);
  d = applyPartialPayment(d, "inv1", { amountSoFar: 300, paymentMethod: "Cash", paymentDate: "2026-04-01" });
  d = applyConfirmedPayment(d, "inv1", { paymentMethod: "Cash", paymentDate: "2026-04-09", paidAmountForeign: 400 });
  assert.equal(get(d).status, "partial"); assert.equal(get(d).balanceDue, 300);
  assert.equal(get(d).payments.length, 2);
  d = applyConfirmedPayment(d, "inv1", { paymentMethod: "Cash", paymentDate: "2026-04-20" }); // no amount: the balance
  assert.equal(get(d).status, "paid"); assert.equal(get(d).balanceDue, 0);
  assert.equal(d.transactions.reduce((s: number, t: any) => s + t.amount, 0), 1000);
}

// An invoice saved before payments were listed is read, and migrated, without changing what it says.
{
  const old = books([inv({ status: "paid", paymentDate: "2026-06-02", paymentMethod: "Cash" }), inv({ id: "inv2", status: "partial", partiallyPaidAmount: 100, paymentDate: "2026-06-03" })]);
  assert.deepEqual(paymentsOf(old.documents[0]).map((p: any) => [p.date, p.amount]), [["2026-06-02", 8437.5]]);
  const m = migrateDocumentPayments(old);
  assert.equal(get(m).payments.length, 1); assert.equal(get(m).status, "paid"); assert.equal(get(m).balanceDue, 0);
  assert.equal(get(m, "inv2").status, "partial"); assert.equal(get(m, "inv2").balanceDue, 8337.5);
  assert.equal(get(m).total, 8437.5, "nothing else changed");
  assert.equal(migrateDocumentPayments(m), m, "running it again changes nothing");
}

// ---------- 2. Dashboard and summary agree; receipts are evidence, not income ----------
{
  let d: any = books([inv(), inv({ id: "inv2", documentNumber: "INV-2", total: 1125, subtotal: 1000, vatAmount: 125, issueDate: "2026-02-01" }),
    { id: "r-stand", type: "receipt", documentNumber: "REC-9", businessId: "b1", clientId: "c1", issueDate: "2026-02-15", items: [], subtotal: 200, vatRate: 12.5, vatAmount: 25, total: 225, status: "paid" }]);
  d = recordPayment(d, "inv1", { amount: 4218.75, date: "2026-04-10", method: "Cash", makeReceipt: true }).data;
  d = recordPayment(d, "inv2", { amount: 1125, date: "2026-02-10", method: "Cash", makeReceipt: true }).data;
  const stats = calculateBusinessFinancialStats(d.documents, d.transactions, "b1", "FJD");
  // Money received once: 4218.75 + 1125 + the stand-alone receipt 225 (the receipts made for payments don't count again).
  assert.equal(stats.totalPaid, 5568.75, "collected counts each payment once");
  assert.equal(stats.totalVatCollected, 468.75 + 125 + 25);
  assert.equal(stats.totalPending, 4218.75);
  const lines = receivedIncome(d.documents, d.transactions, { businessId: "b1", baseCurrency: "FJD" });
  assert.equal(lines.reduce((s, l) => s + l.homeAmount, 0), stats.totalPaid, "the summary report reads the same lines");
  assert.equal(lines.filter(l => l.kind === "receipt").length, 1, "only the stand-alone receipt");
  const periodLines = receivedIncome(d.documents, d.transactions, { businessId: "b1", baseCurrency: "FJD", from: "2026-04-01", to: "2026-04-30" });
  assert.equal(periodLines.reduce((s, l) => s + l.homeAmount, 0), 4218.75);
  // The VAT return and the dashboard give the same VAT for the same period.
  const vr = computeVatReturn(d, { from: "2026-01-01", to: "2026-12-31", basis: "payments" } as any);
  assert.equal(Math.round(vr.sales.outputVat * 100) / 100, stats.totalVatCollected);
}

// ---------- 3. Quotes never hold payments ----------
{
  const quote = (extra: any = {}): any => ({ ...inv({ id: "q1", type: "quote", documentNumber: "QT-1" }), status: "paid", paymentDate: "2026-05-01", paymentMethod: "Cash", ...extra });
  // With an invoice made from it: the payment moves to the invoice.
  let d: any = books([quote(), inv({ id: "inv9", sourceQuoteId: "q1" })]);
  d.transactions = [{ id: "t1", date: "2026-05-01", description: "Paid", amount: 8437.5, category: "Consulting Revenue", status: "reconciled", bankName: "Cash", documentId: "q1", businessId: "b1" }];
  const m = migrateQuotePayments(d);
  assert.equal(get(m, "q1").status, "accepted"); assert.equal(get(m, "q1").movedPayment.toInvoiceId, "inv9");
  assert.equal(get(m, "inv9").status, "paid"); assert.equal(get(m, "inv9").payments[0].date, "2026-05-01");
  assert.equal(m.transactions[0].documentId, "inv9", "ledger entry follows the payment");
  assert.equal(migrateQuotePayments(m), m, "safe to run again");
  // The invoice already shows the money: nothing is counted twice.
  const paidAlready = migrateQuotePayments(books([quote(), inv({ id: "inv9", sourceQuoteId: "q1", status: "paid", paymentDate: "2026-05-02" })]));
  assert.equal(paymentsOf(get(paidAlready, "inv9")).length, 1, "no second payment added");
  // Without an invoice: flagged for review, payment details kept.
  const lone = migrateQuotePayments(books([quote({ status: "partial", partiallyPaidAmount: 500 })]));
  assert.equal(get(lone, "q1").status, "accepted"); assert.ok(get(lone, "q1").needsReview);
  assert.equal(get(lone, "q1").movedPayment.amount, 500); assert.equal(get(lone, "q1").paymentDate, "2026-05-01");
  // Loading a workspace applies it, and a quote counts for no income.
  const loaded = normalizeWorkspace(books([quote()]) as any);
  assert.equal(loaded.documents[0].status, "accepted");
  assert.equal(calculateBusinessFinancialStats(books([quote()]).documents, [], "b1", "FJD").totalPaid, 0);
  // Payments can't be recorded on a quote, by any path.
  const q: any = books([quote({ status: "sent" })]);
  assert.ok(recordPayment(q, "q1", { amount: 10, method: "Cash" }).error);
  assert.equal(applyConfirmedPayment(q, "q1", { paymentMethod: "Cash" }), q);
  assert.equal(applyPartialPayment(q, "q1", { amountSoFar: 10, paymentMethod: "Cash", paymentDate: "2026-05-01" }), q);
  assert.deepEqual(paymentsOf(quote()), []);
  assert.equal(balanceDueOf(quote({ status: "sent" })), 0);
}
console.log("part payment, one-count income and quote payment checks passed");

// Editing and removing invoice payments, and the VAT on each payment's ledger line. Run: npm run test:unit
import assert from "node:assert/strict";
import { recordPayment } from "../src/lib/payments";
import { editPayment, removePayment } from "../src/lib/paymentEdits";
import { invoiceTreatment, paymentVatShare, withPaymentVatTreatment, isInvoicePaymentLine, isEditableVatLine } from "../src/lib/vatTreatment";
import { computeVatReturn } from "../src/lib/vatReturn";

const base = (over: any = {}): any => ({
  userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1", businesses: [{ id: "b1", receiptPrefix: "REC", receiptStartNumber: 1000 }], clients: [{ id: "c1", name: "Client" }], transactions: [],
  documents: [{ id: "i1", type: "invoice", documentNumber: "INV-1", businessId: "b1", clientId: "c1", currency: "FJD", issueDate: "2026-10-01", dueDate: "2026-10-15", items: [], subtotal: 1000, vatRate: 12.5, vatAmount: 125, total: 1125, status: "sent", ...over }]
});
const inv = (d: any) => d.documents.find((x: any) => x.id === "i1");
const pay = (d: any, amount: number, date: string, extra: any = {}) => recordPayment(d, "i1", { amount, date, method: "Bank Transfer", makeReceipt: true, ...extra });

// --- VAT on a payment line is its share of the invoice's VAT, never all of it.
{
  let d = base();
  d = pay(d, 450, "2026-10-05").data;   // 40% of 1125
  d = pay(d, 675, "2026-10-09").data;   // the rest
  const vats = d.transactions.filter((t: any) => t.category === "Consulting Revenue").map((t: any) => t.vatAmount).sort((a: number, b: number) => a - b);
  assert.deepEqual(vats, [50, 75], "each line carries its share");
  assert.equal(vats.reduce((s: number, v: number) => s + v, 0), 125, "shares add up to the invoice VAT");
  assert.ok(d.transactions.every((t: any) => t.vatTreatment === "standard"), "defaults to the invoice's treatment");
  assert.equal(invoiceTreatment({ vatAmount: 0, isTaxExempt: true } as any), "exempt");
  assert.equal(invoiceTreatment({ vatAmount: 0 } as any), "zero_rated");
  assert.equal(paymentVatShare({ vatAmount: 125, total: 1125 }, 450), 50);
  assert.equal(paymentVatShare({ vatAmount: 125, total: 1125 }, 450, "exempt"), 0);
  assert.equal(paymentVatShare({ vatAmount: 125, total: 1125 }, 99999), 125, "never more than the whole");
  // A zero-VAT invoice gives zero-rated payment lines.
  const z = pay(base({ vatAmount: 0, vatRate: 0, total: 1000 }), 400, "2026-10-05").data;
  assert.equal(z.transactions[0].vatAmount, 0); assert.equal(z.transactions[0].vatTreatment, "zero_rated");
  // Choosing a treatment on a payment line.
  const line = d.transactions.find((t: any) => t.amount === 450);
  assert.ok(isInvoicePaymentLine(line)); assert.ok(!isEditableVatLine(line));
  const ex = withPaymentVatTreatment(line, inv(d), "exempt");
  assert.equal(ex.vatAmount, 0); assert.equal(ex.vatTreatment, "exempt");
  assert.equal(withPaymentVatTreatment(ex, inv(d), "standard").vatAmount, 50);
  const oos = withPaymentVatTreatment(line, inv(d), "out_of_scope");
  assert.equal(oos.vatAmount, 0);
  assert.equal(withPaymentVatTreatment({ ...line, documentId: undefined }, inv(d), "exempt").vatTreatment, "standard", "other lines untouched");
}

// --- Remove a part payment: ledger line and receipt reversed, status and balance recalculated, audit log kept.
{
  let d = pay(base(), 500, "2026-10-05").data;
  d = pay(d, 625, "2026-10-09").data;
  assert.equal(inv(d).status, "paid");
  const second = inv(d).payments[1];
  const r = removePayment(d, "i1", second.id, { by: "owner@x.fj", now: "2026-11-01T01:00:00.000Z" });
  assert.equal(r.error, undefined);
  const doc = inv(r.data);
  assert.equal(doc.status, "partial"); assert.equal(doc.amountPaid, 500); assert.equal(doc.balanceDue, 625); assert.equal(doc.partiallyPaidAmount, 500);
  assert.equal(r.data.transactions.filter((t: any) => t.category === "Consulting Revenue").length, 1, "its ledger entry is gone");
  assert.equal(r.data.transactions.reduce((s: number, t: any) => s + t.amount, 0), 500, "ledger adds up to what is paid");
  const rec = r.data.documents.find((x: any) => x.id === second.receiptId);
  assert.equal(rec.status, "cancelled", "its receipt is voided, not deleted (numbers stay in order)");
  assert.equal(doc.payments.length, 1);
  assert.equal(doc.paymentLog.length, 1);
  assert.deepEqual({ a: doc.paymentLog[0].action, by: doc.paymentLog[0].by, amt: doc.paymentLog[0].before.amount }, { a: "removed", by: "owner@x.fj", amt: 625 });
  // Remove the last one: back to Sent (never Draft); overdue is worked out from the due date when shown.
  const r2 = removePayment(r.data, "i1", doc.payments[0].id);
  assert.equal(inv(r2.data).status, "sent"); assert.equal(inv(r2.data).balanceDue, 1125); assert.equal(inv(r2.data).amountPaid, 0);
  assert.equal(inv(r2.data).paymentDate, undefined);
  assert.equal(r2.data.transactions.length, 0);
  assert.equal(inv(r2.data).paymentLog.length, 2);
  assert.equal(inv(r2.data).receiptId, undefined);
}

// --- A draft is never produced; a paid-in-full single payment removed goes back to sent.
{
  const d = pay(base(), 1125, "2026-10-05").data;
  assert.equal(inv(d).status, "paid");
  const r = removePayment(d, "i1", inv(d).payments[0].id);
  assert.equal(inv(r.data).status, "sent");
  assert.notEqual(inv(r.data).status, "draft");
}

// --- Edit: date, amount, method, account change the payment, its ledger line and its receipt together.
{
  let d = pay(base(), 500, "2026-10-05").data;
  d = pay(d, 625, "2026-10-09").data;
  const p1 = inv(d).payments[0];
  const r = editPayment(d, "i1", p1.id, { amount: 400, date: "2026-10-06", method: "M-PAiSA", accountId: "acct-mp" }, { by: "owner@x.fj" });
  assert.equal(r.error, undefined);
  const doc = inv(r.data);
  assert.equal(doc.status, "partial"); assert.equal(doc.amountPaid, 1025); assert.equal(doc.balanceDue, 100);
  const tx = r.data.transactions.find((t: any) => t.id === p1.transactionId);
  assert.equal(tx.amount, 400); assert.equal(tx.date, "2026-10-06"); assert.equal(tx.paymentMethod, "M-PAiSA"); assert.equal(tx.accountId, "acct-mp");
  assert.equal(tx.vatAmount, 44.44, "VAT follows the new amount's share");
  assert.equal(r.data.transactions.reduce((s: number, t: any) => s + t.amount, 0), 1025);
  const rec = r.data.documents.find((x: any) => x.id === p1.receiptId);
  assert.equal(rec.total, 400); assert.equal(rec.issueDate, "2026-10-06"); assert.equal(rec.paymentMethod, "M-PAiSA");
  assert.equal(doc.paymentLog[0].action, "edited"); assert.equal(doc.paymentLog[0].before.amount, 500); assert.equal(doc.paymentLog[0].after.amount, 400);
  // More than is owed is refused and changes nothing.
  const bad = editPayment(d, "i1", p1.id, { amount: 600 });
  assert.match(bad.error!, /more than/); assert.equal(bad.data, d);
  assert.match(editPayment(d, "i1", p1.id, { amount: 0 }).error!, /greater than zero/);
  assert.match(editPayment(d, "i1", p1.id, { date: "nope" }).error!, /valid date/);
  assert.match(editPayment(d, "i1", "nope", {}).error!, /not found/);
  // Raising an amount to settle the invoice makes it paid.
  const full = editPayment(d, "i1", p1.id, { amount: 500 });
  assert.equal(inv(full.data).status, "paid");
}

// --- Older payments (kept on the invoice, no payments list) can be removed; a legacy paid invoice goes back to sent.
{
  const d: any = { ...base({ status: "paid", paymentDate: "2026-10-05", paymentMethod: "Cash" }), };
  d.transactions = [{ id: "tx-old", date: "2026-10-05", description: "Payment", amount: 1125, category: "Consulting Revenue", documentId: "i1", originalAmount: 1125, status: "reconciled", confidence: 100, bankName: "Cash" }];
  const p = (inv(d).payments || [{ id: "legacy-i1" }])[0];
  const r = removePayment(d, "i1", "legacy-i1");
  assert.equal(r.error, undefined, String(r.error));
  assert.equal(inv(r.data).status, "sent"); assert.equal(r.data.transactions.length, 0, "the matching ledger line was reversed");
  void p;
}

// --- A payment swept up with earlier unledgered money only has its own part taken out.
{
  let d = base();
  d.documents[0] = { ...d.documents[0], status: "partial", payments: [{ id: "old", date: "2026-10-01", amount: 200, ledgered: false }] };
  d = pay(d, 300, "2026-10-05").data; // ledger line covers 500 (200 swept in)
  const newPay = inv(d).payments.find((p: any) => p.id !== "old");
  const r = removePayment(d, "i1", newPay.id);
  assert.equal(r.data.transactions.length, 1); assert.equal(r.data.transactions[0].amount, 200); assert.equal(r.data.transactions[0].originalAmount, 200);
}

// --- Foreign currency: the home amount follows the payment.
{
  let d = base({ currency: "AUD" });
  d = pay(d, 500, "2026-10-05", { paidAmountHome: 750 }).data;
  const p = inv(d).payments[0];
  const r = editPayment(d, "i1", p.id, { amount: 400 });
  assert.equal(r.data.transactions[0].amount, 600, "750 × 400/500");
  assert.equal(inv(r.data).payments[0].amountHome, 600);
}

// --- The VAT return follows edits and removals (payments basis).
{
  let d = pay(base(), 450, "2026-10-05").data;
  d = pay(d, 675, "2026-10-09").data;
  const range = { from: "2026-10-01", to: "2026-10-31", basis: "payments" as const };
  assert.equal(Math.round(computeVatReturn(d, range).sales.outputVat * 100) / 100, 125);
  const r = removePayment(d, "i1", inv(d).payments[1].id);
  assert.equal(Math.round(computeVatReturn(r.data, range).sales.outputVat * 100) / 100, 50);
}
// --- A payment's own VAT choice follows into the VAT return (payments basis).
{
  let d = pay(base(), 450, "2026-10-05").data;
  d = pay(d, 675, "2026-10-09").data;
  const range = { from: "2026-10-01", to: "2026-10-31", basis: "payments" as const };
  const second = d.transactions.find((t: any) => t.amount === 675);
  const oos = { ...d, transactions: d.transactions.map((t: any) => t.id === second.id ? withPaymentVatTreatment(t, inv(d), "out_of_scope") : t) };
  const v = computeVatReturn(oos, range);
  assert.equal(Math.round(v.sales.outputVat * 100) / 100, 50, "out of scope: left off the return");
  const ex = { ...d, transactions: d.transactions.map((t: any) => t.id === second.id ? withPaymentVatTreatment(t, inv(d), "exempt") : t) };
  const v2 = computeVatReturn(ex, range);
  assert.equal(Math.round(v2.sales.outputVat * 100) / 100, 50, "exempt: no VAT on that payment");
  assert.ok(v2.sales.zeroRatedOrExempt > 0);
}
console.log("paymentEdits tests passed");

// --- Paid invoices with no Ledger entry (like INV 1002) are found and can be added; nothing else changes.
{
  const { findLedgerGaps, addMissingLedgerEntries } = await import("../src/lib/ledgerGaps");
  const d: any = base({ status: "paid", paymentDate: "2026-10-05", paymentMethod: "Cash", documentNumber: "INV 1002" });
  assert.equal(findLedgerGaps(d).length, 1);
  assert.equal(findLedgerGaps(d)[0].missing, 1125); assert.equal(findLedgerGaps(d)[0].number, "INV 1002");
  const fixed = addMissingLedgerEntries(d);
  assert.equal(fixed.added, 1);
  assert.equal(fixed.data.transactions.length, 1); assert.equal(fixed.data.transactions[0].amount, 1125);
  assert.equal(fixed.data.transactions[0].vatAmount, 125); assert.equal(fixed.data.transactions[0].date, "2026-10-05");
  assert.equal(findLedgerGaps(fixed.data).length, 0, "no gap left");
  assert.equal(addMissingLedgerEntries(fixed.data).added, 0, "running it again adds nothing");
  assert.equal(inv(fixed.data).status, "paid");
  // An invoice paid through the app is never flagged; a part-paid one with a short ledger is.
  assert.equal(findLedgerGaps(pay(base(), 1125, "2026-10-05").data).length, 0);
  const short = pay(base(), 400, "2026-10-05").data;
  short.transactions = [];
  assert.equal(findLedgerGaps(short)[0].missing, 400);
  // The result still removes cleanly afterwards.
  const rm = removePayment(fixed.data, "i1", inv(fixed.data).payments[0].id);
  assert.equal(rm.data.transactions.length, 0); assert.equal(inv(rm.data).status, "sent");
  // A ledger line covering two invoices is left alone.
  const multi: any = { ...d, transactions: [{ id: "m", date: "2026-10-05", amount: 2000, category: "Consulting Revenue", documentId: "i1,i2", status: "reconciled", confidence: 100, description: "x", bankName: "x" }] };
  assert.equal(findLedgerGaps(multi).length, 0);
  console.log("ledgerGaps tests passed");
}

// --- Foreign currency totals are added up in FJD, never as if AUD were FJD.
{
  const { sumHomeTotals, docHomeTotal } = await import("../src/lib/currencies");
  const d: any = base();
  d.businesses = [{ id: "b1", customExchangeRates: { AUD: 1.5 } }];
  const fjd = { id: "a", type: "invoice", businessId: "b1", currency: "FJD", total: 1000, status: "sent" };
  const aud = { id: "b", type: "invoice", businessId: "b1", currency: "AUD", total: 1000, status: "sent" };
  assert.equal(docHomeTotal(d, fjd as any), 1000);
  const audInFjd = docHomeTotal(d, aud as any);
  assert.ok(audInFjd > 1000 && audInFjd !== 1000, `AUD 1000 is worth more than FJD 1000 (${audInFjd})`);
  assert.equal(sumHomeTotals(d, [fjd, aud] as any), Math.round((1000 + audInFjd) * 100) / 100, "sum is in FJD");
  // A foreign invoice that was settled uses what was actually received.
  const settled = { ...aud, status: "paid", paidAmountForeign: 1000, paidAmountHome: 1480 };
  assert.equal(docHomeTotal(d, settled as any), 1480);
}

// --- Owner / director money moves balances only: no income, no cost, no VAT.
{
  const { makeOwnerEntry, isOwnerLine, ownerAccountOf } = await import("../src/lib/expenseUse");
  const { buildJournal, balances } = await import("../src/lib/journal");
  let d: any = pay(base(), 1125, "2026-10-05", { accountId: "acct-bank" }).data;
  d.bankAccounts = [{ id: "acct-bank", businessId: "b1", name: "BSP", kind: "bank", openingBalance: 0, openingDate: "2026-01-01", matchWords: ["Bank"], isDefault: true, createdAt: "x" }];
  const before = computeVatReturn(d, { from: "2026-10-01", to: "2026-10-31", basis: "payments" });
  const entries = [
    makeOwnerEntry("funding", { amount: 5000, date: "2026-10-06", note: "Director loan", accountId: "acct-bank", businessId: "b1" }),
    makeOwnerEntry("drawing", { amount: 300, date: "2026-10-07", note: "Transfer to owner", accountId: "acct-bank", businessId: "b1" }),
    makeOwnerEntry("repayment", { amount: 1000, date: "2026-10-08", accountId: "acct-bank", businessId: "b1" })
  ];
  d = { ...d, transactions: [...entries, ...d.transactions] };
  entries.forEach(e => assert.ok(isOwnerLine(e)));
  assert.ok(isOwnerLine({ category: "Owner Drawings" }) && isOwnerLine({ category: "Director loan" }) && !isOwnerLine({ category: "Consulting Revenue" }) && !isOwnerLine({ category: "Office Supplies" }));
  const after = computeVatReturn(d, { from: "2026-10-01", to: "2026-10-31", basis: "payments" });
  assert.deepEqual(after.sales, before.sales, "owner money never reaches the VAT return");
  assert.equal(after.purchases.inputVat, before.purchases.inputVat);
  const j = buildJournal(d, { businessId: "b1" });
  for (const e of j.entries) assert.ok(Math.abs(e.lines.reduce((s: number, l: any) => s + l.debit - l.credit, 0)) < 0.005, `${e.id} balances`);
  const b = balances(j); const bal = (c: string) => b.get(c)?.balance || 0;
  assert.equal(bal("cash:acct-bank"), 1125 + 5000 - 300 - 1000, "the bank moves");
  assert.equal(bal("sales"), -1000, "income is just the invoice");
  assert.equal(bal("drawings"), 300);
  assert.equal(bal("owner_account"), -(5000 - 1000), "the business owes the owner what is left of the loan");
  assert.equal(bal("vat"), -125, "VAT is just the invoice's");
  const acct = ownerAccountOf(d, "b1");
  assert.equal(acct.balance, 4000); assert.equal(acct.drawings, 300);
  // The same figures P&L and Finance totals use: owner lines are left out of both income and costs.
  const income = d.transactions.filter((t: any) => t.amount > 0 && !isOwnerLine(t)).reduce((s: number, t: any) => s + t.amount, 0);
  const costs = d.transactions.filter((t: any) => t.amount < 0 && !isOwnerLine(t)).reduce((s: number, t: any) => s + Math.abs(t.amount), 0);
  assert.equal(income, 1125); assert.equal(costs, 0);
}
console.log("foreign currency and owner account tests passed");

// --- Lines made before this fix carried the whole invoice's VAT on every part payment; they are found and can be corrected.
{
  const { findPaymentVatMismatches, fixPaymentLineVat } = await import("../src/lib/ledgerGaps");
  let d: any = pay(base(), 450, "2026-10-05").data;
  d = pay(d, 675, "2026-10-09").data;
  assert.equal(findPaymentVatMismatches(d).length, 0, "new lines are right");
  const old = { ...d, transactions: d.transactions.map((t: any) => ({ ...t, vatAmount: 125, vatTreatment: undefined })) };
  const found = findPaymentVatMismatches(old);
  assert.equal(found.length, 2); assert.deepEqual(found.map(f => f.correct).sort((a, b) => a - b), [50, 75]);
  const fixed = fixPaymentLineVat(old);
  assert.equal(fixed.fixed, 2);
  assert.deepEqual(fixed.data.transactions.map((t: any) => t.vatAmount).sort((a: number, b: number) => a - b), [50, 75]);
  assert.equal(fixed.data.transactions.reduce((s: number, t: any) => s + t.vatAmount, 0), 125);
  assert.equal(fixPaymentLineVat(fixed.data).fixed, 0, "running it again changes nothing");
  assert.equal(fixed.data.documents, old.documents, "documents are not touched");
  console.log("payment VAT repair tests passed");
}

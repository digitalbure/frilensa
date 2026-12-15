// Other income on a receipt (items 100 to 102). Run: npm run test:unit
import assert from "node:assert/strict";
import { addOtherIncome, receiptReceivedTotal } from "../src/lib/otherIncome";
import { planChange } from "../src/lib/pendingChanges";
import { buildJournal } from "../src/lib/journal";
import { computeVatReturn } from "../src/lib/vatReturn";

const data = (): any => ({
  userProfile: { defaultCurrency: "FJD", defaultVatRate: 12.5 }, activeBusinessId: "b1", businesses: [{ id: "b1", name: "B" }], clients: [{ id: "c1", name: "Client" }], services: [], projects: [], expenses: [],
  bankAccounts: [{ id: "a1", name: "BSP", kind: "bank", openingBalance: 0, openingDate: "2026-01-01", matchWords: ["BSP"], isDefault: true, businessId: "b1" }],
  documents: [
    { id: "inv", type: "invoice", status: "paid", businessId: "b1", clientId: "c1", documentNumber: "INV-1", issueDate: "2026-10-01", dueDate: "2026-10-31", currency: "FJD", items: [], subtotal: 5600, vatAmount: 0, total: 5600, paymentDate: "2026-10-30", receiptId: "rec" },
    { id: "rec", type: "receipt", status: "paid", businessId: "b1", clientId: "c1", documentNumber: "REC-2026-1002", issueDate: "2026-10-30", currency: "FJD", items: [], subtotal: 5600, vatAmount: 0, total: 5600, originalInvoiceId: "inv" }
  ],
  transactions: [{ id: "p1", date: "2026-10-30", description: "Payment INV-1", amount: 5600, category: "Consulting Revenue", status: "pending", bankName: "BSP", businessId: "b1", documentId: "inv" }]
});
const lines = [
  { type: "reimbursement" as const, description: "Flight reimbursement, Suva to Nadi, Fiji Airways 5AL8U6, Oct 28", amount: 147.5 },
  { type: "other_income" as const, description: "Compensation for DJI mic lost during the shoot", amount: 44.27 }
];
const d0 = data();
const vat = (d: any) => computeVatReturn(d, { from: "2026-10-01", to: "2026-12-31", basis: "cash" } as any);
const sales = (d: any) => JSON.stringify(vat(d).sales);
const net = (d: any) => Math.round(d.transactions.reduce((s: number, t: any) => s + t.amount, 0) * 100) / 100;

const r = addOtherIncome(d0, { receiptId: "REC-2026-1002", lines, changeId: "t1" });
assert.ok(!r.error, r.error); assert.equal(r.added.length, 2);
const rec = r.data.documents.find((x: any) => x.id === "rec")!;
assert.equal(rec.total, 5600, "the receipt's own total does not change"); assert.equal(rec.vatAmount, 0);
assert.equal(receiptReceivedTotal(rec), 5791.77, "5,600 + 191.77");
assert.equal(Math.round((net(r.data) - net(d0)) * 100) / 100, 191.77, "both lines are in the Ledger");
assert.equal(sales(r.data), sales(d0), "the VAT return sales do not move");
assert.equal(vat(r.data).sales.outputVat, vat(d0).sales.outputVat);
const j = buildJournal(r.data), tot = j.entries.flatMap(e => e.lines).reduce((s, l) => ({ d: s.d + l.debit, c: s.c + l.credit }), { d: 0, c: 0 });
assert.ok(Math.abs(tot.d - tot.c) < 0.005, "the journal balances");
assert.ok(j.entries.some(e => e.lines.some(l => l.account === "inc:Reimbursement" && l.credit === 147.5)), "reimbursement has its own income account");
assert.ok(j.entries.some(e => e.lines.some(l => l.account === "inc:Other income" && l.credit === 44.27)));
assert.ok(r.added.every(t => !t.takings && !t.vatAmount && t.receiptId === "rec"));

// the same lines again are refused, nothing doubles
const again = addOtherIncome(r.data, { receiptId: "rec", lines: [lines[0]], changeId: "t2" });
assert.ok(again.error && /already recorded/.test(again.error));
assert.equal(addOtherIncome(r.data, { receiptId: "rec", lines: [lines[0], lines[0]], changeId: "t3" }).error !== undefined, true);
// refusals
for (const [input, why] of [
  [{ receiptId: "inv", lines }, "an invoice is not a receipt"], [{ receiptId: "nope", lines }, "missing"], [{ receiptId: "rec", lines: [] }, "no lines"],
  [{ receiptId: "rec", lines: [{ ...lines[0], amount: 0 }] }, "zero"], [{ receiptId: "rec", lines: [{ ...lines[0], amount: -5 }] }, "negative"],
  [{ receiptId: "rec", lines: [{ ...lines[0], date: "2025-12-31" }] }, "2025"], [{ receiptId: "rec", lines: [{ ...lines[0], type: "sale" as any }] }, "type"],
  [{ receiptId: "rec", lines: [{ ...lines[0], description: " " }] }, "description"], [{ receiptId: "rec", accountId: "zz", lines }, "account"]
] as [any, string][]) assert.ok(addOtherIncome(data(), input).error, "refused: " + why);

// as a pending change
const p = planChange(data(), "income_add", { receiptId: "rec", lines, changeId: "x" });
assert.ok(p.ok, p.error); assert.equal(Math.round((p.effects.ledgerNet.after - p.effects.ledgerNet.before) * 100) / 100, 191.77);
assert.equal(p.diffs.filter(x => x.list === "transactions").length, 2); assert.equal(p.diffs.filter(x => x.list === "documents").length, 1);
assert.equal(planChange(r.data, "income_add", { receiptId: "rec", lines: [lines[1]] }).ok, false, "duplicate refused as a proposal");
console.log("otherIncome tests passed");

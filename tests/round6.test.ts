// Round 6 money tools (items 66 to 73, 80). Run: npm run test:unit
import assert from "node:assert/strict";
import { planChange } from "../src/lib/pendingChanges";
import { buildJournal } from "../src/lib/journal";

const inv = (id: string, n: string, total: number, extra: any = {}): any => ({ id, type: "invoice", status: "sent", documentNumber: n, businessId: "b1", clientId: "c1", issueDate: "2026-10-01", dueDate: "2026-10-31", currency: "FJD", items: [], subtotal: total, vatAmount: 0, total, ...extra });
const data = (): any => ({
  userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1", businesses: [{ id: "b1", name: "B" }], clients: [{ id: "c1", name: "Client" }], services: [], projects: [],
  bankAccounts: [{ id: "bsp", name: "BSP", kind: "bank", matchWords: ["BSP"], isDefault: true, openingBalance: 1000, openingDate: "2026-01-01", businessId: "b1" }, { id: "hfc", name: "HFC", kind: "bank", matchWords: ["HFC"], openingBalance: 0, openingDate: "2026-01-01", businessId: "b1" }],
  documents: [inv("i1", "INV-2026-1013", 1743.44), inv("i2", "INV-2026-1014", 500), inv("aud", "INV-AUD", 5000, { currency: "AUD" }), inv("dr", "INV-D", 10, { status: "draft" }), { ...inv("q1", "QT-1", 10), type: "quote" },
    inv("i25", "INV-25", 100, { issueDate: "2025-12-01" })],
  expenses: [{ id: "bill1", date: "2026-05-01", vendor: "Adrielle", description: "", amount: 500, category: "Other", paymentMethod: "Bank Transfer", businessId: "b1", bill: { dueDate: "2026-06-01", payments: [] } }],
  transactions: []
});
const pay = (args: any, d = data()) => planChange(d, "payment_record", { method: "Bank Transfer", accountId: "bsp", date: "2026-11-05", ...args });
const bal = (p: any, id: string) => p.effects.accounts.find((a: any) => a.id === id);

// a payment into a named account: before and after, receipt saved
const p = pay({ documentId: "INV-2026-1013", amount: 1743.44 });
assert.ok(p.ok, p.error); assert.equal(p.data!.documents.find((d: any) => d.id === "i1")!.status, "paid");
assert.equal(bal(p, "bsp").before, 1000); assert.equal(bal(p, "bsp").after, 2743.44);
assert.equal(p.effects.invoices[0].balanceAfter, 0); assert.ok(p.data!.documents.some((d: any) => d.type === "receipt"), "receipt saved");
assert.equal(pay({ documentId: "i1", amount: 1743.44, makeReceipt: false }).data!.documents.some((d: any) => d.type === "receipt"), false);
assert.deepEqual(p.warnings, []);
// refusals
for (const [args, why] of [[{ documentId: "q1", amount: 5 }, "quote"], [{ documentId: "dr", amount: 5 }, "draft"], [{ documentId: "i2", amount: 600 }, "overpayment"],
  [{ documentId: "i2", amount: 5, accountId: "nope" }, "account"], [{ documentId: "i2", amount: 5, accountId: undefined }, "account required"], [{ documentId: "i2", amount: 5, linkTransactionId: "nope" }, "link"],
  [{ documentId: "none", amount: 5 }, "missing"], [{ documentId: "aud", amount: 100 }, "foreign without fjdReceived"]] as [any, string][]) assert.equal(pay(args).ok, false, why);
// foreign: with fjdReceived, the difference goes to bank fees and exchange differences, and the journal balances
const f = pay({ documentId: "aud", amount: 5000, fjdReceived: 7990 });
assert.ok(f.ok, f.error); const j = buildJournal(f.data!); const t = j.entries.flatMap(e => e.lines).reduce((s, l) => ({ d: s.d + l.debit, c: s.c + l.credit }), { d: 0, c: 0 });
assert.ok(Math.abs(t.d - t.c) < 0.005);
// duplicate: a second payment of the same amount on the same invoice is refused and named; the owner's "not a duplicate" lets it through, flagged
const d1 = p.data!; d1.documents.find((d: any) => d.id === "i1").status = "partial";
const again = planChange(d1, "payment_record", { documentId: "INV-2026-1013", amount: 1743.44, method: "Bank Transfer", accountId: "bsp", date: "2026-11-20" });
assert.equal(again.ok, false); assert.ok(/duplicate of INV-2026-1013, 1743.44/.test(again.error!) || /more than the balance/.test(again.error!));
const partD: any = pay({ documentId: "i2", amount: 100 }).data;
const dupe = planChange(partD, "payment_record", { documentId: "i2", amount: 100, method: "Bank Transfer", accountId: "bsp", date: "2026-11-20" });
assert.equal(dupe.ok, false); assert.ok(/duplicate of INV-2026-1014, 100.00/.test(dupe.error!), dupe.error);
const forced = planChange(partD, "payment_record", { documentId: "i2", amount: 100, method: "Bank Transfer", accountId: "bsp", date: "2026-11-20", confirmDuplicate: true });
assert.ok(forced.ok, forced.error); assert.ok(forced.warnings!.includes("possible_duplicate")); assert.ok(forced.duplicateOf);
// a date in 2025 is allowed to be proposed but carries the warning that needs an extra tick
const old = pay({ documentId: "i25", amount: 50, date: "2025-12-15" });
assert.ok(old.ok, old.error); assert.deepEqual(old.warnings, ["before_2026"]);
// period lock refused
assert.equal(planChange(data(), "payment_record", { documentId: "i2", amount: 5, method: "Bank Transfer", accountId: "bsp", date: "2026-11-05" }, { b1: "2026-12-31" } as any).ok, false, "locked");

// deposit paying two invoices
const dep = planChange(data(), "payment_deposit", { receivedHome: 2243.44, date: "2026-11-05", accountId: "bsp", items: [{ documentId: "i1", amount: 1743.44 }, { documentId: "i2", amount: 500 }] });
assert.ok(dep.ok, dep.error); assert.equal(dep.effects.invoices.length, 2); assert.equal(bal(dep, "bsp").after, 3243.44);
assert.equal(planChange(data(), "payment_deposit", { receivedHome: 2000, date: "2026-11-05", accountId: "bsp", items: [{ documentId: "i1", amount: 1743.44 }, { documentId: "i2", amount: 500 }] }).ok, false, "does not add up");
assert.equal(planChange(data(), "payment_deposit", { receivedHome: 500, date: "2026-11-05", accountId: "bsp", items: [{ documentId: "i2", amount: 500 }] }).ok, false, "one invoice is not a deposit");

// bill payment: part, then the duplicate guard
const bp = planChange(data(), "bill_payment", { billId: "bill1", amount: 200, date: "2026-11-05", accountId: "bsp" });
assert.ok(bp.ok, bp.error); assert.ok(/owing 500.00 → 300.00/.test(bp.summary)); assert.equal(bal(bp, "bsp").after, 800);
assert.equal(planChange(data(), "bill_payment", { billId: "bill1", amount: 600, date: "2026-11-05", accountId: "bsp" }).ok, false, "more than owing");
assert.equal(planChange(bp.data!, "bill_payment", { billId: "bill1", amount: 200, date: "2026-11-06", accountId: "bsp" }).ok, false, "duplicate bill payment");
assert.equal(planChange(data(), "bill_payment", { billId: "i1", amount: 5, date: "2026-11-05", accountId: "bsp" }).ok, false, "not a bill");
console.log("round6 tests passed");

// No email or message function in anything these tools run.
import fs from "node:fs";
for (const f of ["src/lib/pendingChanges.ts", "src/lib/depositSplit.ts", "src/lib/otherIncome.ts", "src/lib/recordEdits.ts"]) assert.ok(!/documentEmail|sendEmail|sendgrid|resend|notifyConsultant/i.test(fs.readFileSync(f, "utf8")), f + " sends nothing");
console.log("round6: no email code");

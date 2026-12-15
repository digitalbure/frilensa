// File tools (round 6 items 74 to 76): attaching an uploaded file to the books. Run: npm run test:unit
import assert from "node:assert/strict";
import { planChange } from "../src/lib/pendingChanges";

const file = (id: string, extra: any = {}) => ({ id, name: `${id}.png`, type: "image/png", size: 1234, ...extra });
const data = (): any => ({
  userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1", businesses: [{ id: "b1", name: "B" }], clients: [{ id: "c1", name: "C" }], services: [], projects: [],
  bankAccounts: [{ id: "bsp", name: "BSP", kind: "bank", matchWords: ["BSP"], isDefault: true, openingBalance: 0, openingDate: "2026-01-01", businessId: "b1" }],
  documents: [{ id: "i1", type: "invoice", status: "sent", documentNumber: "INV-1", businessId: "b1", clientId: "c1", issueDate: "2026-10-01", dueDate: "2026-10-31", currency: "FJD", items: [], subtotal: 100, vatAmount: 0, total: 100 }],
  expenses: [
    { id: "e1", date: "2026-10-05", vendor: "Taxi", description: "", amount: 12, category: "Travel", paymentMethod: "Cash", businessId: "b1" },
    { id: "e25", date: "2025-10-05", vendor: "Old", description: "", amount: 12, category: "Travel", paymentMethod: "Cash", businessId: "b1" },
    { id: "bill1", date: "2026-05-01", vendor: "Adrielle", description: "", amount: 500, category: "Other", paymentMethod: "Bank Transfer", businessId: "b1", bill: { dueDate: "2026-06-01", payments: [] } }
  ],
  transactions: [{ id: "t1", date: "2026-06-01", description: "Sale", amount: 100, category: "Consulting Revenue", status: "reconciled", bankName: "BSP", accountId: "bsp", businessId: "b1" }]
});
const at = (args: any, d = data()) => planChange(d, "attach_file", { file: file("f1"), targetKind: "expense", targetId: "e1", changeId: "chg1", ...args });

// expense: receipt set, nothing else moves
const p = at({});
assert.ok(p.ok, p.error);
assert.equal(p.data!.expenses.find((e: any) => e.id === "e1").receiptFile.id, "f1");
assert.equal(p.effects.ledgerNet.before, p.effects.ledgerNet.after);
assert.deepEqual(p.warnings, []);
// the same file again is refused; a different one replaces it and the old one stays in the history
assert.equal(at({}, p.data).ok, false);
const rep = at({ file: file("f2") }, p.data);
assert.ok(rep.ok, rep.error);
const e1 = rep.data!.expenses.find((e: any) => e.id === "e1");
assert.equal(e1.receiptFile.id, "f2");
assert.ok(e1.editHistory.some((h: any) => h.replaced?.id === "f1" && h.fields.includes("receiptFile")));
// bill vs expense are not mixed up
assert.ok(at({ targetKind: "bill", targetId: "bill1" }).ok);
assert.equal(at({ targetKind: "bill", targetId: "e1" }).ok, false);
assert.equal(at({ targetKind: "expense", targetId: "bill1" }).ok, false);
// payment proof on the invoice (by id or number), never replacing earlier proof
const pay = at({ targetKind: "payment", targetId: "INV-1", caption: "Bank slip" });
assert.ok(pay.ok, pay.error);
const att = pay.data!.documents[0].paymentAttachments;
assert.equal(att.length, 1); assert.equal(att[0].fileId, "f1"); assert.equal(att[0].dataUrl, ""); assert.equal(att[0].caption, "Bank slip");
const pay2 = at({ targetKind: "payment", targetId: "i1", file: file("f2") }, pay.data);
assert.equal(pay2.data!.documents[0].paymentAttachments.length, 2);
assert.equal(at({ targetKind: "payment", targetId: "i1" }, pay.data).ok, false, "same file twice");
// a ledger line
const led = at({ targetKind: "ledger", targetId: "t1" });
assert.ok(led.ok, led.error); assert.equal(led.data!.transactions[0].paymentAttachments[0].fileId, "f1");
assert.equal(led.data!.transactions[0].amount, 100, "the amount is untouched");
// refusals
for (const [args, why] of [[{ file: undefined }, "no file"], [{ targetId: "nope" }, "unknown expense"], [{ targetKind: "ledger", targetId: "nope" }, "unknown line"], [{ targetKind: "payment", targetId: "nope" }, "unknown invoice"], [{ targetKind: "widget" }, "unknown kind"]] as [any, string][]) assert.equal(at(args).ok, false, why);
// 2025 records: allowed, with the red warning
assert.deepEqual(at({ targetId: "e25" }).warnings, ["before_2026"]);
// a locked period refuses
const locked = data(); locked.periodLocks = { "*": "2026-12-31" };
assert.equal(at({}, locked).ok, false);
// a payment can carry its proof in the same proposal
const withProof = planChange(data(), "payment_record", { documentId: "INV-1", amount: 100, method: "Bank Transfer", accountId: "bsp", date: "2026-11-05", file: file("f9"), changeId: "chg9" });
assert.ok(withProof.ok, withProof.error);
assert.ok(withProof.data!.documents.find((d: any) => d.id === "i1").paymentAttachments.some((a: any) => a.fileId === "f9"));
console.log("fileTools: ok");

import assert from "node:assert/strict";
import { moneyChanges, reverseChanges, describeChanges, markOwnUndo, consumeOwnUndo } from "../src/lib/moneyUndo";
import { recordPayment } from "../src/lib/payments";
import { editPayment } from "../src/lib/paymentEdits";

const base: any = {
  activeBusinessId: "b1", clients: [{ id: "c1", name: "C" }], services: [], projects: [], expenses: [], recurringInvoices: [],
  userProfile: { defaultCurrency: "FJD", defaultVatRate: 12.5, name: "T", email: "t@e.com" }, businesses: [{ id: "b1", name: "B", invoicePrefix: "INV", quotePrefix: "QT", receiptPrefix: "REC", invoiceStartNumber: 1001, quoteStartNumber: 1001, receiptStartNumber: 1001, docNumberMode: "auto" }],
  bankAccounts: [], transactions: [],
  documents: [{ id: "i1", type: "invoice", status: "sent", businessId: "b1", clientId: "c1", documentNumber: "INV-1", issueDate: "2026-09-01", dueDate: "2026-09-30", currency: "FJD", items: [], subtotal: 1000, total: 1000, vatAmount: 0 }],
};

// Editing a draft's wording is not a money change.
const wording = { ...base, documents: [{ ...base.documents[0], notes: "hello" }] };
assert.equal(moneyChanges(base, wording).length, 0);

// Recording a payment changes the invoice, the receipt and the Ledger. Undo puts all three back.
const paid = recordPayment(base, "i1", { amount: 1000, date: "2026-09-10", method: "Bank Transfer", autoLogTransaction: true, createReceipt: true } as any);
assert.ok(!paid.error, paid.error);
const changes = moneyChanges(base, paid.data);
assert.ok(changes.length >= 2, describeChanges(changes));
const undone = reverseChanges(paid.data, changes);
assert.equal(undone.skipped, 0);
assert.deepEqual(undone.data.documents.map((d: any) => d.id), ["i1"]);
assert.equal(undone.data.transactions.length, 0);
assert.equal((undone.data.documents[0].payments || []).length, 0);
assert.equal(undone.data.documents[0].status, "sent");

// Undo restores the payment's FJD amount (amountHome), the gap from the Ledger edit.
const pay = paid.data.documents.find((d: any) => d.id === "i1").payments[0];
const edited = editPayment(paid.data, "i1", pay.id, { amount: 1000, amountHome: 1000, date: "2026-09-10", method: "Bank Transfer" } as any);
const withHome = edited.error ? null : edited.data;
if (withHome) {
  const bumped: any = { ...withHome, documents: withHome.documents.map((d: any) => d.id === "i1" ? { ...d, payments: d.payments.map((p: any) => ({ ...p, amountHome: 1234.56 })) } : d) };
  const ch = moneyChanges(withHome, bumped);
  assert.ok(ch.length === 1);
  const back = reverseChanges(bumped, ch);
  assert.equal(back.data.documents.find((d: any) => d.id === "i1").payments[0].amountHome, 1000);
}

// A record changed again since is skipped, not overwritten.
const later: any = { ...paid.data, transactions: paid.data.transactions.map((t: any) => ({ ...t, description: "changed later" })) };
const partial = reverseChanges(later, changes);
assert.ok(partial.skipped >= 1, "the Ledger line edited since is left alone");
assert.equal(partial.data.transactions.length, 1);

// Removing and re-adding.
const gone: any = { ...paid.data, transactions: [] };
const rm = moneyChanges(paid.data, gone);
assert.equal(reverseChanges(gone, rm).data.transactions.length, 1);

// Callers that show their own Undo suppress the generic toast once.
markOwnUndo(); assert.equal(consumeOwnUndo(), true); assert.equal(consumeOwnUndo(), false);
console.log("moneyUndo ok");

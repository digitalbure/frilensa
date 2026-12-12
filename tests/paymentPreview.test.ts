import assert from "node:assert/strict";
import { previewPayment } from "../src/lib/paymentPreview";
import { recordPayment } from "../src/lib/payments";

const doc: any = { id: "i1", type: "invoice", documentNumber: "INV-1", businessId: "b1", clientId: "c1", currency: "FJD", issueDate: "2026-03-01", dueDate: "2026-03-15", items: [], subtotal: 1000, vatRate: 12.5, vatAmount: 125, total: 1125, status: "sent" };
const data: any = { userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1", businesses: [{ id: "b1", name: "B", receiptPrefix: "REC", receiptStartNumber: 1000 }], clients: [{ id: "c1", name: "C" }], transactions: [], expenses: [], documents: [doc] };

const full = previewPayment(data, doc, 1125, { logToLedger: true });
assert.equal(full.settles, true);
assert.equal(full.summary, "Paid 1,125.00 of 1,125.00, balance 0.00");
assert.match(full.happens, /^Marks the invoice Paid, creates receipt REC-\d{4}-1000, adds a Ledger line\. Nothing is emailed\.$/);

const part = previewPayment(data, doc, 500, { logToLedger: true });
assert.equal(part.settles, false);
assert.equal(part.summary, "Paid 500.00 of 1,125.00, balance 625.00");
assert.match(part.happens, /^Marks the invoice Part paid/);

// After a real payment the preview continues from what was paid, and names the receipt the save will really create.
const after = recordPayment(data, "i1", { amount: 500, date: "2026-04-01", method: "Bank Transfer", makeReceipt: true }).data;
const doc2 = after.documents.find((d: any) => d.id === "i1");
const second = previewPayment(after, doc2, 625, { logToLedger: true });
assert.equal(second.summary, "Paid 1,125.00 of 1,125.00, balance 0.00");
const real = recordPayment(after, "i1", { amount: 625, date: "2026-04-02", method: "Bank Transfer", makeReceipt: true }).data;
const newest = real.documents.filter((d: any) => d.type === "receipt").map((d: any) => d.documentNumber);
assert.ok(newest.includes(second.receiptNumber), "the previewed receipt number is the one created");

assert.equal(previewPayment(data, doc, 5000, { logToLedger: false }).paidAfter, 1125, "never previews more than is owed");
assert.match(previewPayment(data, doc, 100, { logToLedger: false }).happens, /adds no Ledger line/);
console.log("payment preview tests passed");

// What the API and MCP show for part-paid invoices, and the payments scope. Run: npm run test:unit
import assert from "node:assert/strict";
import { documentView, recordPaymentInput, parse, ApiError } from "../server/apiService";
import { recordPayment } from "../src/lib/payments";

const inv: any = { id: "inv1", type: "invoice", documentNumber: "INV-1", businessId: "b1", clientId: "c1", currency: "FJD", issueDate: "2026-03-01",
  items: [{ id: "i", name: "Work", quantity: 1, rate: 800, total: 800 }], subtotal: 800, vatRate: 12.5, vatAmount: 100, total: 900, status: "sent" };
let data: any = { userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1", businesses: [{ id: "b1" }], clients: [{ id: "c1", name: "C" }], documents: [inv], transactions: [], expenses: [] };

const r = recordPayment(data, "inv1", { amount: 300, date: "2026-04-01", method: "Cash", reference: "R1", makeReceipt: true });
data = r.data;
const v = documentView(data.documents.find((d: any) => d.id === "inv1"), data, "2026-05-01");
assert.equal(v.status, "partial");
assert.equal(v.amountPaid, 300, "shows what was received, not zero");
assert.equal(v.balanceDue, 600);
assert.equal(v.payments.length, 1);
assert.equal(v.payments[0].reference, "R1");

// A quote never shows payments or a balance.
const q = documentView({ ...inv, id: "q1", type: "quote", status: "sent" }, data, "2026-05-01");
assert.equal(q.balanceDue, 0); assert.deepEqual(q.payments, []);

// Input rules: positive amounts, real dates, no unknown fields.
assert.throws(() => parse(recordPaymentInput, { documentId: "inv1", amount: 0, method: "Cash" }), ApiError);
assert.throws(() => parse(recordPaymentInput, { documentId: "inv1", amount: 5, method: "Cash", date: "1/2/2026" }), ApiError);
assert.throws(() => parse(recordPaymentInput, { documentId: "inv1", amount: 5, method: "Cash", sendReceipt: true }), ApiError, "no way to ask for an email");
assert.equal(parse(recordPaymentInput, { documentId: "inv1", amount: 5, method: "Cash", idempotencyKey: "abcdefgh", dryRun: true }).dryRun, true);

console.log("API payment checks passed");

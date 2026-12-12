// Needs review: foreign payments on an estimated rate are listed, and confirming the amount that arrived makes them final.
import assert from "node:assert/strict";
import { paymentsOnEstimatedRate, confirmPaymentRate, paidQuotes } from "../src/lib/rateReview";
import { collected } from "../src/lib/figures";

const TODAY = "2026-12-12";
const doc: any = {
  id: "a1", type: "invoice", documentNumber: "A1", businessId: "b1", clientId: "c1", currency: "AUD", issueDate: "2026-03-01", dueDate: "2026-03-15",
  items: [], subtotal: 1000, vatRate: 0, vatAmount: 0, total: 1000, status: "paid",
  payments: [
    { id: "p1", date: "2026-06-01", amount: 500, amountHome: 780, method: "Bank Transfer", ledgered: false },
    { id: "p2", date: "2026-07-01", amount: 500, method: "Bank Transfer", ledgered: false }
  ]
};
const data: any = {
  userProfile: { defaultCurrency: "FJD", defaultVatRate: 12.5 }, activeBusinessId: "b1",
  businesses: [{ id: "b1", name: "Biz", customExchangeRates: { AUD: 1.5 } }],
  clients: [{ id: "c1", name: "Client" }], transactions: [], expenses: [], documents: [doc]
};

const list = paymentsOnEstimatedRate(data, "b1", TODAY);
assert.equal(list.length, 1, "only the payment with no saved rate is listed");
assert.equal(list[0].paymentId, "p2");
assert.equal(list[0].amount, 750, "shown at the business rate");

assert.ok(confirmPaymentRate(data, "a1", "p2", 0).error, "a zero amount is refused");
const r = confirmPaymentRate(data, "a1", "p2", 770);
assert.ok(!r.error, r.error);
assert.equal(paymentsOnEstimatedRate(r.data, "b1", TODAY).length, 0, "confirmed, so no longer an estimate");
assert.equal(collected({ data: r.data, businessId: "b1", period: { from: "", to: TODAY }, today: TODAY }).value, 780 + 770, "collected uses the confirmed amount");
assert.equal(r.data.documents[0].payments.find((p: any) => p.id === "p2").amountHome, 770);
const withQuotes: any = { ...data, documents: [...data.documents,
  { id: "q1", type: "quote", documentNumber: "QT-1", businessId: "b1", clientId: "c1", currency: "FJD", total: 400, status: "paid" },
  { id: "q2", type: "quote", documentNumber: "QT-2", businessId: "b1", clientId: "c1", currency: "FJD", total: 90, status: "sent" },
  { id: "q3", type: "quote", documentNumber: "QT-3", businessId: "b2", clientId: "c1", currency: "FJD", total: 10, status: "partial" }] };
assert.deepEqual(paidQuotes(withQuotes, "b1").map(q => q.number), ["QT-1"], "only paid or part-paid quotes of this business");
console.log("rate review tests passed");

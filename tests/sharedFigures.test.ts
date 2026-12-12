// Home's "Collected" counts money once: an invoice and its receipt are one payment, and AUD is converted.
import assert from "node:assert/strict";
import { recordPayment } from "../src/lib/payments";
import { calculateBusinessFinancialStats } from "../src/lib/currencies";

const data: any = {
  userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1",
  businesses: [{ id: "b1", receiptPrefix: "REC", receiptStartNumber: 1, currency: "FJD", customExchangeRates: { AUD: 1.5 } }],
  clients: [{ id: "c1", name: "Client" }], transactions: [],
  documents: [
    { id: "i1", type: "invoice", documentNumber: "INV-1", businessId: "b1", clientId: "c1", currency: "FJD", issueDate: "2026-10-01", dueDate: "2026-10-15", items: [], subtotal: 1000, vatRate: 0, vatAmount: 0, total: 1000, status: "sent" },
    { id: "i2", type: "invoice", documentNumber: "INV-2", businessId: "b1", clientId: "c1", currency: "AUD", issueDate: "2026-10-01", dueDate: "2026-10-15", items: [], subtotal: 100, vatRate: 0, vatAmount: 0, total: 100, status: "sent" }
  ]
};
let d = recordPayment(data, "i1", { amount: 1000, date: "2026-10-05", method: "Bank Transfer", makeReceipt: true }).data;
d = recordPayment(d, "i2", { amount: 100, date: "2026-10-06", method: "Bank Transfer", makeReceipt: true, amountHome: 150 } as any).data;
assert.ok(d.documents.some((x: any) => x.type === "receipt"), "receipts were issued");
const stats = calculateBusinessFinancialStats(d.documents, d.transactions, "b1", "FJD", { AUD: 1.5 });
assert.equal(stats.totalPaid, 1150, "FJD 1,000 + AUD 100 at 1.5 = FJD 1,150, receipts not added again");
console.log("sharedFigures tests passed");

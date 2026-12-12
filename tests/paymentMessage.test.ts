import assert from "node:assert/strict";
import { paymentSavedMessage } from "../src/lib/paymentMessage";

const base: any = { id: "d", type: "invoice", documentNumber: "INV-1", currency: "FJD", total: 8437.5, status: "sent" };

// Paid in full: the message says what was saved (8,437.50), not the balance (0) or half the total.
const paid: any = { ...base, status: "paid", payments: [{ id: "p1", date: "2026-10-06", amount: 8437.5 }] };
assert.equal(paymentSavedMessage(base, paid, "REC-1"), "Recorded FJD 8,437.50 on INV-1, now paid in full, receipt REC-1 created.");

// A part payment on top of an earlier one: only the new payment is named, with what is still owed.
const first: any = { ...base, status: "partial", payments: [{ id: "p1", date: "2026-09-24", amount: 4218.75 }] };
const second: any = { ...base, status: "partial", payments: [{ id: "p1", date: "2026-09-24", amount: 4218.75 }, { id: "p2", date: "2026-10-06", amount: 2000 }] };
assert.equal(paymentSavedMessage(first, second), "Recorded FJD 2,000.00 on INV-1, FJD 2,218.75 still owed.");
console.log("paymentMessage tests passed");

// Tests for what an assistant may propose about the books (owner's account, part payments, duplicates, locks). Pure: a test
// business, nothing live. The server side (permissions, idempotency, nothing written before approval) is in server.e2e.test.mjs.
import assert from "node:assert/strict";
import { planChange } from "../src/lib/pendingChanges";
import { ownerAccountOf } from "../src/lib/expenseUse";
import { paidByFigures } from "../src/lib/paidByMe";
import { buildJournal } from "../src/lib/journal";

const base: any = {
  userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1", clients: [{ id: "c1", name: "Client" }], services: [], projects: [],
  businesses: [{ id: "b1", name: "Test biz", invoicePrefix: "INV" }],
  bankAccounts: [
    { id: "bsp", name: "BSP", kind: "bank", businessId: "b1", openingBalance: 0, openingDate: "2026-01-01", matchWords: ["bsp", "bank transfer"], isDefault: true },
    { id: "own", name: "Owner card", kind: "card", businessId: "b1", openingBalance: 0, openingDate: "2026-01-01", matchWords: ["owner"], personal: true }
  ],
  expenses: [{ id: "e1", vendor: "Taxi", date: "2026-02-01", amount: 120, category: "Travel", businessId: "b1", paidBy: "owner" }],
  transactions: [],
  documents: [{ id: "inv1", type: "invoice", documentNumber: "INV-1", businessId: "b1", clientId: "c1", issueDate: "2026-03-01", dueDate: "2026-03-31", status: "sent", currency: "FJD", items: [{ id: "l", description: "Work", quantity: 1, rate: 1000, amount: 1000 }], subtotal: 1000, vatRate: 0, vatAmount: 0, total: 1000, amountPaid: 0, balanceDue: 1000, payments: [] }]
};
const snapshot = JSON.stringify(base);
const ok = (p: any) => { assert.equal(p.ok, true, p.error); return p; };
const figures = (d: any) => paidByFigures(d, "b1");
const entriesBalance = (d: any) => buildJournal(d, { businessId: "b1" }).entries.every(e => Math.abs(e.lines.reduce((s, l) => s + l.debit - l.credit, 0)) < 0.005);

// 1. A 70% part payment leaves the invoice part paid with the right balance.
let p = ok(planChange(base, "payment_record", { documentId: "inv1", amount: 700, date: "2026-04-01", accountId: "bsp", method: "Bank Transfer", reference: "BSP-7788" }));
assert.equal(p.effects.invoices.length, 1);
assert.deepEqual([p.effects.invoices[0].paidAfter, p.effects.invoices[0].balanceAfter], [700, 300]);
assert.ok(p.diffs.some(d => d.list === "documents" && d.after.status === "partial"), "the invoice is part paid");
assert.ok(p.effects.accounts!.some(a => a.id === "bsp" && a.before === 0 && a.after === 700), "BSP balance before and after");
assert.equal(planChange(base, "payment_record", { documentId: "inv1", amount: 1200, date: "2026-04-01", accountId: "bsp" }).ok, false, "more than the balance is refused");

// 4. Nothing changes by planning: the books are exactly as they were.
assert.equal(JSON.stringify(base), snapshot, "planning never changes the books");

// 2. A repayment takes the owner's account to 0.00 without changing profit.
assert.equal(ownerAccountOf(base, "b1").balance, 120, "the business owes the owner 120 for the taxi");
const before = figures(base);
p = ok(planChange(base, "owner_entry", { type: "repayment_to_owner", amount: 120, date: "2026-04-05", accountId: "bsp", bankReference: "REPAY-1", note: "Repay taxi" }));
assert.deepEqual(p.effects.owner, { before: 120, after: 0 });
const afterRepay = { ...base, transactions: [p.diffs.find((d: any) => d.list === "transactions").after] };
assert.equal(ownerAccountOf(afterRepay, "b1").balance, 0);
assert.deepEqual([figures(afterRepay).moneyIn, figures(afterRepay).expenses, figures(afterRepay).vatClaimed], [before.moneyIn, before.expenses, before.vatClaimed], "income, expenses and VAT do not move");
const line = p.diffs.find((d: any) => d.list === "transactions").after;
assert.equal(line.amount, -120); assert.equal(line.ownerEntry, "repayment"); assert.equal(line.referenceNumber, "REPAY-1");
assert.ok(p.effects.accounts!.some(a => a.id === "bsp" && a.after === -120), "the bank account moves");
assert.ok(entriesBalance(afterRepay), "the journal still balances");
// ...and a repayment beyond what is owed is refused, pointing to an advance.
const tooMuch = planChange(base, "owner_entry", { type: "repayment_to_owner", amount: 500, date: "2026-04-05", accountId: "bsp" });
assert.equal(tooMuch.ok, false); assert.match(tooMuch.error!, /advance_to_owner/);

// 3. An advance takes the owner's account negative without changing expenses.
p = ok(planChange(base, "owner_entry", { type: "advance_to_owner", amount: 500, date: "2026-04-06", accountId: "bsp" }));
assert.deepEqual(p.effects.owner, { before: 120, after: -380 });
const advLine = p.diffs.find((d: any) => d.list === "transactions").after;
assert.equal(advLine.category, "Owner Advance"); assert.equal(advLine.ownerEntry, "repayment");
const afterAdv = { ...base, transactions: [advLine] };
assert.equal(ownerAccountOf(afterAdv, "b1").balance, -380, "the owner owes the business");
assert.equal(figures(afterAdv).expenses, before.expenses); assert.equal(figures(afterAdv).moneyIn, before.moneyIn, "not an expense, not income");
assert.ok(entriesBalance(afterAdv));
// Funding and drawings keep working, drawings leave what is owed alone.
assert.deepEqual(ok(planChange(base, "owner_entry", { type: "owner_funding", amount: 50, date: "2026-04-06", accountId: "bsp" })).effects.owner, { before: 120, after: 170 });
assert.deepEqual(ok(planChange(base, "owner_entry", { kind: "drawing", amount: 50, date: "2026-04-06", accountId: "bsp" })).effects.owner, { before: 120, after: 120 });
// Unknown type, bad account, wrong business
assert.equal(planChange(base, "owner_entry", { type: "gift", amount: 5, date: "2026-04-06" }).ok, false);
assert.equal(planChange(base, "owner_entry", { type: "drawings", amount: 5, date: "2026-04-06", accountId: "nope" }).ok, false);
assert.equal(planChange(base, "owner_entry", { type: "drawings", amount: 5, date: "2026-04-06", accountId: "bsp", businessId: "other" }).ok, false);

// Duplicates: same account, amount and a date within 3 days, refused unless the owner says it is not one.
const withAdv = { ...base, transactions: [advLine] };
const dup = planChange(withAdv, "owner_entry", { type: "advance_to_owner", amount: 500, date: "2026-04-08", accountId: "bsp" });
assert.equal(dup.ok, false); assert.match(dup.error!, /duplicate/);
const confirmed = planChange(withAdv, "owner_entry", { type: "advance_to_owner", amount: 500, date: "2026-04-08", accountId: "bsp", confirmDuplicate: true });
assert.equal(confirmed.ok, true); assert.ok(confirmed.warnings!.includes("possible_duplicate"));
assert.equal(planChange(withAdv, "owner_entry", { type: "advance_to_owner", amount: 500, date: "2026-05-20", accountId: "bsp" }).ok, true, "a far date is not a duplicate");

// 6. A locked period and a 2025 date: refused.
const locks = { "*": "2026-03-31" };
const lockedTry = planChange(base, "owner_entry", { type: "drawings", amount: 10, date: "2026-03-15", accountId: "bsp" }, locks);
assert.equal(lockedTry.ok, false); assert.match(lockedTry.error!, /locked/i);
assert.equal(planChange(base, "owner_entry", { type: "drawings", amount: 10, date: "2026-04-15", accountId: "bsp" }, locks).ok, true);
assert.equal(planChange(base, "payment_record", { documentId: "inv1", amount: 10, date: "2026-03-15", accountId: "bsp" }, locks).ok, false, "a payment in a locked period");
assert.ok(ok(planChange(base, "owner_entry", { type: "drawings", amount: 10, date: "2025-12-20", accountId: "bsp" })).warnings!.includes("before_2026"), "2025 needs the owner's extra tick");

console.log("mcp propose tests passed");

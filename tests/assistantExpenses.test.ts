// "Ask me before an assistant adds an expense" (round 6): the pending change makes the same record add_expense would. Run: npm run test:unit
import assert from "node:assert/strict";
import { planChange } from "../src/lib/pendingChanges";
import { buildAssistantExpense } from "../src/lib/expenseAdd";

const data = (): any => ({
  userProfile: { defaultCurrency: "FJD", enableTax: true, defaultVatRate: 12.5 }, activeBusinessId: "b1", businesses: [{ id: "b1", name: "B" }], clients: [{ id: "c1", name: "C" }], services: [], projects: [],
  documents: [], expenses: [], transactions: [], bankAccounts: []
});
const add = (args: any, d = data()) => planChange(d, "expense_add", { date: "2026-11-10", vendor: "Taxi", amount: 11.25, vatClaimable: true, changeId: "chg1", ...args });

const p = add({});
assert.ok(p.ok, p.error);
assert.equal(p.data!.expenses.length, 1);
const e = p.data!.expenses[0];
assert.equal(e.id, "exp-chg1"); assert.equal(e.vatAmount, 1.25); assert.equal(e.isVatClaimable, true); assert.equal(e.category, "Other Expense");
// the same record as the direct path
const direct: any = buildAssistantExpense(data(), { date: "2026-11-10", vendor: "Taxi", amount: 11.25, vatClaimable: true } as any, { id: "exp-chg1", createdAt: e.createdAt });
assert.deepEqual(direct.expense, e);
assert.deepEqual(p.warnings, []);
assert.equal(p.effects.recordsChanged, 1);
// refusals: the same change twice, an unknown business, a bad foreign charge, VAT over the amount
assert.equal(add({}, p.data).ok, false);
assert.equal(add({ businessId: "nope" }).ok, false);
assert.equal(add({ originalCurrency: "USD", originalAmount: 10 }).ok, false);
assert.equal(add({ vatAmount: 99 }).ok, false);
assert.equal(add({ billToClientId: "nope" }).ok, false);
// 2025 needs the extra tick; a locked period refuses; a file becomes the receipt
assert.deepEqual(add({ date: "2025-12-30" }).warnings, ["before_2026"]);
const locked = data(); locked.periodLocks = { "*": "2026-12-31" };
assert.equal(add({}, locked).ok, false);
assert.equal(add({ file: { id: "f1", name: "r.png", type: "image/png", size: 5 } }).data!.expenses[0].receiptFile.id, "f1");
// nothing but the expense changes
assert.equal(p.data!.documents.length, 0); assert.equal(p.data!.transactions.length, 0);
console.log("assistantExpenses: ok");

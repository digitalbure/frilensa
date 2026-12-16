// "Paid by me" (items 93 to 95). Run: npm run test:unit
import assert from "node:assert/strict";
import { paidByReview, markPaidByOwner, paidByFigures } from "../src/lib/paidByMe";
import { planChange } from "../src/lib/pendingChanges";

const exp = (id: string, date: string, amount: number, extra: any = {}): any => ({ id, date, vendor: "Shop " + id, description: "", amount, vatAmount: amount * 0.1, category: "Other", paymentMethod: "Personal BSP card (owner-paid)", businessId: "b1", ...extra });
// the business account is the default; no account matches the word "Personal", so these are NOT already owner-paid in the journal
const base = (): any => ({
  userProfile: { defaultCurrency: "FJD" }, businesses: [{ id: "b1", name: "B" }], activeBusinessId: "b1", clients: [], services: [], projects: [], documents: [],
  bankAccounts: [{ id: "a1", name: "Business", kind: "bank", matchWords: ["BSP"], isDefault: true, openingBalance: 0, openingDate: "2026-01-01", businessId: "b1" }],
  expenses: [exp("e1", "2026-03-01", 100), exp("e2", "2026-03-02", 50), exp("old", "2025-11-01", 80), exp("bank", "2026-03-03", 30, { paymentMethod: "BSP bank" }), exp("own", "2026-03-04", 20, { paidBy: "owner" }), exp("dup", "2026-03-05", 40), exp("lnk", "2026-03-06", 60)],
  transactions: [
    { id: "x1", date: "2026-03-05", description: "Card payment already imported", amount: -40, category: "Other", status: "pending", bankName: "Card", businessId: "b1" },
    { id: "x2", date: "2026-03-09", description: "Linked line", amount: -60, category: "Other", status: "pending", bankName: "Card", businessId: "b1", expenseId: "lnk" },
    { id: "inc", date: "2026-03-10", description: "Sale", amount: 1000, category: "Consulting Revenue", status: "pending", bankName: "BSP", businessId: "b1", vatAmount: 100 }
  ]
});

const r = paidByReview(base(), "b1");
assert.deepEqual(r.candidates.map(e => e.id).sort(), ["e1", "e2"], "2026 personal-card expenses still marked business");
assert.equal(r.hiddenBefore2026, 1, "2025 is never offered");
assert.deepEqual(r.excluded.map(x => [x.expense.id, x.reason]).sort(), [["dup", "same_date_amount"], ["lnk", "linked"]], "already in the Ledger: listed and left out");

// the bulk change: the owner's account moves, money in, expenses and VAT do not
const d = base();
const before = paidByFigures(d, "b1"), after = paidByFigures(markPaidByOwner(d, r.candidates.map(e => e.id)), "b1");
assert.equal(after.moneyIn, before.moneyIn); assert.equal(after.expenses, before.expenses); assert.equal(after.vatClaimed, before.vatClaimed);
assert.equal(after.ownerBalance - before.ownerBalance, 150, "the business now owes the owner what the two expenses cost");

// as a pending change
let p = planChange(d, "expense_paid_by", { expenseIds: ["e1", "e2", "dup"], paidBy: "owner", businessId: "b1" });
assert.ok(p.ok, p.error); assert.equal(p.effects.recordsChanged, 2); assert.ok(/2 expenses/.test(p.summary) && /1 left out/.test(p.summary), p.summary);
assert.deepEqual(p.diffs.map(x => x.id).sort(), ["e1", "e2"]);
assert.equal(p.effects.figures!.after.moneyIn, p.effects.figures!.before.moneyIn);
assert.equal(planChange(d, "expense_paid_by", { expenseIds: ["old"], paidBy: "owner" }).ok, false, "a 2025 expense is refused");
assert.equal(planChange(d, "expense_paid_by", { expenseIds: ["dup"], paidBy: "owner" }).ok, false, "only already-in-Ledger expenses: nothing to do");
assert.equal(planChange(d, "expense_paid_by", { expenseIds: ["nope"], paidBy: "owner" }).ok, false);
assert.equal(planChange(d, "expense_paid_by", { expenseIds: ["e1"], paidBy: "business" }).ok, false, "propose only sets owner");
assert.equal(planChange(d, "expense_paid_by", { expenseIds: Array.from({ length: 201 }, (_, i) => "e" + i), paidBy: "owner" }).ok, false, "at most 200");
// a period lock refuses it
p = planChange(d, "expense_paid_by", { expenseIds: ["e1"], paidBy: "owner" }, { "*": "2026-03-01" });
assert.equal(p.ok, false); assert.ok(/locked/i.test(p.error || ""), p.error);
// idempotent on already-owner expenses
assert.equal(planChange(markPaidByOwner(d, ["e1"]), "expense_paid_by", { expenseIds: ["e1"], paidBy: "owner" }).ok, false);
console.log("paidByMe ok");

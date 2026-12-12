import assert from "node:assert/strict";
import { effectiveViewMode, simpleTabVisible, plain, SIMPLE_TABS, viewModeForSetup } from "../src/lib/simpleMode";
import { financeGroupsFor, financeTabFor } from "../src/lib/financeTabs";
import { whoOwesMe, taxOwed, monthInOut } from "../src/lib/simpleHome";

// Existing workspaces have no viewMode and stay exactly as they were.
assert.equal(effectiveViewMode({}), "accountant");
assert.equal(effectiveViewMode({ stored: "simple" }), "simple");
assert.equal(effectiveViewMode({ stored: "simple", shared: true }), "accountant", "an accountant invited in starts in Accountant mode");
assert.equal(effectiveViewMode({ stored: "simple", shared: true, override: "simple" }), "simple", "their own choice, for their login only");
assert.equal(effectiveViewMode({ stored: "nonsense" }), "accountant");

// Simple mode shows only the weekly screens and never the Ledger, accounts or reconcile.
for (const t of ["dashboard", "billing", "clients", "catalogue", "services", "settings"]) assert.ok(simpleTabVisible(t), t);
for (const t of ["projects", "bookings", "marketplace", "directory", "assistant"]) assert.ok(!simpleTabVisible(t), t);
assert.equal(SIMPLE_TABS.length, 6);
const ids = financeGroupsFor(true).flatMap(g => g.tabs.map(t => t.id));
assert.deepEqual(ids, ["pnl", "vat"]);
assert.equal(financeTabFor("ledger", true), "pnl");
assert.equal(financeTabFor("accounts", true), "pnl");
assert.equal(financeTabFor("vat", true), "vat");
assert.equal(financeTabFor("ledger", false), "ledger", "Accountant mode is unchanged");
assert.ok(financeGroupsFor(false).flatMap(g => g.tabs).some(t => t.id === "ledger"));

// Plain words.
for (const bad of ["Ledger line", "home amount", "unlinked", "journal", "Ledger"]) {
  assert.ok(!new RegExp(bad, "i").test(plain(`3 payments: ${bad} in your Ledger`, true)), bad);
}
assert.equal(plain("Ledger", true), "money records");
assert.equal(plain("Ledger line", false), "Ledger line");

// Home answers.
const data: any = {
  activeBusinessId: "b1", userProfile: { defaultCurrency: "FJD", enableTax: true }, businesses: [{ id: "b1" }], clients: [], services: [], expenses: [],
  documents: [
    { id: "i1", type: "invoice", status: "sent", businessId: "b1", currency: "FJD", total: 1125, subtotal: 1000, vatAmount: 125, vatRate: 12.5, issueDate: "2026-12-02", items: [] },
    { id: "i2", type: "invoice", status: "sent", businessId: "b1", currency: "AUD", total: 500, subtotal: 500, vatAmount: 0, issueDate: "2026-12-03", items: [] },
    { id: "i3", type: "invoice", status: "paid", businessId: "b1", currency: "FJD", total: 99, items: [], payments: [{ id: "p", date: "2026-12-01", amount: 99, amountHome: 99 }] },
    { id: "i4", type: "invoice", status: "sent", businessId: "b2", currency: "FJD", total: 777, items: [] },
  ],
  transactions: [
    { id: "t1", date: "2026-12-05", amount: 400, businessId: "b1", category: "x", description: "", status: "reconciled", bankName: "" },
    { id: "t2", date: "2026-12-06", amount: -150, businessId: "b1", category: "x", description: "", status: "reconciled", bankName: "" },
    { id: "t3", date: "2026-11-30", amount: 900, businessId: "b1", category: "x", description: "", status: "reconciled", bankName: "" },
    { id: "t4", date: "2026-12-07", amount: 5000, businessId: "b1", ownerEntry: "funding", category: "x", description: "", status: "reconciled", bankName: "" },
  ],
};
const owed = whoOwesMe(data, "b1");
assert.deepEqual(owed.lines.map(l => [l.currency, l.amount]), [["FJD", 1125], ["AUD", 500]], "other businesses and paid invoices are left out");
assert.equal(owed.invoices, 2);
const m = monthInOut(data, "b1", "2026-12-10");
assert.deepEqual([m.moneyIn, m.moneyOut], [400, 150], "this month only; owner funding is not income");
const tax = taxOwed(data, "b1", "2026-12-10");
assert.ok(tax && tax.amount === 125 && !tax.refund, JSON.stringify(tax));
assert.equal(taxOwed({ ...data, userProfile: { enableTax: false } }, "b1", "2026-12-10"), null, "no VAT figure when VAT is off");
// The setup wizard never chooses a mode for a business that already exists.
assert.equal(viewModeForSetup({}), 'simple', 'a brand-new workspace starts in Simple mode');
assert.equal(viewModeForSetup(null), 'simple');
assert.equal(viewModeForSetup({ businesses: [{}] }), undefined, 'a workspace with a business keeps Accountant mode');
assert.equal(viewModeForSetup({ onboardingCompleted: true }), undefined);
assert.equal(viewModeForSetup({ userProfile: { onboardingCompleted: true } }), undefined);
assert.equal(viewModeForSetup({ businesses: [{}], userProfile: { viewMode: 'accountant' } }), 'accountant', 'a chosen mode is kept');
assert.equal(viewModeForSetup({ businesses: [{}], userProfile: { viewMode: 'simple' } }), 'simple');
console.log("simpleMode ok");

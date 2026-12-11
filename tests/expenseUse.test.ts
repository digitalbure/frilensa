// Paid by owner, business use %, vendor defaults and the owner's account. Run: npm run test:unit
import assert from "node:assert/strict";
import { businessUseOf, claimableOf, claimableVatOf, privateShareOf, withBusinessUse, withVendorDefault, applyVendorDefault, vendorDefaultFor, makeOwnerEntry, ownerAccountOf } from "../src/lib/expenseUse";
import { computeVatReturn } from "../src/lib/vatReturn";
import { buildJournal, balances } from "../src/lib/journal";

const exp = (extra: any = {}): any => ({ id: "e1", date: "2026-04-05", vendor: "Starlink", description: "Internet", amount: 225, category: "Internet & Utilities", paymentMethod: "Bank Transfer", vatAmount: 25, isVatClaimable: true, businessId: "b1", ...extra });
const books = (expenses: any[], transactions: any[] = [], profile: any = {}): any => ({ userProfile: { defaultCurrency: "FJD", defaultVatRate: 12.5, ...profile }, activeBusinessId: "b1",
  businesses: [{ id: "b1" }], clients: [], documents: [], expenses, transactions, bankAccounts: [] });
const vat = (d: any) => computeVatReturn(d, { from: "2026-04-01", to: "2026-04-30", businessId: "b1" } as any);

// ---------- Business use ----------
assert.equal(businessUseOf(exp()), 100); assert.equal(claimableOf(exp()), 225);
const half = withBusinessUse(exp(), 50);
assert.equal(half.amount, 225, "the full charge is kept"); assert.equal(half.businessUsePercent, 50); assert.equal(half.claimableAmount, 112.5);
assert.equal(claimableOf(half), 112.5); assert.equal(claimableVatOf(half), 12.5); assert.equal(privateShareOf(half), 112.5);
assert.equal(withBusinessUse(half, 100).businessUsePercent, undefined, "100% stores nothing");
assert.equal(businessUseOf({ businessUsePercent: 250 } as any), 100); assert.equal(businessUseOf({ businessUsePercent: -5 } as any), 0);

// The VAT return claims only the business share.
assert.equal(vat(books([exp()])).purchases.inputVat, 25);
const r = vat(books([half]));
assert.equal(r.purchases.inputVat, 12.5); assert.equal(r.purchases.gross, 112.5);

// The journal: half is a cost, the other half the owner's drawing, and it balances.
const j = buildJournal(books([half]));
for (const e of j.entries) assert.equal(Math.round(e.lines.reduce((s, l) => s + l.debit - l.credit, 0) * 100), 0, "entries balance");
const bal = balances(j);
assert.equal(bal.get("exp:Internet & Utilities")?.debit - (bal.get("exp:Internet & Utilities")?.credit || 0), 100, "business cost excl. VAT share");

// ---------- Vendor defaults ----------
let profile: any = { defaultCurrency: "FJD" };
profile = withVendorDefault(profile, "  STARLINK ", { businessUsePercent: 50 });
assert.deepEqual(vendorDefaultFor(profile, "starlink"), { businessUsePercent: 50 });
assert.equal(applyVendorDefault(profile, { vendor: "Starlink", amount: 100 } as any).businessUsePercent, 50);
assert.equal(applyVendorDefault(profile, { vendor: "Starlink", amount: 100, businessUsePercent: 80 } as any).businessUsePercent, 80, "an explicit value wins");
assert.equal(applyVendorDefault(profile, { vendor: "Other", amount: 100 } as any).businessUsePercent, undefined);
assert.equal(vendorDefaultFor(withVendorDefault(profile, "Starlink", null), "Starlink"), undefined, "can be cleared");

// ---------- Owner paid ----------
const ownerExp = exp({ id: "e2", paidBy: "owner", amount: 100, vatAmount: 0, isVatClaimable: false });
let d = books([ownerExp, withBusinessUse(exp({ id: "e3", paidBy: "owner" }), 50)]);
const funding = makeOwnerEntry("funding", { amount: 1000, date: "2026-04-01", businessId: "b1" });
const repay = makeOwnerEntry("repayment", { amount: 150, date: "2026-04-20", businessId: "b1" });
const draw = makeOwnerEntry("drawing", { amount: 300, date: "2026-04-25", businessId: "b1" });
d = { ...d, transactions: [funding, repay, draw] };
const acct = ownerAccountOf(d, "b1");
assert.equal(acct.paidPersonally, 212.5, "business share of what the owner paid (100 + half of 225)");
assert.equal(acct.funded, 1000); assert.equal(acct.repaid, 150); assert.equal(acct.drawings, 300);
assert.equal(acct.balance, 1062.5, "owed to the owner: 212.5 + 1000 - 150; drawings don't change it");

const jo = buildJournal(d);
for (const e of jo.entries) assert.equal(Math.round(e.lines.reduce((s, l) => s + l.debit - l.credit, 0) * 100), 0, `${e.id} balances`);
const bo = balances(jo);
const net = (c: string) => (bo.get(c)?.credit || 0) - (bo.get(c)?.debit || 0);
assert.equal(Math.round(net("owner_account") * 100) / 100, 1062.5, "journal agrees with the owner's account");
assert.equal(Math.round(net("drawings") * 100) / 100, -300);
// Owner funding is not income and owner-paid costs don't touch a bank account.
assert.equal(bo.get("sales"), undefined);
assert.equal(Math.round(net("cash:unassigned") * 100) / 100, -(1000 - 150 - 300) * 1, "only the funding, repayment and drawing moved cash");
console.log("expenseUse tests passed");

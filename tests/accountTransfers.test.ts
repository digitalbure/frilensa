// Transfers between the owner's own accounts (item 72). Run: npm run test:unit
import assert from "node:assert/strict";
import { planChange } from "../src/lib/pendingChanges";
import { buildJournal, accountBalances } from "../src/lib/journal";
import { paidByFigures } from "../src/lib/paidByMe";
import { ledgerTotals } from "../src/lib/figures";
import { computeVatReturn } from "../src/lib/vatReturn";

const acct = (id: string, name: string, extra: any = {}) => ({ id, name, kind: "bank", matchWords: [name], openingBalance: 0, openingDate: "2026-01-01", businessId: "b1", ...extra });
const data = (): any => ({
  userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1", businesses: [{ id: "b1", name: "B" }], clients: [], services: [], projects: [], documents: [], expenses: [],
  bankAccounts: [acct("bsp", "BSP", { openingBalance: 5000, isDefault: true }), acct("hfc", "HFC"), acct("own", "Owner", { personal: true }), acct("old", "Old", { archived: true }), acct("o2", "Other biz", { businessId: "b2" })],
  transactions: [{ id: "t1", date: "2026-06-01", description: "Sale", amount: 1000, category: "Consulting Revenue", status: "reconciled", bankName: "BSP", accountId: "bsp", businessId: "b1" }]
});
const mv = (args: any, d = data()) => planChange(d, "transfer", { fromAccountId: "bsp", toAccountId: "hfc", amount: 1200, date: "2026-11-05", changeId: "abc123", ...args });
const bal = (d: any, id: string) => accountBalances(d, "b1").accounts.find(x => x.account.id === id)!.balance;

const base = data(), p = mv({});
assert.ok(p.ok, p.error);
assert.equal(p.data!.transactions.length, 3);
assert.deepEqual(p.effects.accounts!.map(a => [a.id, a.before, a.after]).sort(), [["bsp", 6000, 4800], ["hfc", 0, 1200]]);
assert.equal(p.effects.ledgerNet.before, p.effects.ledgerNet.after, "net of the Ledger is unchanged");
// nothing but the two balances moves
const after = p.data!, vat = (d: any) => computeVatReturn(d, { from: "2026-01-01", to: "2026-12-31", basis: "invoice", businessId: "b1" } as any);
assert.deepEqual(paidByFigures(after, "b1"), paidByFigures(base, "b1"));
assert.equal(JSON.stringify(vat(after)), JSON.stringify(vat(base)));
const lt = (d: any) => ledgerTotals({ data: d, businessId: "b1", period: { from: "2026-01-01", to: "2026-12-31" } } as any);
assert.equal(lt(after).moneyIn.value ?? lt(after).moneyIn, lt(base).moneyIn.value ?? lt(base).moneyIn);
// the journal balances and the clearing account nets to nil
const j = buildJournal(after, { businessId: "b1" });
const tot = j.entries.flatMap(e => e.lines).reduce((s, l) => ({ d: s.d + l.debit, c: s.c + l.credit }), { d: 0, c: 0 });
assert.ok(Math.abs(tot.d - tot.c) < 0.005);
const clearing = j.entries.flatMap(e => e.lines).filter(l => l.account === "transfers").reduce((s, l) => s + l.debit - l.credit, 0);
assert.equal(Math.round(clearing * 100), 0);
assert.equal(bal(after, "bsp"), 4800); assert.equal(bal(after, "hfc"), 1200);
// refusals
for (const [args, why] of [[{ toAccountId: "bsp" }, "same account"], [{ toAccountId: "nope" }, "unknown to"], [{ fromAccountId: "nope" }, "unknown from"], [{ toAccountId: "own" }, "owner's account"],
  [{ fromAccountId: "own" }, "owner's account from"], [{ toAccountId: "old" }, "archived"], [{ toAccountId: "o2" }, "other business"], [{ amount: 0 }, "zero"], [{ amount: -5 }, "negative"],
  [{ amount: "x" }, "not a number"], [{ date: "2026-13-40" }, "bad date"], [{ date: "" }, "no date"]] as [any, string][]) assert.equal(mv(args).ok, false, why);
// 2025 date: allowed to propose, with the warning
assert.deepEqual(mv({ date: "2025-12-30" }).warnings, ["before_2026"]);
// duplicate: same accounts and amount within 3 days is refused until the owner says it is not
const d2 = p.data!;
const dup = planChange(d2, "transfer", { fromAccountId: "bsp", toAccountId: "hfc", amount: 1200, date: "2026-11-06", changeId: "zzz" });
assert.equal(dup.ok, false); assert.ok(/duplicate/.test(dup.error!));
const okDup = planChange(d2, "transfer", { fromAccountId: "bsp", toAccountId: "hfc", amount: 1200, date: "2026-11-06", changeId: "zzz", confirmDuplicate: true });
assert.ok(okDup.ok); assert.ok(okDup.warnings!.includes("possible_duplicate"));
assert.ok(planChange(d2, "transfer", { fromAccountId: "hfc", toAccountId: "bsp", amount: 1200, date: "2026-11-06", changeId: "back" }).ok, "the other way is not a duplicate");
// the same change twice does not add twice
assert.equal(mv({}, d2).ok, false);
// a leg can't be reversed or have its amount changed
const leg = d2.transactions.find((t: any) => t.transferLeg === "out");
assert.equal(planChange(d2, "ledger_reversal", { transactionId: leg.id }).ok, false);
assert.equal(planChange(d2, "ledger_edit", { transactionId: leg.id, amount: -5 }).ok, false);
assert.ok(planChange(d2, "ledger_edit", { transactionId: leg.id, description: "Moved to HFC" }).ok);
// a locked period refuses
const locked = data(); locked.periodLocks = { "*": "2026-12-31" };
assert.equal(mv({}, locked).ok, false);
console.log("transfers: ok");

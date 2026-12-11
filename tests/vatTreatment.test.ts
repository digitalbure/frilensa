// VAT treatment on hand-entered ledger lines (zero-rated, exempt, out of scope). Run: npm run test:unit
import assert from "node:assert/strict";
import { vatForTreatment, withVatTreatment, treatmentOf, isEditableVatLine } from "../src/lib/vatTreatment";
import { computeVatReturn } from "../src/lib/vatReturn";
import { buildJournal } from "../src/lib/journal";

assert.equal(vatForTreatment(1125, "standard", 12.5), 125);
for (const t of ["zero_rated", "exempt", "out_of_scope"] as const) assert.equal(vatForTreatment(1125, t, 12.5), 0);
assert.equal(vatForTreatment(-1125, "standard", 12.5), 125, "sign doesn't matter");

// The line typed in at 12.5% that should have been zero-rated.
const line: any = { id: "t1", date: "2026-04-10", description: "Wild Pacific Media", amount: 2000, category: "Consulting Revenue", status: "reconciled", bankName: "BSP Fiji", businessId: "b1", vatAmount: 222.22, takings: true };
assert.equal(treatmentOf(line), "standard");
const fixed = withVatTreatment(line, "zero_rated", 12.5);
assert.equal(fixed.vatAmount, 0); assert.equal(fixed.vatTreatment, "zero_rated"); assert.equal(fixed.amount, 2000);
assert.equal(withVatTreatment(fixed, "standard", 12.5).vatAmount, 222.22, "and back again");

// Lines that follow an invoice or bill are not changed here.
const linked: any = { ...line, documentId: "inv1" };
assert.equal(isEditableVatLine(linked), false);
assert.equal(withVatTreatment(linked, "zero_rated", 12.5), linked);

const books = (t: any): any => ({ userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1", businesses: [{ id: "b1" }], clients: [], documents: [], expenses: [], transactions: [t] });
const ret = (t: any) => computeVatReturn(books(t), { from: "2026-04-01", to: "2026-04-30", businessId: "b1" } as any);
assert.equal(ret(line).sales.outputVat, 222.22);
const z = ret(fixed);
assert.equal(z.sales.outputVat, 0, "no output VAT on a zero-rated sale");
assert.equal(z.sales.zeroRatedOrExempt, 2000, "it is reported as a zero-rated sale");
assert.equal(ret(withVatTreatment(line, "out_of_scope", 12.5)).sales.zeroRatedOrExempt, 0, "out of scope is left off the return");

// The journal books it without a VAT liability.
const j = buildJournal(books(fixed) as any);
const vatLine = j.entries.flatMap((e: any) => e.lines).filter((l: any) => l.account === "vat");
assert.ok(vatLine.every((l: any) => !l.debit && !l.credit), "nothing posted to VAT");
console.log("vatTreatment tests passed");

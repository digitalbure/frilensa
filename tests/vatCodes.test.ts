// VAT codes (round 5, item 23): the code decides which line of the VAT return a sale sits on, and never changes an amount.
import assert from "node:assert/strict";
import { docVatCode, docFieldsForCode, conditionVatCode, serviceVatCode, vatCodeProposals, applyVatCodes, suggestCode } from "../src/lib/vatCodes";
import { computeVatReturn } from "../src/lib/vatReturn";
import { buildJournal, balances } from "../src/lib/journal";
import { cleanConditions } from "../src/lib/rateConditions";

const inv = (id: string, extra: any): any => ({ id, type: "invoice", documentNumber: id, businessId: "b1", clientId: "c1", currency: "FJD", issueDate: "2026-04-10", items: [], subtotal: 1000, vatRate: 12.5, vatAmount: 0, total: 1000, status: "sent", ...extra });
const std = inv("S", { vatAmount: 125, total: 1125 });
const zero = inv("Z", {});
const exempt = inv("E", { isTaxExempt: true });
const oos = inv("O", { isTaxExempt: true, vatCode: "out_of_scope" });
const explicitZero = inv("X", { isTaxExempt: true, vatCode: "zero_rated" });

// A document's code: saved one first, otherwise worked out as before
assert.equal(docVatCode(std), "standard");
assert.equal(docVatCode(zero), "zero_rated");
assert.equal(docVatCode(exempt), "exempt");
assert.equal(docVatCode(oos), "out_of_scope");
assert.deepEqual(docFieldsForCode("standard"), { vatCode: "standard", isTaxExempt: false });
assert.deepEqual(docFieldsForCode("zero_rated"), { vatCode: "zero_rated", isTaxExempt: true });

const books = (docs: any[]): any => ({ userProfile: { defaultCurrency: "FJD" }, activeBusinessId: "b1", businesses: [{ id: "b1" }], clients: [{ id: "c1", name: "A" }], documents: docs, expenses: [], transactions: [], services: [] });
const ret = (docs: any[]) => computeVatReturn(books(docs), { from: "2026-04-01", to: "2026-04-30", businessId: "b1" } as any);

// The return shows zero-rated, exempt and out-of-scope apart; the old combined figure is still their sum
const codedExempt = { ...exempt, vatCode: "exempt" };
const r = ret([std, zero, codedExempt, oos, explicitZero]);
assert.equal(r.sales.standardRated, 1000);
assert.equal(r.sales.zeroRated, 2000, "zero-rated: the derived one and the explicit one");
assert.equal(r.sales.exempt, 1000);
assert.equal(r.sales.uncoded, 0);
// A document made with the tax switch off and no code is not guessed: it sits on its own line until the owner chooses
const u = ret([std, exempt]);
assert.equal(u.sales.uncoded, 1000); assert.equal(u.sales.exempt, 0); assert.equal(u.sales.zeroRated, 0);
assert.equal(u.sales.zeroRatedOrExempt, 1000, "the combined figure is the same as before");
assert.equal(r.sales.outOfScope, 1000, "out of scope is a memo");
assert.equal(r.sales.zeroRatedOrExempt, r.sales.zeroRated + r.sales.exempt);
assert.equal(r.sales.outputVat, 125);
assert.equal(r.sales.count, 4, "out-of-scope sales are not counted");

// Giving a code to a sale that already had no VAT moves nothing but its line on the return
const before = ret([std, zero, exempt]);
const after = ret([std, { ...zero, ...docFieldsForCode("zero_rated") }, { ...exempt, vatCode: "exempt" }]);
assert.equal(after.sales.outputVat, before.sales.outputVat);
assert.equal(after.sales.zeroRatedOrExempt, before.sales.zeroRatedOrExempt);
assert.equal(after.netVat, before.netVat);

// Which documents are offered for a code: only issued, tax-off, uncoded ones from 2026; 2025 is filed and never touched
const docsData: any = { ...books([]), documents: [
  inv("A26", { isTaxExempt: true, currency: "AUD", clientId: "c1" }), inv("B26", { isTaxExempt: true }),
  inv("A25", { isTaxExempt: true, issueDate: "2025-11-01" }), inv("D26", { isTaxExempt: true, status: "draft" }), inv("C26", { isTaxExempt: true, vatCode: "exempt" })
] };
const dprops = vatCodeProposals(docsData, "b1").filter(p => p.kind === "document");
assert.deepEqual(dprops.map(p => [p.id, p.suggested]), [["A26", "zero_rated"], ["B26", "exempt"]]);
const applied: any = applyVatCodes(docsData, { A26: "zero_rated", A25: "zero_rated", B26: "exempt" });
assert.equal(applied.documents.find((d: any) => d.id === "A26").vatCode, "zero_rated");
assert.equal(applied.documents.find((d: any) => d.id === "A25").vatCode, undefined, "2025 is never changed");
assert.equal(applied.documents.find((d: any) => d.id === "A26").total, 1000, "no amount changes");
const afterCode = computeVatReturn(applied, { from: "2026-04-01", to: "2026-04-30", businessId: "b1" } as any);
assert.equal(afterCode.sales.uncoded, 0, "everything in the period is coded now");
assert.equal(afterCode.sales.outputVat, 0);

// The journal reads the VAT amount, not the code, so no balance changes
const jb = (docs: any[]) => [...balances(buildJournal(books(docs) as any, { businessId: "b1" })).entries()].map(([k, v]: any) => [k, v.balance]);
assert.deepEqual(jb([std, zero, exempt]), jb([std, { ...zero, ...docFieldsForCode("zero_rated") }, { ...exempt, vatCode: "exempt" }]));

// Items and rate conditions still on the old "No VAT" box get a suggestion; nothing else does
const data: any = {
  userProfile: { defaultCurrency: "FJD" },
  businesses: [{ id: "b1", name: "SLEDIEN", rateConditions: [
    { id: "os", name: "Overseas work", description: "", currency: "AUD", noVat: true },
    { id: "loc", name: "Local", description: "", currency: "FJD" },
    { id: "done", name: "Already coded", description: "", currency: "FJD", noVat: true, vatCode: "exempt" }
  ] }],
  services: [
    { id: "s1", name: "Export edit", isTaxable: false, businessId: "b1", rate: 100 },
    { id: "s2", name: "Local mix", isTaxable: true, businessId: "b1", rate: 100 },
    { id: "s3", name: "School photos", isTaxable: false, businessId: "b1", rate: 50, currency: "FJD", category: "Education" },
    { id: "s4", name: "Coded", isTaxable: false, vatCode: "zero_rated", businessId: "b1", rate: 50 }
  ]
};
const props = vatCodeProposals(data, "b1");
assert.deepEqual(props.map(p => [p.id, p.suggested]), [["s1", "zero_rated"], ["s3", "exempt"], ["b1:os", "zero_rated"]]);
assert.equal(suggestCode("Anything", "USD", "FJD").code, "zero_rated", "a foreign-currency item is for an overseas client");

// Confirming applies only what was chosen, keeps the old fields in step and never touches prices
const out: any = applyVatCodes(data, { s1: "zero_rated", s3: "out_of_scope", "b1:os": "exempt" });
assert.equal(out.services[0].vatCode, "zero_rated"); assert.equal(out.services[0].isTaxable, false); assert.equal(out.services[0].rate, 100);
assert.equal(out.services[2].vatCode, "out_of_scope");
assert.equal(out.services[1], data.services[1], "unchosen items are untouched");
assert.equal(out.businesses[0].rateConditions[0].vatCode, "exempt"); assert.equal(out.businesses[0].rateConditions[0].noVat, true);
assert.equal(vatCodeProposals(out, "b1").length, 0, "nothing left to review");
assert.equal(applyVatCodes(out, { s1: "standard" }).services[0].isTaxable, true);

// Old data keeps working
assert.equal(conditionVatCode({ noVat: true }), "zero_rated");
assert.equal(conditionVatCode({}), "standard");
assert.equal(conditionVatCode({ noVat: true, vatCode: "exempt" }), "exempt");
assert.equal(serviceVatCode({ isTaxable: false }), "zero_rated");
assert.equal(serviceVatCode({}), "standard");

// A condition's code survives cleaning, and a bad code is dropped
const cleaned = cleanConditions([{ id: "a", name: "A", currency: "AUD", vatCode: "exempt" }, { id: "b", name: "B", currency: "AUD", vatCode: "nonsense" }], "FJD");
assert.equal((cleaned[0] as any).vatCode, "exempt"); assert.equal(cleaned[0].noVat, true);
assert.equal((cleaned[1] as any).vatCode, undefined);
console.log("vatCodes ok");

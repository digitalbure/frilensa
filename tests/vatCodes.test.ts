// VAT codes (round 5, item 23): the code decides which line of the VAT return a sale sits on, and never changes an amount.
import assert from "node:assert/strict";
import { docVatCode, docFieldsForCode, conditionVatCode, serviceVatCode, vatCodeProposals, vatCodeReview, applyVatCodes, suggestCode, markVatMissed, vatCodePreview, docCodeChangeEntries } from "../src/lib/vatCodes";
import { docInFiledPeriod, filedReason, vatCodeChangeRefusal } from "../src/lib/vatFilings";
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
assert.deepEqual(dprops.map(p => [p.id, p.suggested]), [["A26", "zero_rated"], ["B26", null]], "overseas gets Zero-rated; a local sale gets no default");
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
assert.deepEqual(props.map(p => [p.id, p.suggested]), [["s1", "zero_rated"], ["s3", null], ["b1:os", "zero_rated"]], "no default for a local item");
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

// ---- Filed VAT periods, not just 2025 (round 5 fix, items 88 and 89) ----
const filing = (from: string, to: string, extra: any = {}) => ({ id: `vf_${from}`, businessId: "b1", from, to, filedAt: "2026-07-01T00:00:00Z", ...extra });
const withFilings = (docs: any[], filings: any[]): any => ({ ...books(docs), vatFilings: filings });
const taxOff = (id: string, extra: any = {}) => inv(id, { isTaxExempt: true, ...extra });

// By range, for a month filing and for a quarter filing (not the exact from/to match isFiled uses)
const inApril = taxOff("APR", { issueDate: "2026-04-17" });
assert.equal(docInFiledPeriod(withFilings([], [filing("2026-04-01", "2026-04-30")]), inApril, "b1"), true, "month filing");
assert.equal(docInFiledPeriod(withFilings([], [filing("2026-04-01", "2026-06-30")]), inApril, "b1"), true, "quarter filing, mid-quarter date");
assert.equal(docInFiledPeriod(withFilings([], [filing("2026-04-01", "2026-04-30")]), taxOff("MAY", { issueDate: "2026-05-01" }), "b1"), false, "next month is not filed");
assert.equal(docInFiledPeriod(withFilings([], [filing("2026-04-01", "2026-04-30", { businessId: "other" })]), inApril, "b1"), false, "another business's filing does not protect it");
// Payments basis: issued in an open month, paid inside a filed one
const paidLater = taxOff("PAID", { issueDate: "2026-03-20", status: "paid", payments: [{ id: "p", date: "2026-04-10", amount: 1000, method: "Bank" }] });
assert.equal(docInFiledPeriod(withFilings([], [filing("2026-04-01", "2026-04-30")]), paidLater, "b1"), true, "its payment date is in a filed period");
assert.equal(docInFiledPeriod(withFilings([], [filing("2026-03-01", "2026-03-31")]), paidLater, "b1"), true, "its issue date is in a filed period");
assert.equal(docInFiledPeriod(withFilings([], [filing("2026-05-01", "2026-05-31")]), paidLater, "b1"), false);
// A credit note counts on its own issue date
const cn = { ...taxOff("CN", { issueDate: "2026-04-20" }), type: "credit_note", originalInvoiceId: "old" };
assert.equal(docInFiledPeriod(withFilings([], [filing("2026-04-01", "2026-04-30")]), cn, "b1"), true);
// A reopened filing stops protecting the period
const reopened = withFilings([], [filing("2026-04-01", "2026-04-30", { reopened: true })]);
assert.equal(docInFiledPeriod(reopened, inApril, "b1"), false, "reopened: the owner can correct it");
assert.equal(vatCodeChangeRefusal(reopened, inApril, "b1"), null);
// 2025 always counts as filed, with no filings at all
assert.equal(docInFiledPeriod(withFilings([], []), taxOff("Y25", { issueDate: "2025-12-31" }), "b1"), true);
assert.equal(filedReason(withFilings([], []), taxOff("Y25", { issueDate: "2025-12-31" }), "b1"), "before_2026");
assert.equal(docInFiledPeriod(withFilings([], []), taxOff("Y26", { issueDate: "2026-01-01" }), "b1"), false);
assert.equal(docInFiledPeriod(withFilings([], [filing("2025-01-01", "2025-12-31", { reopened: true })]), taxOff("Y25b", { issueDate: "2025-06-01" }), "b1"), true, "reopening a 2025 filing does not release 2025");
assert.match(vatCodeChangeRefusal(withFilings([], [filing("2026-04-01", "2026-04-30")]), inApril, "b1")!, /This invoice is in a VAT period you've marked as filed\. Reopen the period on the VAT return page to change its code\./);
assert.equal(vatCodeChangeRefusal(withFilings([], [filing("2026-04-01", "2026-04-30")]), { ...inApril, status: "draft" }, "b1"), null, "a draft is on no return");

// The review leaves filed documents out and counts them; nothing from 2025 is ever offered
const mixData = withFilings([
  taxOff("OPEN", { issueDate: "2026-05-10" }), taxOff("FILEDM", { issueDate: "2026-04-10" }), taxOff("FILEDQ", { issueDate: "2026-06-10" }),
  taxOff("Y25", { issueDate: "2025-08-01" }), taxOff("PAIDF", { issueDate: "2026-05-02", payments: [{ id: "p", date: "2026-04-28", amount: 1000, method: "Bank" }], status: "paid" })
], [filing("2026-04-01", "2026-04-30")]);
const rev = vatCodeReview(mixData, "b1");
assert.deepEqual(rev.proposals.filter(p => p.kind === "document").map(p => p.id), ["OPEN", "FILEDQ"], "April documents (by issue or by payment) are not offered");
assert.equal(rev.hiddenFiled, 2); assert.equal(rev.hiddenBefore2026, 1);
assert.equal(rev.proposals.some(p => p.id === "Y25"), false);
const q = withFilings(mixData.documents, [filing("2026-04-01", "2026-06-30")]);
assert.deepEqual(vatCodeReview(q, "b1").proposals.filter(p => p.kind === "document").map(p => p.id), [], "a quarter filing hides the whole quarter");

// applyVatCodes ignores a forced id for a filed document, and only changes what is offered
const forced: any = applyVatCodes(mixData, { OPEN: "zero_rated", FILEDM: "out_of_scope", FILEDQ: "exempt", Y25: "zero_rated", PAIDF: "exempt" });
const byId = (d: any, id: string) => d.documents.find((x: any) => x.id === id);
assert.equal(byId(forced, "OPEN").vatCode, "zero_rated");
for (const id of ["FILEDM", "PAIDF", "Y25"]) assert.equal(byId(forced, id).vatCode, undefined, `${id} is filed and is not changed`);
assert.equal(byId(forced, "FILEDQ").vatCode, "exempt", "June is open under a month filing for April");
// reopening lets the change through
const reopenedData = { ...mixData, vatFilings: [filing("2026-04-01", "2026-04-30", { reopened: true })] };
assert.equal(byId(applyVatCodes(reopenedData, { FILEDM: "exempt" }), "FILEDM").vatCode, "exempt");
// ... but a document can't be made Standard (that would change a total the client already has)
assert.equal(byId(applyVatCodes(mixData, { OPEN: "standard" }), "OPEN").vatCode, undefined);

// No default for a local row; overseas still gets Zero-rated with the reason
const local = vatCodeReview(books([taxOff("L1"), taxOff("L2", { currency: "AUD" })]) as any, "b1").proposals;
assert.equal(local.find(p => p.id === "L1")!.suggested, null);
assert.equal(local.find(p => p.id === "L2")!.suggested, "zero_rated");
assert.match(local.find(p => p.id === "L2")!.why, /another currency/);
assert.deepEqual(local.find(p => p.id === "L1")!.options, ["zero_rated", "exempt", "out_of_scope", "missed"], "issued documents are never offered Standard");
assert.equal(suggestCode("Local mix", "FJD", "FJD").code, null);

// "VAT was missed" recodes nothing and changes no number
const mdata: any = { ...books([std, taxOff("M1"), taxOff("M2", { currency: "AUD" })]) };
const beforeRet = ret(mdata.documents);
const flagged: any = applyVatCodes(mdata, { M1: "missed" }, { by: "owner@example.test", screen: "VAT code review", now: "2026-12-14T01:00:00Z" });
const m1 = byId(flagged, "M1");
assert.equal(m1.vatCode, undefined, "no code is set");
assert.deepEqual(m1.vatMissed, { at: "2026-12-14T01:00:00Z", by: "owner@example.test" });
for (const k of ["subtotal", "vatAmount", "total", "isTaxExempt", "items"]) assert.deepEqual(m1[k], mdata.documents.find((d: any) => d.id === "M1")[k], `${k} unchanged`);
const afterRet = ret(flagged.documents);
assert.deepEqual({ ...afterRet, vatMissed: [], warnings: [] }, { ...beforeRet, vatMissed: [], warnings: [] }, "the return's figures are identical");
assert.equal(afterRet.vatMissed.length, 1);
assert.equal(vatCodeReview(flagged, "b1").proposals.some(p => p.id === "M1"), false, "not offered again");
// the audit trail
const logs = flagged.activityLogs;
assert.equal(logs.length, 1);
assert.deepEqual({ ...logs[0].metadata }, { audit: "vat_code", who: "owner@example.test", when: "2026-12-14T01:00:00Z", document: "M1", from: "no code", to: "VAT was missed", screen: "VAT code review" });
// it can't be set on a filed document either
assert.equal(byId(markVatMissed(mixData, "FILEDM", {}), "FILEDM").vatMissed, undefined);
assert.ok(byId(markVatMissed(mixData, "OPEN", { by: "o@x.test", screen: "Document editor" }), "OPEN").vatMissed);
assert.equal(byId(markVatMissed(mixData, "OPEN"), "OPEN").total, 1000);

// Confirming a code writes who, when, old and new code, and the screen
const coded: any = applyVatCodes(mdata, { M2: "zero_rated" }, { by: "owner@example.test", screen: "VAT code review", now: "2026-12-14T01:00:00Z" });
assert.deepEqual(coded.activityLogs[0].metadata, { audit: "vat_code", who: "owner@example.test", when: "2026-12-14T01:00:00Z", document: "M2", from: "no code", to: "Zero-rated (0%)", screen: "VAT code review" });

// The preview: every VAT month the chosen documents touch, before and after, with net VAT unchanged
const pv = books([std, taxOff("P1", { issueDate: "2026-04-10" }), taxOff("P2", { issueDate: "2026-05-10", total: 500, subtotal: 500 })]);
const pAfter = applyVatCodes(pv, { P1: "zero_rated", P2: "out_of_scope" });
const rows = vatCodePreview(pv as any, pAfter as any, ["P1", "P2"], "b1");
assert.deepEqual(rows.map(r => r.from), ["2026-04-01", "2026-05-01"]);
const apr = rows[0];
assert.equal(apr.before.uncoded, 1000); assert.equal(apr.after.uncoded, 0); assert.equal(apr.after.zeroRated, 1000);
assert.equal(apr.before.totalSales, apr.after.totalSales, "zero-rated stays in total sales");
const may = rows[1];
assert.equal(may.before.totalSales, 500); assert.equal(may.after.totalSales, 0); assert.equal(may.after.outOfScope, 500, "out of scope leaves the return");
assert.ok(rows.every(r => !r.netVatMoved && r.before.netVat === r.after.netVat), "net VAT never moves");
assert.equal(rows.some(r => r.filed), false);
// a wrong "after" that moved VAT would be caught
const bad = { ...pAfter, documents: (pAfter as any).documents.map((d: any) => d.id === "P1" ? { ...d, vatAmount: 125, total: 1125, isTaxExempt: false } : d) };
assert.equal(vatCodePreview(pv as any, bad as any, ["P1"], "b1")[0].netVatMoved, true);
// payments basis uses the payment dates
const pp = books([taxOff("PP", { issueDate: "2026-03-30", status: "paid", payments: [{ id: "p", date: "2026-04-05", amount: 1000, method: "Bank" }] })]);
assert.deepEqual(vatCodePreview(pp as any, applyVatCodes(pp, { PP: "exempt" }) as any, ["PP"], "b1", "payments").map(r => r.from), ["2026-04-01"]);
assert.deepEqual(vatCodePreview(pp as any, applyVatCodes(pp, { PP: "exempt" }) as any, ["PP"], "b1", "invoice").map(r => r.from), ["2026-03-01"]);
// editor changes on an issued sale are logged (who, when, doc, old, new, screen); drafts and unchanged saves are not
const ed = taxOff("ED", { vatCode: "zero_rated" } as any) as any;
const edNew = { ...ed, vatCode: "exempt", items: (ed.items || []).map((it: any, i: number) => i === 0 ? { ...it, vatCode: "out_of_scope" } : it) };
const edLogs = docCodeChangeEntries(ed, edNew, { by: "me", screen: "Document editor" });
assert.equal(edLogs.length, (ed.items || []).length ? 2 : 1);
assert.ok(edLogs.every(l => l.metadata.audit === "vat_code" && l.metadata.screen === "Document editor" && l.metadata.who === "me"));
assert.equal(edLogs[0].metadata.from, "Zero-rated (0%)"); assert.equal(edLogs[0].metadata.to, "Exempt");
assert.deepEqual(docCodeChangeEntries(ed, ed), []);
assert.deepEqual(docCodeChangeEntries({ ...ed, status: "draft" }, edNew), []);
console.log("vatCodes ok");

// Unit tests for the VAT return and CSV exports. Run: npm run test:unit
import assert from "node:assert/strict";
import { computeVatReturn, vatPeriod } from "../src/lib/vatReturn";
import { toCsv, documentsCsv, vatReturnCsv } from "../src/lib/exports";

// Periods
assert.deepEqual(vatPeriod("last_month", "2026-01-15"), { from: "2025-12-01", to: "2025-12-31" }, "January's last month is December");
assert.deepEqual(vatPeriod("this_month", "2028-02-10"), { from: "2028-02-01", to: "2028-02-29" }, "leap year");
assert.deepEqual(vatPeriod("last_quarter", "2026-02-01"), { from: "2025-10-01", to: "2025-12-31" });
assert.deepEqual(vatPeriod("this_quarter", "2026-08-20"), { from: "2026-07-01", to: "2026-09-30" });
assert.deepEqual(vatPeriod("last_half", "2026-03-01"), { from: "2025-07-01", to: "2025-12-31" });
assert.deepEqual(vatPeriod("last_half", "2026-10-01"), { from: "2026-01-01", to: "2026-06-30" });
assert.deepEqual(vatPeriod("last_year", "2026-10-01"), { from: "2025-01-01", to: "2025-12-31" });

const inv = (id: string, issueDate: string, extra: any = {}) => ({
  id, type: "invoice", documentNumber: `INV-${id}`, businessId: "b1", clientId: "c1", issueDate,
  items: [], subtotal: 1000, vatRate: 12.5, vatAmount: 125, total: 1125, status: "sent", ...extra
});
const data: any = {
  userProfile: { defaultCurrency: "FJD" },
  businesses: [{ id: "b1", name: "Viti Studio", tin: "50-123" }, { id: "b2", name: "Side Gig", tin: "" }],
  clients: [{ id: "c1", name: "Coral Resort" }],
  documents: [
    inv("a", "2026-09-05"),                                                       // in period, sent
    inv("b", "2026-09-10", { status: "paid", paymentDate: "2026-10-02" }),        // invoiced Sep, paid Oct
    inv("c", "2026-08-20", { status: "paid", paymentDate: "2026-09-15" }),        // invoiced Aug, paid Sep
    inv("d", "2026-09-12", { status: "draft" }),                                  // draft: excluded
    inv("e", "2026-09-14", { status: "cancelled" }),                              // cancelled: excluded
    inv("f", "2026-09-20", { vatRate: 0, vatAmount: 0, total: 400, subtotal: 400 }), // zero-rated
    inv("g", "2026-09-21", { businessId: "b2" }),                                 // other business
    inv("h", "2026-09-22", { status: "partial", partiallyPaidAmount: 562.5, paymentDate: "2026-09-25" }),
    { id: "cn1", type: "credit_note", documentNumber: "CN-1", businessId: "b1", clientId: "c1", issueDate: "2026-09-25", originalInvoiceId: "old", items: [], subtotal: 200, vatRate: 12.5, vatAmount: 25, total: 225, status: "paid" },
    inv("old", "2026-07-01", { status: "cancelled" }),
    { id: "cn2", type: "credit_note", documentNumber: "CN-2", businessId: "b1", clientId: "c1", issueDate: "2026-09-26", originalInvoiceId: "e", items: [], subtotal: 1000, vatRate: 12.5, vatAmount: 125, total: 1125, status: "paid" },
    { id: "r1", type: "receipt", documentNumber: "REC-1", businessId: "b1", clientId: "c1", issueDate: "2026-09-28", items: [], subtotal: 100, vatRate: 12.5, vatAmount: 12.5, total: 112.5, status: "paid" },
    { id: "r2", type: "receipt", documentNumber: "REC-2", businessId: "b1", clientId: "c1", issueDate: "2026-09-28", originalInvoiceId: "c", items: [], subtotal: 1000, vatRate: 12.5, vatAmount: 125, total: 1125, status: "paid" },
    inv("u", "2026-09-29", { currency: "USD", exchangeRate: 2.2, total: 100, subtotal: 100, vatRate: 0, vatAmount: 0 })
  ],
  expenses: [
    { id: "e1", date: "2026-09-03", vendor: "Vodafone", description: "Internet", amount: 112.5, category: "Internet", paymentMethod: "Card", vatAmount: 12.5, isVatClaimable: true, businessId: "b1" },
    { id: "e2", date: "2026-09-04", vendor: "Cafe", description: "Lunch", amount: 40, category: "Meals", paymentMethod: "Cash", vatAmount: 4.44, isVatClaimable: false, businessId: "b1" },
    { id: "e3", date: "2026-09-05", vendor: "MH", description: "Paper", amount: 30, category: "Office", paymentMethod: "Cash", isVatClaimable: true, businessId: "b1" },
    { id: "e4", date: "2026-10-01", vendor: "EFL", description: "Power", amount: 225, category: "Utilities", paymentMethod: "Bank", vatAmount: 25, isVatClaimable: true, businessId: "b1" }
  ],
  transactions: [
    { id: "t1", date: "2026-09-06", description: "Fuel", amount: -56.25, category: "Travel", status: "reconciled", bankName: "BSP", vatAmount: 6.25, isVatClaimable: true, businessId: "b1" },
    { id: "t2", date: "2026-09-07", description: "Bank fee", amount: -5, category: "Fees", status: "reconciled", bankName: "BSP", businessId: "b1" },
    { id: "e1", date: "2026-09-03", description: "Same as expense e1", amount: -112.5, category: "Internet", status: "reconciled", bankName: "BSP", vatAmount: 12.5, isVatClaimable: true, businessId: "b1" }
  ]
};
const sep = { from: "2026-09-01", to: "2026-09-30", businessId: "b1" };

// Invoice basis
const v = computeVatReturn(data, sep);
const saleRefs = v.lines.filter(l => l.kind === "sale").map(l => l.reference).sort();
assert.deepEqual(saleRefs, ["INV-a", "INV-b", "INV-f", "INV-h", "INV-u", "REC-1"], "drafts, cancelled, other business, linked receipts and other months are left out");
assert.equal(v.sales.outputVat, 125 * 3 + 12.5, "a, b, h in full on invoice basis, plus the stand-alone receipt");
assert.equal(v.sales.zeroRatedOrExempt, 400 + 220, "zero-rated invoice plus USD invoice converted at 2.2");
assert.equal(v.sales.standardRated, 3000 + 100);
assert.equal(v.creditNotes.count, 1, "only the credit note for an invoice from an earlier period");
assert.equal(v.creditNotes.vat, 25);
assert.equal(v.purchases.inputVat, 12.5 + 6.25, "claimable expense plus claimable bank transaction; not the duplicate, not the non-claimable");
assert.equal(v.purchases.count, 3, "e1, e3 (no VAT amount) and t1");
assert.equal(v.purchases.notClaimedCount, 1);
assert.equal(v.netVat, 387.5 - 25 - 18.75);
assert.ok(v.warnings.some(w => /no VAT amount/.test(w)), "flags claimable expense without VAT");
assert.ok(v.warnings.some(w => /draft invoice/.test(w)));
assert.ok(v.warnings.some(w => /another currency/.test(w)));
assert.ok(v.warnings.some(w => /already left out/.test(w)), "explains the same-period credit note");
assert.ok(!v.warnings.some(w => /has no TIN/.test(w)), "Viti Studio has a TIN");

// Payments basis
const p = computeVatReturn(data, { ...sep, basis: "payments" });
const paidRefs = p.lines.filter(l => l.kind === "sale").map(l => l.reference).sort();
assert.deepEqual(paidRefs, ["INV-c", "INV-h", "REC-1"], "paid in September, part payment, stand-alone receipt");
assert.equal(p.sales.outputVat, 125 + 62.5 + 12.5, "part payment counts half its VAT");
assert.equal(p.creditNotes.count, 0);
assert.ok(p.warnings.some(w => /payments basis/.test(w)));

// All businesses
const all = computeVatReturn(data, { from: "2026-09-01", to: "2026-09-30" });
assert.ok(all.lines.some(l => l.reference === "INV-g"));
assert.ok(all.warnings.some(w => /Side Gig has no TIN/.test(w)));

// CSV
const csv = toCsv(["A", "B"], [["=HYPERLINK(\"x\")", "a,b"], [-5, "@cmd"]]);
assert.ok(csv.includes("\"'=HYPERLINK(\"\"x\"\")\""), "formulas are neutralised and quotes escaped");
assert.ok(csv.includes("\"a,b\""));
assert.ok(csv.includes("-5,'@cmd"), "negative numbers stay numbers; text starting with @ is neutralised");
assert.ok(documentsCsv(data, { from: "2026-09-01", to: "2026-09-30", businessId: "b1" }).includes("INV-a"));
assert.ok(vatReturnCsv(v).includes("Net VAT payable"));

// ---- VAT codes per line (round 5 fix, item 90) ----
import { recalcDocumentTotals } from "../src/lib/invoiceTotals";
import { vatCodeSummary, hasMixedVatCodes } from "../src/lib/vatCodes";
{
  const line = (id: string, total: number, extra: any = {}) => ({ id, name: id, quantity: 1, rate: total, total, ...extra });
  const mk = (id: string, items: any[], extra: any = {}): any => {
    // the editor's own totals, so the document saved is what the return counts
    const base: any = { items, vatRate: 12.5, appliedTaxes: [{ id: "ptax-1", name: "Fiji VAT (12.5%)", type: "tax", rate: 12.5, rateType: "percentage", amount: 0 }], isTaxExempt: false, ...extra };
    const t = recalcDocumentTotals(base, items);
    return { id, type: "invoice", documentNumber: `INV-${id}`, businessId: "b1", clientId: "c1", currency: "FJD", issueDate: "2026-09-05", status: "sent", ...base, ...t };
  };
  const base = (docs: any[]): any => ({ userProfile: { defaultCurrency: "FJD" }, businesses: [{ id: "b1", name: "A", tin: "1" }], clients: [{ id: "c1", name: "C" }], documents: docs, expenses: [], transactions: [] });
  const ret = (docs: any[], basis: any = "invoice") => computeVatReturn(base(docs), { ...sep, basis });

  // Old documents (no line codes) give exactly the same figures as before
  const plain = mk("plain", [line("a", 1000), line("b", 500)]);
  assert.equal(plain.vatAmount, 187.5);
  const rp = ret([plain]);
  assert.equal(rp.sales.standardRated, 1500); assert.equal(rp.sales.outputVat, 187.5); assert.equal(rp.sales.zeroRatedOrExempt, 0);
  assert.equal(rp.lines.length, 1);

  // Mixed Standard and Zero-rated: VAT on the Standard line only, one return line per code, and they add up
  const mixed = mk("mixed", [line("a", 1000), line("b", 500, { vatCode: "zero_rated" })]);
  assert.equal(mixed.vatAmount, 125, "VAT only on the Standard line");
  assert.equal(mixed.total, 1625);
  const rm = ret([mixed]);
  assert.equal(rm.sales.standardRated, 1000); assert.equal(rm.sales.zeroRated, 500); assert.equal(rm.sales.outputVat, 125);
  assert.equal(rm.sales.count, 1, "still one sale");
  assert.equal(rm.lines.length, 2);
  assert.equal(rm.lines.reduce((s, l) => s + l.gross, 0), mixed.total, "the return lines add up to the document");
  assert.ok(rm.lines.some(l => /VAT code: Zero-rated/.test(l.note || "")) && rm.lines.some(l => /VAT code: Standard/.test(l.note || "")));
  assert.equal(rm.netVat, 125);
  // the editor's total and the return agree
  assert.equal(rm.sales.standardRated + rm.sales.zeroRated + rm.sales.outputVat, mixed.total);

  // A document discount is shared across the lines pro rata
  const disc = mk("disc", [line("a", 1000), line("b", 500, { vatCode: "zero_rated" })], { discount: { type: "percent", value: 10, timing: "before_tax", amount: 0 } });
  assert.equal(disc.vatAmount, 112.5, "10% off the Standard line's 1000");
  assert.equal(disc.total, 1500 - 150 + 112.5);
  const rd = ret([disc]);
  assert.equal(rd.sales.standardRated, 900); assert.equal(rd.sales.zeroRated, 450); assert.equal(rd.sales.outputVat, 112.5);
  assert.equal(rd.sales.standardRated + rd.sales.zeroRated + rd.sales.outputVat, disc.total);

  // Out of scope drops only that line's share
  const oos = mk("oos", [line("a", 1000), line("b", 400, { vatCode: "out_of_scope" })]);
  const ro = ret([oos]);
  assert.equal(ro.sales.standardRated, 1000); assert.equal(ro.sales.outOfScope, 400); assert.equal(ro.sales.outputVat, 125);
  assert.equal(ro.sales.zeroRatedOrExempt, 0);
  assert.equal(ro.lines.length, 1, "out of scope has no line on the return");
  assert.equal(ro.sales.count, 1);

  // Exempt line alongside a Standard one, with the document's own code as the default for lines with none
  const ex = mk("ex", [line("a", 1000), line("b", 300, { vatCode: "exempt" }), line("c", 200, { vatCode: "zero_rated" })]);
  const re = ret([ex]);
  assert.equal(re.sales.exempt, 300); assert.equal(re.sales.zeroRated, 200); assert.equal(re.sales.standardRated, 1000);
  assert.equal(re.sales.zeroRatedOrExempt, 500);

  // Payments basis: a part payment carries its share of every code
  const part = { ...mixed, id: "part", documentNumber: "INV-part", status: "partial", payments: [{ id: "p1", date: "2026-09-10", amount: mixed.total / 2, method: "Bank" }] };
  const rpart = ret([part], "payments");
  assert.equal(rpart.sales.standardRated, 500); assert.equal(rpart.sales.zeroRated, 250); assert.equal(rpart.sales.outputVat, 62.5);

  // Recoding between non-standard codes (or flagging a miss) never moves net VAT
  const recoded = (c: string) => mk("rc", [line("a", 1000), line("b", 500, { vatCode: c })]);
  for (const c of ["zero_rated", "exempt", "out_of_scope"]) assert.equal(ret([recoded(c)]).netVat, 125, c);

  // Costs passed on at cost stay out of every code
  const reimb = mk("re", [line("a", 1000), { id: "r", name: "Fuel", kind: "reimbursement", quantity: 1, rate: 100, total: 100, taxable: false }, line("b", 200, { vatCode: "zero_rated" })]);
  const rr = ret([reimb]);
  assert.equal(rr.sales.reimbursedNoVat, 100); assert.equal(rr.sales.standardRated, 1000); assert.equal(rr.sales.zeroRated, 200);

  // The printed summary appears only when there is more than one code
  assert.equal(vatCodeSummary(plain), null);
  assert.equal(vatCodeSummary(mk("one", [line("a", 100, { vatCode: "standard" })])), null);
  const sum = vatCodeSummary(mixed)!;
  assert.deepEqual(sum.map(x => [x.letter, x.net, x.vat]), [["S", 1000, 125], ["Z", 500, 0]]);
  assert.ok(hasMixedVatCodes(mixed) && !hasMixedVatCodes(plain));

  // Takings can be zero-rated or out of scope as well (Standard is the default)
  const tk = (extra: any) => ({ ...base([]), transactions: [{ id: "t", date: "2026-09-06", description: "Takings", amount: 112.5, takings: true, vatAmount: 12.5, businessId: "b1", ...extra }] });
  assert.equal(computeVatReturn(tk({}) as any, sep as any).sales.standardRated, 100);
  const zt = computeVatReturn(tk({ vatAmount: undefined, vatTreatment: "zero_rated" }) as any, sep as any);
  assert.equal(zt.sales.zeroRated, 112.5); assert.equal(zt.sales.outputVat, 0);
  const ot = computeVatReturn(tk({ vatAmount: undefined, vatTreatment: "out_of_scope" }) as any, sep as any);
  assert.equal(ot.sales.standardRated + ot.sales.zeroRatedOrExempt, 0);

  // A document marked "VAT was missed" is counted as entered and flagged
  const missed = { ...plain, id: "mi", documentNumber: "INV-mi", vatMissed: { at: "2026-09-30T00:00:00Z" } };
  const rmi = ret([missed]);
  assert.equal(rmi.sales.outputVat, 187.5); assert.equal(rmi.vatMissed.length, 1);
  assert.ok(rmi.warnings.some(w => /VAT was missed/.test(w)));
}
console.log("VAT return checks passed");

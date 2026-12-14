// Terms and conditions by document and kind (round 5, item 25). Run: npm run test:unit
import assert from "node:assert/strict";
import { cleanTerms, termsVersion, snapshotTerms, termsForSave, termsBlocks, hasRentalLine, publicTerms } from "../src/lib/terms";
import { generateDocumentPdf } from "../src/lib/pdfGenerator";

const terms = cleanTerms({
  quote: { services: "Services are quoted as shown.\r\nValid for 30 days.", rentals: "Kit stays ours. Return in good order.", summary: "Terms apply.\nSee the last page." },
  invoice: { services: "Pay in 14 days." },
  linkToRateCard: false, junk: 1
})!;
const biz: any = { id: "b1", name: "SLEDIEN", terms, rateCardToken: "tok" };
const service = { id: "1", name: "Edit", quantity: 1, rate: 100, total: 100, catalogueKind: "service" } as any;
const rental = { id: "2", name: "Boom", quantity: 1, rate: 50, total: 50, catalogueKind: "rental" } as any;

// cleaning: line endings, one-line summary, unknown keys dropped
assert.equal(terms.quote!.services, "Services are quoted as shown.\nValid for 30 days.");
assert.equal(terms.quote!.summary, "Terms apply. See the last page.");
assert.equal((terms as any).junk, undefined);
assert.equal(cleanTerms({ quote: { services: "   " } }), undefined);

// separate terms by document type; a receipt with none has none
assert.equal(snapshotTerms(biz, "invoice", [service])!.services, "Pay in 14 days.");
assert.equal(snapshotTerms(biz, "receipt", [service]), undefined);
assert.equal(snapshotTerms(biz, "credit_note", [service]), undefined);

// the rentals block prints only when the document has a rental line
assert.equal(snapshotTerms(biz, "quote", [service])!.rentals, undefined);
assert.equal(snapshotTerms(biz, "quote", [service, rental])!.rentals, "Kit stays ours. Return in good order.");
assert.equal(hasRentalLine([{ itemType: "equipment_rental" } as any]), true, "older lines with no Kind but equipment hire count");
assert.equal(hasRentalLine([service]), false);
assert.deepEqual(termsBlocks(snapshotTerms(biz, "quote", [service])).map(b => b.title), ["Terms and conditions"]);
assert.deepEqual(termsBlocks(snapshotTerms(biz, "quote", [service, rental])).map(b => b.title), ["Services", "Rentals"]);

// the version changes only when the words change, so it says which terms the client saw
const a = snapshotTerms(biz, "quote", [service])!, b = snapshotTerms(biz, "quote", [service, rental])!;
assert.match(a.version, /^T-[0-9a-f]{8}$/);
assert.notEqual(a.version, b.version, "different text, different version");
assert.equal(termsVersion({ services: "x" }), termsVersion({ services: "x" }));
assert.notEqual(termsVersion({ services: "x" }), termsVersion({ services: "y" }));

// the short version with a link: only the summary is kept, plus the rate card address
const linked = snapshotTerms({ ...biz, terms: { ...terms, linkToRateCard: true } }, "quote", [service], "https://x/?rates=tok")!;
assert.equal(linked.link, "https://x/?rates=tok"); assert.equal(linked.services, undefined); assert.equal(termsBlocks(linked).length, 0);
assert.equal(snapshotTerms({ ...biz, terms: { ...terms, linkToRateCard: true } }, "quote", [service])!.services !== undefined, true, "no rate card link, so the full terms are kept");
assert.equal(publicTerms(biz).services, terms.quote!.services);

// a document keeps the terms it was issued with; a draft takes the current ones
const issued: any = { status: "sent", terms: a };
assert.equal(termsForSave(issued, b), a);
assert.equal(termsForSave({ status: "draft", terms: a } as any, b), b);
assert.equal(termsForSave(null, b), b);

// the PDF gets a final terms page, and none without terms
const doc = (t: any): any => ({ id: "d", type: "quote", documentNumber: "QT-1", businessId: "b1", clientId: "c", issueDate: "2026-12-01", dueDate: "2027-01-01", items: [service], subtotal: 100, vatRate: 12.5, vatAmount: 12.5, total: 112.5, status: "sent", currency: "FJD", terms: t });
const pages = (t: any) => (generateDocumentPdf(doc(t), { ...biz, name: "SLEDIEN" } as any, { id: "c", name: "A" } as any, { defaultCurrency: "FJD" } as any) as any).getNumberOfPages();
assert.equal(pages(undefined), 1);
assert.equal(pages(a), 2, "summary near the total and one terms page");
assert.equal(pages(linked), 1, "the short version adds no page");
assert.ok(pages({ version: "T-1", services: "word ".repeat(3000) }) >= 3, "long terms run onto more pages");
console.log("terms ok");

// Quote expiry (items 81 to 87). Run: npm run test:unit
import assert from "node:assert/strict";
import { effectiveStatus, extendQuote } from "../src/lib/quoteStatus";
import { todayIn } from "../src/lib/retainers";
import { planChange } from "../src/lib/pendingChanges";

// Fiji is UTC+12: 2026-12-14 13:00 UTC is already 15 December in Fiji
const fijiMorning = new Date("2026-12-14T13:00:00Z");
assert.equal(todayIn("Pacific/Fiji", fijiMorning), "2026-12-15");
const q: any = { id: "q1", type: "quote", status: "sent", dueDate: "2026-12-14", documentNumber: "QT-2026-1000", issueDate: "2026-11-01", businessId: "b1", clientId: "c1", items: [], total: 100 };
assert.equal(effectiveStatus(q, "2026-12-14"), "sent", "valid until the end of its last day");
assert.equal(effectiveStatus(q, "2026-12-15"), "expired", "expired the Fiji day after");
assert.equal(effectiveStatus({ ...q, status: "accepted" }, "2026-12-20"), "accepted");
assert.equal(effectiveStatus({ ...q, status: "declined" }, "2026-12-20"), "declined");
assert.equal(effectiveStatus({ ...q, convertedToInvoiceId: "i1" }, "2026-12-20"), "sent", "a converted quote never expires");
assert.equal(effectiveStatus({ ...q, status: "draft" }, "2026-12-20"), "draft");

const ext = extendQuote(q, "2027-01-31");
assert.equal(ext.status, "sent"); assert.equal(ext.dueDate, "2027-01-31");

const data = (): any => ({
  userProfile: { defaultCurrency: "FJD" }, businesses: [{ id: "b1", name: "B" }], activeBusinessId: "b1", clients: [], services: [], projects: [],
  documents: [
    q, { ...q, id: "q25", documentNumber: "QT-2025-1", issueDate: "2025-10-01" },
    { ...q, id: "qa", documentNumber: "QT-A", status: "accepted" }, { ...q, id: "qc", documentNumber: "QT-C", convertedToInvoiceId: "i1" },
    { id: "i1", type: "invoice", status: "sent", documentNumber: "INV-1", issueDate: "2026-11-02", dueDate: "2026-12-01", businessId: "b1", clientId: "c1", items: [], total: 100 }
  ],
  expenses: [], transactions: []
});
const plan = (args: any) => planChange(data(), "quote_status", args);
const dec = plan({ documentId: "QT-2026-1000", status: "declined", reason: "No answer" });
assert.ok(dec.ok, dec.error); assert.equal(dec.data!.documents.find((d: any) => d.id === "q1")!.status, "declined");
assert.equal(dec.effects.ledgerNet.before, dec.effects.ledgerNet.after, "a quote is never money");
assert.equal(plan({ documentId: "q1", status: "cancelled" }).data!.documents.find((d: any) => d.id === "q1")!.status, "cancelled");
const again = plan({ documentId: "q1", status: "sent", validUntil: "2099-01-31" });
assert.ok(again.ok, again.error); assert.equal(again.data!.documents.find((d: any) => d.id === "q1")!.dueDate, "2099-01-31");
for (const [args, why] of [
  [{ documentId: "INV-1", status: "declined" }, "invoice"],
  [{ documentId: "qa", status: "declined" }, "accepted"],
  [{ documentId: "qc", status: "cancelled" }, "converted"],
  [{ documentId: "q25", status: "declined" }, "2025"],
  [{ documentId: "q1", status: "sent" }, "no date"],
  [{ documentId: "q1", status: "sent", validUntil: "2020-01-01" }, "past date"],
  [{ documentId: "nope", status: "declined" }, "missing"],
  [{ documentId: "q1", status: "paid" }, "bad status"]
] as [any, string][]) assert.equal(plan(args).ok, false, `refused: ${why}`);
const decl = { ...data(), documents: data().documents.map((d: any) => d.id === "q1" ? { ...d, status: "declined" } : d) };
assert.equal(planChange(decl, "quote_status", { documentId: "q1", status: "declined" }).ok, false, "no-op refused");
console.log("quoteExpiry tests passed");

// Nothing here may email a client: the quote status code and the pending change never import an email sender.
import fs from "node:fs";
for (const f of ["src/lib/quoteStatus.ts", "src/lib/pendingChanges.ts"]) assert.ok(!/email|sendgrid|resend|notify/i.test(fs.readFileSync(f, "utf8").replace(/Nothing is emailed|never emails|emailed/gi, "")), f + " has no email code");
console.log("quoteExpiry: no email code");

// The demo workspace is made up, consistent, current and never before 2026. Run: npm run test:unit
import assert from "node:assert/strict";
import { buildDemoWorkspace, DEMO_BUSINESS_ID } from "../src/lib/demoWorkspace";

const a: any = buildDemoWorkspace("2027-01-10"), b: any = buildDemoWorkspace("2027-01-10");
assert.deepEqual(a, b, "the same day gives the same workspace");
assert.equal(a.demo, true); assert.equal(a.activeBusinessId, DEMO_BUSINESS_ID);

const ids = (l: any[]) => l.map(x => x.id); const unique = (l: any[]) => new Set(ids(l)).size === l.length;
for (const list of ["clients", "services", "documents", "transactions", "expenses"]) assert.ok(unique(a[list]), `${list} ids are unique`);
assert.ok(a.documents.length >= 12 && a.clients.length >= 5 && a.expenses.length >= 10);

// Money adds up
for (const d of a.documents) {
  assert.equal(Math.round(d.subtotal * 100), Math.round(d.items.reduce((s: number, l: any) => s + l.total, 0) * 100), `${d.documentNumber} subtotal`);
  assert.equal(Math.round((d.subtotal + d.vatAmount) * 100), Math.round(d.total * 100), `${d.documentNumber} total`);
  assert.ok(a.clients.some((c: any) => c.id === d.clientId), "client exists");
  if (d.type === 'invoice') assert.equal(Math.round((d.amountPaid + d.balanceDue) * 100), Math.round(d.total * 100), `${d.documentNumber} paid + due`);
  for (const p of d.payments || []) { const t = a.transactions.find((x: any) => x.id === p.transactionId); assert.ok(t && t.amount === p.amount && t.documentId === d.id, "payment has its ledger line"); }
}
assert.ok(a.documents.some((d: any) => d.status === "paid") && a.documents.some((d: any) => d.status === "partial") && a.documents.some((d: any) => d.status === "sent") && a.documents.some((d: any) => d.type === "quote"));
assert.equal(new Set(a.documents.filter((d: any) => d.type === "invoice").map((d: any) => d.documentNumber)).size, 12);

// Nothing real, nothing before 2026, and it moves with the date
const text = JSON.stringify(a);
assert.ok(!/@(gmail|yahoo|hotmail|outlook)\./.test(text), "no real addresses");
for (const d of a.documents) assert.ok(d.issueDate >= "2026-01-01" && d.dueDate >= "2026-01-01");
for (const e of a.expenses) assert.ok(e.date >= "2026-01-01");
const early: any = buildDemoWorkspace("2026-02-01");
assert.ok(early.documents.every((d: any) => d.issueDate >= "2026-01-01"), "a date near the start still stays in 2026");
assert.notEqual(buildDemoWorkspace("2027-03-01").documents[0].issueDate, a.documents[0].issueDate);
console.log("demo workspace ok");

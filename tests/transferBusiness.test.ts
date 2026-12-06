// Unit tests for moving a business between accounts. Run: npm run test:unit
import assert from "node:assert/strict";
import { cannotTransfer, planTransfer } from "../src/lib/transferBusiness";

const mk = (): any => ({
  userProfile: {}, activeBusinessId: "b1",
  businesses: [{ id: "b1", name: "Keep Co", isPrimary: true }, { id: "b2", name: "Sledien", isPrimary: false }],
  clients: [{ id: "c-only", name: "Only" }, { id: "c-both", name: "Both" }, { id: "c-keep", name: "Keep" }],
  documents: [
    { id: "d1", businessId: "b2", clientId: "c-only", status: "paid", projectId: "p1" },
    { id: "d2", businessId: "b2", clientId: "c-both", status: "draft" },
    { id: "d3", businessId: "b1", clientId: "c-both", status: "sent" },
    { id: "d4", businessId: "b1", clientId: "c-keep", status: "sent" }
  ],
  projects: [{ id: "p1", businessId: "b2", clientId: "c-only" }],
  services: [{ id: "s1", businessId: "b2" }, { id: "s2", businessId: "b1" }],
  expenses: [{ id: "e1", businessId: "b2" }], transactions: [{ id: "t1", businessId: "b2", expenseId: "e1" }, { id: "t2", businessId: "b1" }],
  payRuns: [{ id: "r1", businessId: "b2", expenseIds: ["e1"] }]
});
const dest = (): any => ({ userProfile: {}, activeBusinessId: "x1", businesses: [{ id: "x1", name: "Theirs", isPrimary: true }], clients: [{ id: "c-x", name: "X" }], documents: [{ id: "dx", businessId: "x1" }], services: [], deletedIds: { documents: ["d1"], clients: ["zzz"] } });
let n = 0; const newId = () => `new${++n}`;

assert.match(cannotTransfer({ ...mk(), businesses: [mk().businesses[0]] }, "b1")!, /only business/);
assert.match(cannotTransfer(mk(), "nope")!, /no longer exists/);

const p = planTransfer(mk(), dest(), "b2", newId);
// The recipient gets the business, its records and the clients they use, and their main business is unchanged
const tb: any[] = p.toSet.businesses as any;
assert.deepEqual(tb.map(b => b.id), ["x1", "b2"]); assert.equal(tb[1].isPrimary, false); assert.equal(tb[0].isPrimary, true);
assert.deepEqual((p.toSet.documents as any[]).map(d => d.id), ["dx", "d1", "d2"]);
assert.deepEqual((p.toSet.clients as any[]).map(c => c.id), ["c-x", "c-only", "c-both"], "used clients are copied, unrelated ones are not");
assert.deepEqual((p.toSet.services as any[]).map(s => s.id), ["s1"]); assert.deepEqual((p.toSet.payRuns as any[]).map(s => s.id), ["r1"]);
assert.equal((p.toSet.projects as any[]).length, 1);
assert.deepEqual(p.toSet.deletedIds, { clients: ["zzz"] }, "an old tombstone cannot hide what arrives");
// The sender keeps its other business, shared clients stay, and tombstones are written
const fb: any[] = p.fromSet.businesses as any;
assert.deepEqual(fb.map(b => b.id), ["b1"]); assert.equal(p.fromSet.activeBusinessId, undefined, "their active business was not the moved one");
assert.deepEqual((p.fromSet.clients as any[]).map(c => c.id), ["c-both", "c-keep"], "a client shared with another business stays");
assert.deepEqual((p.fromSet.documents as any[]).map(d => d.id), ["d3", "d4"]);
assert.deepEqual((p.fromSet.deletedIds as any).documents, ["d1", "d2"]); assert.deepEqual((p.fromSet.deletedIds as any).businesses, ["b2"]);
assert.deepEqual(p.movedClients, [["c-only", "c-only"]], "only the client used nowhere else moves"); assert.deepEqual(p.movedDocuments, [["d1", "d1"], ["d2", "d2"]]);
assert.deepEqual(p.counts, { clients: 2, documents: 2, other: 5 }); assert.equal(p.newBusinessId, "b2"); assert.deepEqual(p.idMap, {});

// Clashing ids are renamed, and the records that point at them follow
n = 0;
const d2: any = dest(); d2.businesses.push({ id: "b2", name: "Other b2" }); d2.documents.push({ id: "d1", businessId: "x1" }); d2.clients.push({ id: "c-only", name: "Clash" }); d2.expenses = [{ id: "e1", businessId: "x1" }];
const q = planTransfer(mk(), d2, "b2", newId);
assert.notEqual(q.newBusinessId, "b2"); const nb = q.newBusinessId;
const moved: any = Object.fromEntries(["documents", "projects", "transactions", "payRuns", "expenses", "clients"].map(l => [l, q.toSet[l]]));
assert.ok(moved.documents.some((d: any) => d.id === q.idMap.d1 && d.businessId === nb && d.clientId === q.idMap["c-only"] && d.projectId === "p1"), "document renamed, pointing at the renamed client");
assert.ok(moved.transactions.some((t: any) => t.expenseId === q.idMap.e1 && t.businessId === nb));
assert.deepEqual(moved.payRuns[0].expenseIds, [q.idMap.e1], "lists of ids follow too");
assert.ok(moved.expenses.some((e: any) => e.id === "e1" && e.businessId === "x1"), "their own expense is untouched");
assert.ok(moved.clients.some((c: any) => c.id === q.idMap["c-only"]) && moved.clients.some((c: any) => c.name === "Clash"), "both clients exist");
assert.deepEqual(q.movedDocuments.find(m => m[0] === "d1"), ["d1", q.idMap.d1]);

// Moving their active business moves the sender's active business to another one
const m: any = mk(); m.activeBusinessId = "b2";
assert.equal(planTransfer(m, dest(), "b2", newId).fromSet.activeBusinessId, "b1");
// Inputs are not changed
assert.equal(m.businesses.length, 2); assert.equal(m.documents.length, 4);
console.log("transferBusiness tests passed");

// Unit tests for deleting a business. Run: npm run test:unit
import assert from "node:assert/strict";
import { removeBusiness, businessFootprint, cannotRemove, applyDeletedIds, mergeDeletedIds } from "../src/lib/removeBusiness";

const data: any = {
  userProfile: {}, activeBusinessId: "demo",
  businesses: [{ id: "real", name: "Street Level", isPrimary: false }, { id: "demo", name: "Bula Tech", isPrimary: true }, { id: "demo2", name: "Nadi Cloud" }],
  clients: [{ id: "c-real" }, { id: "c-demo" }, { id: "c-both" }, { id: "c-none" }],
  documents: [
    { id: "d1", businessId: "real", clientId: "c-real", status: "paid" },
    { id: "d2", businessId: "demo", clientId: "c-demo", status: "sent" },
    { id: "d3", businessId: "demo", clientId: "c-both", status: "draft" },
    { id: "d4", businessId: "real", clientId: "c-both", status: "draft" }
  ],
  services: [{ id: "s1", businessId: "demo" }, { id: "s2", businessId: "real" }, { id: "s3" }],
  expenses: [{ id: "e1", businessId: "demo" }],
  transactions: [{ id: "t1", businessId: "demo" }, { id: "t2", businessId: "real" }],
  suppliers: [{ id: "sup1", businessId: "demo" }]
};

const f = businessFootprint(data, "demo");
assert.deepEqual(f, { clients: 1, documents: 2, other: 4, issued: 1 }, "footprint counts its records, only-its clients and issued documents");

const next = removeBusiness(data, "demo");
assert.deepEqual(next.businesses.map(b => b.id), ["real", "demo2"]);
assert.equal(next.businesses[0].isPrimary, true, "a new primary is chosen");
assert.equal(next.activeBusinessId, "real", "switches away from the deleted business");
assert.deepEqual(next.documents.map(d => d.id), ["d1", "d4"]);
assert.deepEqual(next.services.map(s => s.id), ["s2", "s3"], "unassigned services stay");
assert.deepEqual(next.clients.map(c => c.id), ["c-real", "c-both", "c-none"], "only clients it alone worked with go");
assert.deepEqual(next.expenses, []); assert.deepEqual(next.transactions!.map(t => t.id), ["t2"]); assert.deepEqual(next.suppliers, []);
assert.deepEqual(next.deletedIds!.businesses, ["demo"]);
assert.deepEqual(next.deletedIds!.documents, ["d2", "d3"]);
assert.deepEqual(next.deletedIds!.clients, ["c-demo"]);
assert.equal(data.businesses.length, 3, "input untouched");

const both = removeBusiness(next, "demo2");
assert.deepEqual(both.businesses.map(b => b.id), ["real"]);
assert.deepEqual(both.deletedIds!.businesses, ["demo", "demo2"], "tombstones accumulate");
assert.match(cannotRemove(both, "real")!, /only business/);
assert.throws(() => removeBusiness(both, "real"), /only business/);

// An older copy on another device can't bring them back.
const stale = { businesses: data.businesses, documents: data.documents, clients: data.clients };
const cleaned = applyDeletedIds(stale, both.deletedIds);
assert.deepEqual(cleaned.businesses.map((b: any) => b.id), ["real"]);
assert.deepEqual(cleaned.documents.map((d: any) => d.id), ["d1", "d4"]);
assert.deepEqual(mergeDeletedIds({ businesses: ["a"] }, { businesses: ["a", "b"], clients: ["c"] }), { businesses: ["a", "b"], clients: ["c"] });

console.log("removeBusiness tests passed");

// A single deleted line (e.g. a Ledger entry) stays deleted when the cloud copy, which still holds it, is merged in.
import { withDeletionMarkers } from "../src/lib/removeBusiness";
import { mergeCRMData } from "../src/lib/db";
{
  const before: any = { transactions: [{ id: "t1" }, { id: "t2" }], expenses: [{ id: "e1" }] };
  const after: any = { ...before, transactions: [{ id: "t2" }] };
  const marked = withDeletionMarkers(before, after);
  assert.deepEqual(marked.deletedIds!.transactions, ["t1"], "a deleted Ledger line leaves a marker");
  assert.equal(withDeletionMarkers(before, before), before, "no deletion, nothing changes");
  const cloud: any = { transactions: [{ id: "t1" }, { id: "t2" }], expenses: [{ id: "e1" }], businesses: [{ id: "b" }], clients: [] };
  const merged = mergeCRMData({ ...marked, businesses: [{ id: "b" }], clients: [] } as any, cloud);
  assert.deepEqual(merged.transactions!.map(t => t.id), ["t2"], "the cloud's older copy can't bring it back");
  // Undo puts it back: the marker goes, so it is kept.
  const undone = withDeletionMarkers(marked, { ...marked, transactions: [{ id: "t1" }, { id: "t2" }] } as any);
  assert.deepEqual(undone.deletedIds?.transactions || [], [], "an undone delete loses its marker");
  console.log("deletion marker tests passed");
}

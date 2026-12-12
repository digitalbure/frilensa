// The sample businesses old versions seeded (dir-biz-1…8) never come back, from any route. Run: npm run test:unit
import assert from "node:assert/strict";
import { dropRetiredDemo } from "../src/lib/retiredDemo";
import { normalizeWorkspace } from "../src/lib/normalizeWorkspace";
import { INITIAL_CRM_DATA } from "../src/data/mockData";
import { mergeCRMData } from "../src/lib/db";

// Nothing in a new workspace is a sample record.
assert.deepEqual(INITIAL_CRM_DATA.businesses.filter(b => /^dir-/.test(b.id)), []);
assert.deepEqual(INITIAL_CRM_DATA.directoryBusinesses || [], []);
assert.deepEqual(INITIAL_CRM_DATA.directoryBookings || [], []);

const demo = Array.from({ length: 8 }, (_, i) => ({ id: `dir-biz-${i + 1}`, name: `Demo ${i + 1}` }));
const mine: any = { id: "biz-1", name: "SLEDIEN" };
const old: any = {
  userProfile: {}, activeBusinessId: "dir-biz-3", businesses: [mine, ...demo], clients: [], documents: [{ id: "d1", businessId: "dir-biz-2" }, { id: "d2", businessId: "biz-1" }],
  directoryBusinesses: demo, directoryBookings: [{ id: "bk-101", businessId: "dir-biz-1" }, { id: "x", businessId: "biz-1" }], services: [], transactions: [], expenses: []
};
const out: any = dropRetiredDemo(old);
assert.deepEqual(out.businesses.map((b: any) => b.id), ["biz-1"]);
assert.equal(out.activeBusinessId, "biz-1");
assert.deepEqual(out.documents.map((d: any) => d.id), ["d2"]);
assert.deepEqual(out.directoryBusinesses, []);
assert.deepEqual(out.directoryBookings.map((b: any) => b.id), ["x"]);
const clean: any = { businesses: [mine], documents: [] };
assert.equal(dropRetiredDemo(clean), clean, "nothing to drop: same object");
// Never leaves a person with no business.
assert.equal(dropRetiredDemo({ businesses: demo } as any).businesses.length, 8);
// An old device's copy merged back in, and a normal load, both lose them.
assert.deepEqual((normalizeWorkspace(old) as any).businesses.map((b: any) => b.id), ["biz-1"]);
const merged = normalizeWorkspace(mergeCRMData({ ...old, businesses: [mine] } as any, { businesses: [mine, ...demo], clients: [] } as any));
assert.deepEqual(merged.businesses.map(b => b.id), ["biz-1"]);
console.log("retiredDemo tests passed");

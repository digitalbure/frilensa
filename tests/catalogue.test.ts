import assert from "node:assert/strict";
import { kindOf, filterCatalogue, countsByKind, setArchived, bulkPatch, recentFirst, recentItemIds, categoriesOf, UNCATEGORISED } from "../src/lib/catalogue";

const mk = (id: string, name: string, extra: any = {}): any => ({ id, name, description: "", rate: 100, unit: "Day", ...extra });
const list = [
  mk("a", "Sound day", { itemType: "labor", category: "Crew" }),
  mk("b", "Boom pole", { itemType: "equipment_rental", category: "Audio kit", serialNumber: "SN-44" }),
  mk("c", "Cable", { itemType: "parts", category: "Audio kit" }),
  mk("d", "Taxi", { itemType: "disbursement" }),
  mk("e", "Synced mic", { gear: { source: "packer_tools", externalId: "9" } }),
  mk("f", "Day package", { kind: "package", category: "Crew" }),
  mk("g", "Old thing", { isActive: false, category: "Crew" })
];
assert.deepEqual(list.map(kindOf), ["service", "rental", "product", "passthrough", "rental", "package", "service"]);
assert.equal(kindOf(mk("x", "n", { kind: "product", itemType: "labor" })), "product", "a chosen kind wins");

const active = filterCatalogue(list, { status: "active" });
assert.equal(active.length, 6);
assert.deepEqual(filterCatalogue(list, { status: "archived" }).map(s => s.id), ["g"]);
assert.deepEqual(filterCatalogue(list, { status: "active", kind: "rental" }).map(s => s.id), ["b", "e"]);
assert.deepEqual(filterCatalogue(list, { status: "active", category: "Audio kit" }).map(s => s.id), ["b", "c"]);
assert.deepEqual(filterCatalogue(list, { status: "active", category: UNCATEGORISED }).map(s => s.id), ["d", "e"]);
assert.deepEqual(filterCatalogue(list, { status: "active", search: "sn-44" }).map(s => s.id), ["b"], "search finds the serial number");
assert.deepEqual(categoriesOf(list), ["Audio kit", "Crew", UNCATEGORISED]);
const counts = countsByKind(list);
assert.equal(counts.all, 6); assert.equal(counts.rental, 2); assert.equal(counts.service, 1);
assert.equal(countsByKind(list, "archived").all, 1);

// Archiving never deletes; restoring brings it back.
const arch = setArchived(list, ["a", "b"], true);
assert.equal(arch.length, list.length);
assert.equal(filterCatalogue(arch, { status: "active" }).length, 4);
assert.equal(filterCatalogue(setArchived(arch, ["a"], false), { status: "active" }).length, 5);

// Bulk changes touch only the chosen items and only the allowed fields.
const patched = bulkPatch(list, ["c", "d"], { category: "  Extras ", kind: "product", showOnRateCard: false });
assert.equal(patched.find(s => s.id === "c")!.category, "Extras");
assert.equal(patched.find(s => s.id === "d")!.kind, "product");
assert.equal(patched.find(s => s.id === "a")!.category, "Crew");
assert.equal(patched.find(s => s.id === "c")!.rate, 100, "price untouched");
assert.equal(bulkPatch(list, ["a"], { category: "" }).find(s => s.id === "a")!.category, undefined);

// Recents first in the picker.
const docs = [{ issueDate: "2026-10-01", items: [{ itemId: "c" }, { itemId: "a" }] }, { issueDate: "2026-11-01", items: [{ itemId: "b" }, { itemId: "a" }] }];
assert.deepEqual(recentItemIds(docs), ["b", "a", "c"]);
assert.deepEqual(recentFirst(active, recentItemIds(docs)).map(s => s.id).slice(0, 3), ["b", "a", "c"]);
console.log("catalogue ok");

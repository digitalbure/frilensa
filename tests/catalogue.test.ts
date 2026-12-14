import assert from "node:assert/strict";
import { kindOf, filterCatalogue, countsByKind, setArchived, bulkPatch, recentFirst, recentItemIds, categoriesOf, packageLines, packageSubtotal, groupLines, incomeByKind, UNCATEGORISED } from "../src/lib/catalogue";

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

// Packages: each item its own line under the package's name, at the items' prices today (before VAT).
const pk = mk("pk", "Documentary Sound Day", { kind: "package", packageItems: [{ serviceId: "a", quantity: 1 }, { serviceId: "b", quantity: 2 }, { serviceId: "gone", quantity: 1 }] });
const all = [...list, pk];
const lines = packageLines(pk, all, 12.5, "x");
assert.equal(lines.length, 2, "an item that no longer exists is skipped");
assert.deepEqual(lines.map(l => l.name), ["Sound day", "Boom pole"]);
assert.ok(lines.every(l => l.groupName === "Documentary Sound Day"));
assert.equal(lines[1].total, 200);
assert.equal(lines[0].catalogueKind, "service");
assert.equal(lines[1].catalogueKind, "rental");
assert.equal(packageSubtotal(pk, all, 12.5), 300);
// A VAT-inclusive item enters the package ex-VAT.
const inc = [mk("a", "Sound day", { rate: 112.5, priceIncludesVat: true }), mk("p2", "P", { kind: "package", packageItems: [{ serviceId: "a", quantity: 2 }] })];
assert.equal(packageSubtotal(inc[1], inc, 12.5), 200);
// Changing an item's price changes the next package added, not lines already made.
const made = packageLines(pk, all, 12.5, "x");
const repriced = all.map(s => s.id === "a" ? { ...s, rate: 150 } : s);
assert.equal(made[0].rate, 100);
assert.equal(packageLines(pk, repriced, 12.5, "y")[0].rate, 150);

// Grouping lines under headings with subtotals.
const g = groupLines([{ groupName: "P", total: 100 }, { groupName: "P", total: 50 }, { total: 20 }, { groupName: "Q", total: 5 }] as any);
assert.deepEqual(g.map(x => [x.heading, x.lines.length, x.subtotal]), [["P", 2, 150], [undefined, 1, undefined], ["Q", 1, 5]]);

// Income by kind and category: invoice lines in the period, ex-VAT, credit notes negative, foreign at their rate, drafts left out.
const inv = (extra: any) => ({ type: "invoice", status: "paid", issueDate: "2026-11-05", businessId: "b1", currency: "FJD", items: [], ...extra });
const rep = incomeByKind([
  inv({ items: [{ itemId: "a", total: 1000, category: "Crew" }, { itemId: "b", total: 400, catalogueKind: "rental" }] }),
  inv({ currency: "AUD", exchangeRate: 1.5, items: [{ itemId: "a", total: 100 }] }),
  inv({ type: "credit_note", items: [{ itemId: "a", total: 200 }] }),
  inv({ status: "draft", items: [{ itemId: "a", total: 9999 }] }),
  inv({ issueDate: "2025-01-01", items: [{ itemId: "a", total: 9999 }] }),
  inv({ items: [{ name: "reimb", kind: "reimbursement", total: 77 }, { name: "custom", total: 30 }] }),
], list, "2026-01-01", "2026-12-31", { homeCurrency: "FJD", businessId: "b1" });
const byKind = Object.fromEntries(rep.kinds.map(r => [r.key, r.net]));
assert.equal(byKind.service, 1000 + 150 - 200 + 30);
assert.equal(byKind.rental, 400);
assert.equal(rep.net, 1380);
assert.equal(rep.categories.find(r => r.key === "Crew")?.net, 1000 + 150 - 200, "category from the line, else the item");
console.log("catalogue ok");

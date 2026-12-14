import assert from "node:assert/strict";
import { suggestFor, migrationProposals, applyMigration, ruleFor, mergeRules, parseCsv, planImport, applyImport } from "../src/lib/catalogueMigration";

const mk = (id: string, name: string, extra: any = {}): any => ({ id, name, description: "", rate: 100, unit: "Day", ...extra });

// Suggestions from the name
assert.equal(suggestFor({ name: "Sennheiser MKH 416 shotgun mic" }).kind, "rental");
assert.equal(suggestFor({ name: "Sennheiser MKH 416 shotgun mic" }).category, "Audio kit");
assert.equal(suggestFor({ name: "Taxi to Nadi" }).kind, "passthrough");
assert.equal(suggestFor({ name: "Documentary Sound Day package" }).kind, "package");
assert.equal(suggestFor({ name: "Sound recordist, shoot day" }).kind, "service");
assert.equal(suggestFor({ name: "Mystery thing" }).kind, "service");
assert.equal(suggestFor({ name: "Anything", gear: { source: "packer_tools" } }).kind, "rental");
assert.equal(suggestFor({ name: "Boom pole" }, [{ word: "boom", kind: "product" }]).kind, "product", "a remembered rule wins");

// Migration: only items with no Kind, only proposals until confirmed, never prices
const list = [mk("a", "Boom pole"), mk("b", "Taxi"), mk("c", "Old", { kind: "service" }), mk("d", "Archived mic", { isActive: false })];
const props = migrationProposals(list);
assert.deepEqual(props.map(p => p.id), ["a", "b"], "chosen Kinds and archived items are left alone");
assert.equal(JSON.stringify(list).includes('"kind":"rental"'), false, "proposing changes nothing");
const done = applyMigration(list, [{ id: "a", kind: "rental", category: "Audio kit" }, { id: "c", kind: "product" }]);
assert.equal(done[0].kind, "rental");
assert.equal(done[0].category, "Audio kit");
assert.equal(done[0].rate, 100, "price untouched");
assert.equal(done[2].kind, "service", "an item with a Kind is not changed");
assert.equal(applyMigration([mk("e", "X", { category: "Mine" })], [{ id: "e", kind: "rental", category: "Other" }])[0].category, "Mine", "an existing category is kept");

// Rules
const rule = ruleFor("Taxi to Nadi", "passthrough", "Travel and costs");
assert.equal(rule?.word, "taxi");
assert.equal(mergeRules([{ word: "taxi", kind: "service" }], [rule!]).length, 1);

// CSV
assert.deepEqual(parseCsv('name,rate\n"Mic, wireless",25.5\n\n"He said ""hi""",3\r\n'), [["name", "rate"], ["Mic, wireless", "25.5"], ['He said "hi"', "3"]]);
const csv = "Name,Day Rate,Unit,Category,Serial,SKU\nBoom pole,25,Day,Audio kit,SN1,PT-1\nTaxi,40,Trip,,,PT-2\nSound day,900,Day,,,\nBoom pole again,25,Day,,,PT-1\nBad price,abc,Day,,,";
const plan = planImport(csv, [], "csv");
assert.equal(plan.rows.length, 4, "a repeated SKU is read once");
assert.deepEqual(plan.rows.map(r => r.kind), ["rental", "passthrough", "service", "service"]);
assert.ok(plan.rows[3].problem, "an unreadable price is flagged");
assert.equal(planImport("nothing", [], "csv").problem?.includes("no rows"), true);
assert.equal(planImport("a,b\n1,2", [], "csv").problem?.includes("name"), true);

// Import adds, and a second import updates the same items instead of duplicating them
let n = 0;
const first = applyImport([], plan.rows, "csv", "b1", () => `new-${n++}`);
assert.equal(first.added, 4);
assert.equal(first.services[0].source?.itemId, "pt-1");
assert.equal(first.services[0].kind, "rental");
const again = planImport("name,rate,sku\nBoom pole,30,PT-1\nNew thing,5,PT-9", first.services, "csv");
assert.deepEqual(again.rows.map(r => r.action), ["update", "add"]);
const second = applyImport(first.services.map(s => s.id === "new-0" ? { ...s, kind: "product" as const, category: "Mine" } : s), again.rows, "csv", "b1", i => `n2-${i}`);
assert.equal(second.updated, 1);
assert.equal(second.added, 1);
const upd = second.services.find(s => s.id === "new-0")!;
assert.equal(upd.rate, 30, "the price follows the file");
assert.equal(upd.kind, "product", "the Kind you chose is kept");
assert.equal(upd.category, "Mine");
assert.equal(second.services.length, 5);
console.log("catalogueMigration ok");

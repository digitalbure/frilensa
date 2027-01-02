// Folders, statuses, tags, search and filters for campaigns. Run: npm run test:unit
import assert from "node:assert/strict";
import { allTags, cleanFolderName, cleanStatus, cleanTags, duplicateBrief, effectiveStatus, filterCampaigns, folderCounts, folderOrder, folderPath, folderProblem, NO_FOLDER, sortCampaigns, suggestedStatus, type Folder, type OrgRow } from "../packages/marketing-core/src/marketingOrganise";

const F = (id: string, name: string, parentId?: string): Folder => ({ id, name, parentId, createdAt: "2027-01-01" });
const folders = [F("a", "Launch"), F("b", "Kava"), F("c", "Facebook", "a"), F("d", "Archive 2026")];
const row = (slug: string, name: string, extra: Partial<OrgRow> = {}, brief: Partial<OrgRow["brief"]> = {}): OrgRow => ({ slug, createdAt: `2027-01-0${slug.length}`, brief: { name, channels: ["facebook"], startDate: "2027-01-11", weeks: 2, ...brief }, ...extra });
const rows = [
  row("r1", "Kava Bill: know before you grow", { folderId: "b", tags: ["kava", "vat"], status: "live", signups: { total: 5 } }, { notes: "receipts and invoices", channels: ["facebook", "linkedin"] }),
  row("r22", "Sign-ups push", { folderId: "c", signups: { total: 9 } }),
  row("r333", "Old idea", { status: "idea", archivedAt: "2027-01-05", folderId: "a" }),
  row("r4444", "Unfiled one"),
];

// Names, tags and statuses are cleaned
assert.equal(cleanFolderName("  Big   launch  "), "Big launch"); assert.equal(cleanFolderName(5), ""); assert.equal(cleanFolderName("x".repeat(90)).length, 60);
assert.deepEqual(cleanTags("Kava, VAT , kava,  Éclair!!, "), ["kava", "vat", "eclair"]);
assert.equal(cleanTags(Array.from({ length: 20 }, (_, i) => `t${i}`)).length, 8); assert.deepEqual(cleanTags(["a".repeat(50)]), ["a".repeat(24)]); assert.deepEqual(cleanTags(5), []);
assert.equal(cleanStatus("live"), "live"); assert.equal(cleanStatus("nope"), undefined);

// Folder rules: names, parents, one level deep, no clashes
assert.equal(folderProblem(folders, { name: "" }), "Give the folder a name.");
assert.match(folderProblem(folders, { name: "launch" })!, /already a folder/, "same name at the same level, any case");
assert.equal(folderProblem(folders, { name: "Launch", parentId: "b" }), null, "the same name inside another folder is fine");
assert.match(folderProblem(folders, { name: "Deep", parentId: "c" })!, /one level deep/);
assert.match(folderProblem(folders, { name: "X", parentId: "zzz" })!, /doesn't exist/);
assert.match(folderProblem(folders, { id: "a", name: "Launch", parentId: "a" })!, /inside itself/);
assert.match(folderProblem(folders, { id: "a", name: "Launch", parentId: "b" })!, /folders inside it/, "a folder holding folders can't move inside another");
assert.equal(folderProblem(folders, { id: "a", name: "Launch" }), null, "renaming to itself is fine");
assert.match(folderProblem(Array.from({ length: 100 }, (_, i) => F(`f${i}`, `F${i}`)), { name: "More" })!, /up to 100/);
assert.equal(folderPath(folders, "c"), "Launch / Facebook"); assert.equal(folderPath(folders, "zzz"), "");
assert.deepEqual(folderOrder(folders).map(f => f.id), ["d", "b", "a", "c"], "top level by name, each followed by its own");

// Filters
const ids = (r: OrgRow[]) => r.map(x => x.slug);
assert.deepEqual(ids(filterCampaigns(rows, {}, folders)), ["r1", "r22", "r4444"], "archived hidden by default");
assert.deepEqual(ids(filterCampaigns(rows, { archived: "archived" }, folders)), ["r333"]);
assert.equal(filterCampaigns(rows, { archived: "all" }, folders).length, 4);
assert.deepEqual(ids(filterCampaigns(rows, { folder: "a" }, folders)), ["r22"], "a folder includes the folders inside it (archived stay hidden)");
assert.deepEqual(ids(filterCampaigns(rows, { folder: NO_FOLDER }, folders)), ["r4444"]);
assert.deepEqual(ids(filterCampaigns(rows, { status: "live" }, folders)), ["r1"]);
assert.deepEqual(ids(filterCampaigns(rows, { status: "planned" }, folders)), ["r22", "r4444"], "no status counts as planned");
assert.deepEqual(ids(filterCampaigns(rows, { tag: "vat" }, folders)), ["r1"]);
assert.deepEqual(ids(filterCampaigns(rows, { channel: "linkedin" }, folders)), ["r1"]);
assert.deepEqual(ids(filterCampaigns(rows, { query: "receipts kava" }, folders)), ["r1"], "words match name, notes, tags and folder");
assert.deepEqual(ids(filterCampaigns(rows, { query: "launch facebook" }, folders)), ["r22"], "the folder path is searchable");
assert.deepEqual(ids(filterCampaigns(rows, { query: "nothing like this" }, folders)), []);
assert.deepEqual(ids(filterCampaigns([row("g", "Ghost", { folderId: "deleted" })], { folder: NO_FOLDER }, folders)), ["g"], "a campaign whose folder is gone counts as unfiled");

// Counts, tags, sort, status hint
assert.deepEqual(folderCounts(rows, folders), { [NO_FOLDER]: 1, "": 3, a: 1, b: 1, c: 1, d: 0 });
assert.deepEqual(allTags(rows), ["kava", "vat"]);
assert.deepEqual(ids(sortCampaigns(rows, "signups")).slice(0, 2), ["r22", "r1"]); assert.equal(sortCampaigns(rows, "name")[0].brief.name, "Kava Bill: know before you grow");
assert.equal(effectiveStatus(rows[1]), "planned");
assert.equal(suggestedStatus(rows[0], "2027-01-05"), "planned"); assert.equal(suggestedStatus(rows[0], "2027-01-15"), "live"); assert.equal(suggestedStatus(rows[0], "2027-02-01"), "done");

// A duplicate keeps the plan and changes the name (and date)
const d = duplicateBrief({ name: "Kava Bill", startDate: "2027-01-11", weeks: 2, features: ["f1"] }, { startDate: "2027-03-01" });
assert.deepEqual(d, { name: "Kava Bill (copy)", startDate: "2027-03-01", weeks: 2, features: ["f1"] });
assert.equal(duplicateBrief({ name: "K", startDate: "2027-01-11" }, { name: "  Second run " }).name, "Second run");
console.log("marketing organise ok");

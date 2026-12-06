// Unit tests for the data export maths. Run: npm run test:unit
import assert from "node:assert/strict";
import { EXPORT_COLLECTIONS, buildExport, daysSince, exportDue, scrub, workspaceFromFile } from "../src/lib/dataExport";

// Secrets are removed at any depth, ordinary fields stay
const s: any = scrub({ name: "A", shareToken: "t", nested: { apiKey: "k", pin: "1234", pinned: true, list: [{ passwordHash: "h", note: "ok" }] }, manageHash: "m", feedUrl: "https://x", tokenCount: 1 });
assert.deepEqual(s, { name: "A", nested: { pinned: true, list: [{ note: "ok" }] } });
assert.equal(scrub("plain"), "plain"); assert.equal(scrub(null), null);

const ws = { userProfile: { email: "a@b.fj" }, businesses: [{ id: "b1", name: "Biz" }], clients: [{ id: "c1", portalToken: "x", name: "C" }], documents: [{ id: "d1", shareToken: "t" }], expenses: [], transactions: [] };
const f = buildExport(ws, { bookingRequests: [{ id: "q1", name: "Q", ownerSecret: "s" }], bookingsResources: [] }, new Date("2026-12-06T00:00:00Z"));
assert.equal(f.format, "frilensa-export"); assert.equal(f.exportedAt, "2026-12-06T00:00:00.000Z");
assert.deepEqual(f.workspace.clients, [{ id: "c1", name: "C" }]); assert.deepEqual(f.records.bookingRequests, [{ id: "q1", name: "Q" }]);
assert.equal(f.counts.clients, 1); assert.equal(f.counts.documents, 1); assert.equal(f.counts.bookingRequests, 1); assert.equal(f.counts.bookingsResources, 0);
assert.ok(!JSON.stringify(f).includes("Token") && !JSON.stringify(f).includes("Secret"), "a secret got into the export");
assert.ok(!EXPORT_COLLECTIONS.some(([c]) => /api_keys|oauth|paypal_accounts|portal_access|be_ical|workspace_members|team_invites/.test(c)), "a secret collection is exported");

// Restoring: a new export, an old plain backup, and things that are not backups
assert.equal(workspaceFromFile(f)?.businesses[0].id, "b1");
assert.equal(workspaceFromFile(ws)?.businesses[0].id, "b1", "older backups still work");
assert.equal(workspaceFromFile({ format: "frilensa-export", version: 99, workspace: ws }), null, "a newer format than this app knows");
assert.equal(workspaceFromFile({ format: "frilensa-export", version: 1, workspace: {} }), null);
assert.equal(workspaceFromFile({ hello: 1 }), null); assert.equal(workspaceFromFile(null), null); assert.equal(workspaceFromFile("x"), null);

// The reminder
const now = new Date("2026-12-06T12:00:00Z");
assert.equal(daysSince(undefined, now), null); assert.equal(daysSince("2026-12-01T00:00:00Z", now), 5); assert.equal(daysSince("2027-01-01T00:00:00Z", now), 0);
assert.equal(exportDue(undefined, now), true, "never downloaded"); assert.equal(exportDue("2026-12-01T00:00:00Z", now), false); assert.equal(exportDue("2026-10-01T00:00:00Z", now), true);
console.log("dataExport tests passed");

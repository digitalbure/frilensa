import assert from "node:assert/strict";
import { stampCreatedVia, describeCreatedVia } from "../src/lib/createdVia";

const via = { kind: "oauth" as const, name: "Claude", pendingChangeId: "pc1", approvedBy: "you", approvedAt: "2026-12-12T06:40:00Z" };
const before: any = { transactions: [{ id: "t0" }], expenses: [], documents: [{ id: "d1", payments: [{ id: "p0" }], paymentAttachments: [] }], services: [], clients: [] };
const after: any = { transactions: [{ id: "t0" }, { id: "t1" }, { id: "t2" }], expenses: [{ id: "e1" }], documents: [{ id: "d1", payments: [{ id: "p0" }, { id: "p1" }], paymentAttachments: [{ id: "a1" }] }], services: [], clients: [] };

const out: any = stampCreatedVia(before, after, via);
assert.equal(out.transactions[0].createdVia, undefined, "existing record untouched");
assert.deepEqual(out.transactions[1].createdVia, via);
assert.deepEqual(out.transactions[2].createdVia, via);
assert.deepEqual(out.expenses[0].createdVia, via);
assert.equal(out.documents[0].payments[0].createdVia, undefined);
assert.deepEqual(out.documents[0].payments[1].createdVia, via);
assert.deepEqual(out.documents[0].paymentAttachments[0].createdVia, via);
assert.equal(after.transactions[1].createdVia, undefined, "input not mutated");
// Never overwrites an earlier stamp
const again: any = stampCreatedVia({ ...before, transactions: [] }, { ...after, transactions: [{ id: "t1", createdVia: { ...via, name: "Other" } }] }, via);
assert.equal(again.transactions[0].createdVia.name, "Other");
// Wording
assert.match(describeCreatedVia(via), /^Added by Claude, approved by you, 12 Dec 2026 \d{1,2}:\d{2} (AM|PM)$/);
assert.equal(describeCreatedVia(undefined), "");
console.log("createdVia tests passed");

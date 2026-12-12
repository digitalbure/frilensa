import assert from "node:assert/strict";
import { restoreDocument, restoreExpense, describeDocument, describeExpense } from "../src/lib/undoDelete";
import { withDeletionMarkers } from "../src/lib/removeBusiness";

const doc: any = { id: "d1", type: "invoice", documentNumber: "INV-1", currency: "FJD", total: 1125 };
const exp: any = { id: "e1", vendor: "Hardware", amount: 1125, billedDocumentId: "d1" };
const tx: any = { id: "t1", expenseId: "e1", amount: -1125 };
const before: any = { documents: [doc], expenses: [exp], transactions: [tx], clients: [], businesses: [] };

// Delete the invoice (expense billed on it is freed), then undo with some other change made in between.
const afterDelete: any = withDeletionMarkers(before, { ...before, documents: [], expenses: [{ ...exp, billedDocumentId: undefined }] });
assert.deepEqual(afterDelete.deletedIds.documents, ["d1"]);
const edited = { ...afterDelete, expenses: afterDelete.expenses.map((e: any) => ({ ...e, vendor: "Hardware Ltd" })) };
const restored: any = withDeletionMarkers(edited, restoreDocument(edited, doc, before));
assert.equal(restored.documents[0].id, "d1");
assert.equal(restored.expenses[0].billedDocumentId, "d1", "billing link back");
assert.equal(restored.expenses[0].vendor, "Hardware Ltd", "later edits kept");
assert.ok(!(restored.deletedIds?.documents || []).includes("d1"), "marker cleared so a sync can't remove it again");
assert.equal(restoreDocument(restored, doc, before), restored, "undo twice does nothing");

// Expenses and their ledger lines.
const gone: any = withDeletionMarkers(before, { ...before, expenses: [], transactions: [] });
const back: any = withDeletionMarkers(gone, restoreExpense(gone, exp, [tx]));
assert.equal(back.expenses.length, 1); assert.equal(back.transactions.length, 1);
assert.ok(!(back.deletedIds?.expenses || []).includes("e1"));

assert.equal(describeDocument(doc), "invoice INV-1 (FJD 1,125.00)");
assert.equal(describeExpense(exp), "Hardware (FJD 1,125.00)");
console.log("undo delete tests passed");

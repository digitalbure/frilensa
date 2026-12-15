// propose_edits (items 103 to 106). Run: npm run test:unit
import assert from "node:assert/strict";
import { planChange } from "../src/lib/pendingChanges";
import { applyRecordEdits } from "../src/lib/recordEdits";
import { paidByFigures } from "../src/lib/paidByMe";

const exp = (i: number, extra: any = {}): any => ({ id: `e${i}`, date: "2026-03-01", vendor: `Shop ${i}`, description: "", amount: 100 + i, vatAmount: 0, category: "Other", paymentMethod: "Personal BSP card (owner-paid)", businessId: "b1", ...extra });
const data = (n = 3): any => ({
  userProfile: { defaultCurrency: "FJD" }, businesses: [{ id: "b1", name: "B" }], activeBusinessId: "b1", services: [], projects: [{ id: "p1", name: "P", clientId: "c1" }],
  clients: [{ id: "c1", name: "Big Pictures", email: "a@b.fj", phone: "", address: "1 Road" }],
  bankAccounts: [{ id: "a1", name: "Business", kind: "bank", matchWords: ["BSP"], isDefault: true, openingBalance: 0, openingDate: "2026-01-01", businessId: "b1" }, { id: "a2", name: "Personal", kind: "card", matchWords: ["Personal"], openingBalance: 0, openingDate: "2026-01-01", businessId: "b1" }],
  expenses: [...Array.from({ length: n }, (_, i) => exp(i)), exp(900, { date: "2025-11-01" }), exp(901, { billedDocumentId: "d9" }), exp(902)],
  documents: [
    { id: "dr", type: "invoice", status: "draft", documentNumber: "INV-D", businessId: "b1", clientId: "c1", issueDate: "2026-11-01", dueDate: "2026-11-30", items: [], total: 10, notes: "" },
    { id: "ds", type: "invoice", status: "sent", documentNumber: "INV-S", businessId: "b1", clientId: "c1", issueDate: "2026-11-01", items: [], total: 10 },
    { id: "d25", type: "invoice", status: "draft", documentNumber: "INV-25", businessId: "b1", clientId: "c1", issueDate: "2025-11-01", items: [], total: 10 }
  ],
  transactions: [{ id: "t1", date: "2026-03-03", description: "x", amount: -105, category: "Other", status: "pending", bankName: "BSP", businessId: "b1", expenseId: "e902" }]
});
const ch = (field: string, expected: unknown, value: unknown) => ({ field, expected, value });
const edit = (edits: any[], d = data()) => planChange(d, "records_edit", { edits });

// a field change with the value the assistant saw
const ok = edit([{ record: "expense", id: "e0", changes: [ch("category", "Other", "Travel"), ch("paidBy", undefined, "owner"), ch("businessUsePercent", undefined, 50)] }]);
assert.ok(ok.ok, ok.error);
const e0 = ok.data!.expenses!.find((e: any) => e.id === "e0")!;
assert.equal(e0.category, "Travel"); assert.equal(e0.paidBy, "owner"); assert.equal(e0.businessUsePercent, 50); assert.equal(e0.claimableAmount, 50, "claimable follows the business share");
assert.equal(e0.editHistory.length, 1); assert.equal(e0.editHistory[0].by, "assistant"); assert.deepEqual(e0.editHistory[0].fields, ["category", "paidBy", "businessUsePercent"]);
assert.equal(ok.effects.recordsChanged, 1); assert.ok(ok.effects.figures, "figures before and after");

// stale: the value moved since the assistant looked
assert.ok(/is now/.test(edit([{ record: "expense", id: "e0", changes: [ch("category", "Travel", "Meals")] }]).error!));
// 2025, linked, locked fields
assert.equal(edit([{ record: "expense", id: "e900", changes: [ch("category", "Other", "Travel")] }]).ok, false, "2025 expense");
assert.equal(edit([{ record: "expense", id: "e0", changes: [ch("date", "2026-03-01", "2025-12-31")] }]).ok, false, "moving into 2025");
assert.equal(edit([{ record: "expense", id: "e901", changes: [ch("amount", 1001, 5)] }]).ok, false, "billed to an invoice");
assert.equal(edit([{ record: "expense", id: "e902", changes: [ch("amount", 102, 5)] }]).ok, false, "tied to a Ledger payment");
assert.equal(edit([{ record: "expense", id: "e0", changes: [ch("receiptImage", "", "x")] }]).ok, false, "field not on the list");
assert.equal(edit([{ record: "expense", id: "e0", changes: [ch("vatAmount", 0, 5000)] }]).ok, false, "VAT above amount");
assert.equal(edit([{ record: "expense", id: "e0", changes: [ch("billToClientId", undefined, "nobody")] }]).ok, false, "unknown client");
assert.equal(edit([{ record: "expense", id: "e0", changes: [ch("category", "Other", "Other")] }]).ok, false, "nothing changes");
assert.equal(edit([{ record: "expense", id: "e0", changes: [ch("category", "Other", "A")] }, { record: "expense", id: "e0", changes: [ch("notes", undefined, "n")] }]).ok, false, "same record twice");
// a filed VAT period
const filed = { ...data(), vatFilings: [{ id: "f", businessId: "b1", from: "2026-03-01", to: "2026-03-31" }] };
assert.equal(edit([{ record: "expense", id: "e0", changes: [ch("category", "Other", "Travel")] }], filed).ok, false, "filed period");
// period lock
assert.equal(planChange(data(), "records_edit", { edits: [{ record: "expense", id: "e0", changes: [ch("category", "Other", "Travel")] }] }, { b1: "2026-03-31" } as any).ok, false, "locked period");

// clients and drafts
assert.equal(edit([{ record: "client", id: "c1", changes: [ch("tin", undefined, "12-345"), ch("currency", undefined, "aud")] }]).data!.clients![0].currency, "AUD");
assert.equal(edit([{ record: "client", id: "c1", changes: [ch("name", "Big Pictures", " ")] }]).ok, false, "empty client name");
assert.ok(edit([{ record: "document", id: "dr", changes: [ch("notes", "", "Thanks"), ch("dueDate", "2026-11-30", "2026-12-15")] }]).ok);
for (const id of ["ds", "d25"]) assert.equal(edit([{ record: "document", id, changes: [ch("notes", undefined, "x")] }]).ok, false, `${id} is sent or 2025`);

// deletes: an unlinked expense or a draft, saying what was seen
const del = edit([{ record: "expense", id: "e1", delete: true, expect: { vendor: "Shop 1", amount: 101 } }, { record: "document", id: "dr", delete: true, expect: { documentNumber: "INV-D" } }]);
assert.ok(del.ok, del.error); assert.ok(!del.data!.expenses!.some((e: any) => e.id === "e1")); assert.ok(!del.data!.documents!.some((d: any) => d.id === "dr"));
assert.equal(edit([{ record: "expense", id: "e1", delete: true }]).ok, false, "delete must say what was seen");
assert.equal(edit([{ record: "expense", id: "e1", delete: true, expect: { vendor: "Other shop" } }]).ok, false, "stale delete");
assert.equal(edit([{ record: "expense", id: "e902", delete: true, expect: { vendor: "Shop 902" } }]).ok, false, "linked expense");
assert.equal(edit([{ record: "expense", id: "e900", delete: true, expect: { vendor: "Shop 900" } }]).ok, false, "2025 expense");
assert.equal(edit([{ record: "document", id: "ds", delete: true, expect: { documentNumber: "INV-S" } }]).ok, false, "sent document");
assert.equal(edit([{ record: "client", id: "c1", delete: true, expect: { name: "Big Pictures" } }]).ok, false, "clients are not deleted");

// 139 records in one batch: one plan, one set of figures; the owner's account moves once
const big = data(139);
const batch = Array.from({ length: 139 }, (_, i) => ({ record: "expense", id: `e${i}`, changes: [ch("paidBy", undefined, "owner")] }));
const b = planChange(big, "records_edit", { edits: batch });
assert.ok(b.ok, b.error); assert.equal(b.effects.recordsChanged, 139);
assert.equal(b.effects.figures!.before.moneyIn, b.effects.figures!.after.moneyIn); assert.equal(b.effects.figures!.before.expenses, b.effects.figures!.after.expenses);
assert.equal(paidByFigures(big, "b1").ownerBalance, b.effects.figures!.before.ownerBalance);
assert.ok(applyRecordEdits(big, Array.from({ length: 201 }, (_, i) => ({ record: "expense" as const, id: `e${i}`, changes: [ch("notes", undefined, "n")] }))).error, "201 is too many");
assert.equal(edit([]).ok, false);
console.log("recordEdits tests passed");

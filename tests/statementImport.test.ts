import assert from "node:assert/strict";
import { applyAiCategories } from "../src/lib/statementImport";

const rows = [
  { date: "2026-09-24", description: "Part 1", amount: 4218.75, category: "Consulting Revenue" },
  { date: "2026-10-06", description: "Part 2", amount: 4218.75, category: "Consulting Revenue" }
];
// The AI hands back different amounts and dates: only its categories are used.
const ai = [
  { date: "2026-01-01", description: "x", amount: 1, category: "Other Expense", vatAmount: 0 },
  { date: "2026-01-02", description: "y", amount: 2, category: "Consulting Revenue", vatAmount: 468.75 }
];
const out = applyAiCategories(rows, ai)!;
assert.deepEqual(out.map(r => [r.date, r.amount]), [["2026-09-24", 4218.75], ["2026-10-06", 4218.75]], "the typed split is kept exactly");
assert.deepEqual(out.map(r => r.category), ["Other Expense", "Consulting Revenue"]);
assert.equal(applyAiCategories(rows, ai.slice(0, 1)), null, "a short answer imports nothing");
assert.equal(applyAiCategories(rows, undefined), null, "no answer imports nothing");
console.log("statementImport tests passed");

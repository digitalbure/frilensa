import assert from "node:assert/strict";
import { readStatement, suggestMatches, confirmMatches, removeMatch, balanceCheck, unmatchedEntries, type ActivityRow } from "../src/lib/statementMatch";

const entry = (id: string, date: string, description: string, amount: number, balance: number): ActivityRow =>
  ({ entry: { id, date, description, source: { kind: "payment", id }, lines: [] } as any, amount, balance });
const rows: ActivityRow[] = [
  entry("open:a1", "2026-01-01", "Opening balance: BSP", 1000, 1000),
  entry("pay:t1", "2026-09-10", "Payment received for INVOICE #INV-1", 500, 1500),
  entry("exp:e1", "2026-09-12", "Office rent", -200, 1300),
  entry("pay:t2", "2026-09-12", "Payment received for INVOICE #INV-2", 500, 1800 - 500),
];

const csv = "Date,Description,Debit,Credit,Balance\n11/09/2026,TRANSFER INV-1 Big Pictures,,500.00,1500.00\n13/09/2026,RENT SEPT,200.00,,1300.00\n20/09/2026,BANK FEE,15.00,,1285.00\n";
const lines = readStatement(csv);
assert.equal(lines.length, 3, "three statement lines");
assert.deepEqual(lines.map(l => l.amount), [500, -200, -15]);
assert.equal(lines[0].date, "2026-09-11");

// Amount and date decide; the opening balance is never offered.
const s = suggestMatches(lines, rows, [], "a1");
assert.equal(s.length, 3);
assert.equal(s[0].entryId, "pay:t1", "closest date and same amount");
assert.equal(s[1].entryId, "exp:e1");
assert.equal(s[2].entryId, null, "the bank fee is only on the bank's side");
assert.ok(!s.some(x => x.entryId === "open:a1"));

// Two equal-amount entries: each is used once, and the line is marked "check".
const twin = suggestMatches(readStatement("Date,Description,Credit\n12/09/2026,PAYMENT,500.00\n"), rows, [], "a1");
assert.equal(twin[0].others, 1);
assert.equal(twin[0].sure, false);

// Nothing changes until confirm; confirming only adds notes.
const before: any = { transactions: [{ id: "t1", amount: 500 }], statementMatches: [] };
const after: any = confirmMatches(before, "b1", "a1", [s[0], s[1]]);
assert.deepEqual(after.transactions, before.transactions, "amounts untouched");
assert.equal(after.statementMatches.length, 2);
assert.equal(after.statementMatches[0].entryId, "pay:t1");

// Loading the same file again offers only what is left; matched entries are not used twice.
const again = suggestMatches(lines, rows, after.statementMatches, "a1");
assert.equal(again.length, 1);
assert.equal(again[0].entryId, null);
assert.equal(unmatchedEntries(rows, after.statementMatches, "a1").some(r => r.entry.id === "pay:t1"), false);
// Confirming the same pick twice adds nothing.
assert.equal(confirmMatches(after, "b1", "a1", [s[0]]).statementMatches.length, 2);

// Unmatching takes the note back and the entry can be matched again.
const undone: any = removeMatch(after, after.statementMatches[0].id);
assert.equal(undone.statementMatches.length, 1);
assert.equal(suggestMatches(lines, rows, undone.statementMatches, "a1")[0].entryId, "pay:t1");

// Bank balance against the books on the same day.
const bc = balanceCheck(lines, [...rows].reverse())!; // the screen passes newest first
assert.equal(bc.date, "2026-09-20");
assert.equal(bc.bank, 1285);
assert.equal(bc.books, 1800); // 1000 opening + 500 + 500 - 200
assert.equal(bc.difference, -515);
console.log("statementMatch ok");

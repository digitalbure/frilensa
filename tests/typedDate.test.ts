import assert from "node:assert/strict";
import { parseTypedDate, formatTypedDate } from "../src/lib/typedDate";

assert.equal(parseTypedDate("12/12/2026"), "2026-12-12");
assert.equal(parseTypedDate("1/2/26"), "2026-02-01", "day first, two-digit year");
assert.equal(parseTypedDate("05-03-2026"), "2026-03-05");
assert.equal(parseTypedDate("05.03.2026"), "2026-03-05");
assert.equal(parseTypedDate("05032026"), "2026-03-05");
assert.equal(parseTypedDate("2026-03-05"), "2026-03-05", "ISO still works");
assert.equal(parseTypedDate("29/02/2028"), "2028-02-29", "leap day");
for (const bad of ["31/02/2026", "29/02/2027", "13/13/2026", "00/01/2026", "12/12/", "12/12", "abc", "", "12/12/20267"]) assert.equal(parseTypedDate(bad), null, bad);
assert.equal(formatTypedDate("2026-03-05"), "05/03/2026");
assert.equal(formatTypedDate(""), "");
assert.equal(parseTypedDate(formatTypedDate("2026-12-31")), "2026-12-31", "round trip");
console.log("typed date tests passed");

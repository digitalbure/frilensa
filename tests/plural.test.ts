import assert from "node:assert/strict";
import { plural } from "../src/lib/plural";
assert.equal(plural(1, "business", "businesses"), "1 business");
assert.equal(plural(0, "business", "businesses"), "0 businesses");
assert.equal(plural(2, "entry", "entries"), "2 entries");
assert.equal(plural(3, "invoice"), "3 invoices");
console.log("plural tests passed");

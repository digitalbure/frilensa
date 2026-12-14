// One way to show money: no float artefacts, no stray "$" after the currency code, and no screen formatting money by hand.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { formatMoney, formatAmount } from "../src/lib/format";

assert.equal(formatMoney(12096.560000000001), "FJD 12,096.56");
assert.equal(formatMoney(1), "FJD 1.00");
assert.equal(formatMoney(0.1 + 0.2), "FJD 0.30");
assert.equal(formatMoney(-5.5), "-FJD 5.50");
assert.equal(formatMoney(-5.5, "FJD", { brackets: true }), "(FJD 5.50)");
assert.equal(formatMoney(-0.001), "FJD 0.00", "no minus zero");
assert.equal(formatMoney(undefined), "FJD 0.00");
assert.equal(formatMoney(NaN, "AUD"), "AUD 0.00");
assert.equal(formatAmount(1250), "1,250.00");

// Nothing in the app may print a currency code followed by a dollar sign and an expression in screen text
// (it shows a stray "$"), or build "CODE $" followed by an expression in a template.
const DOLLAR = String.fromCharCode(36);
const strayInText = new RegExp("\\b(FJD|AUD|USD|NZD) \\" + DOLLAR + "\\{");
const strayAfterBrace = new RegExp("\\} \\" + DOLLAR + "\\{");
const strayInTemplate = new RegExp("[A-Z]{3} \\" + DOLLAR + "\\" + DOLLAR + "\\{");
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.(tsx|ts)$/.test(e.name) ? [path.join(d, e.name)] : []);
const bad: string[] = [];
for (const f of walk("src")) {
  fs.readFileSync(f, "utf8").split("\n").forEach((l, i) => {
    if (strayInTemplate.test(l)) bad.push(`${f}:${i + 1} code followed by a dollar sign in a template`);
    if (!l.includes("`") && !l.includes("•") && strayAfterBrace.test(l)) bad.push(`${f}:${i + 1} a currency followed by an expression in screen text`);
    if (!l.includes("`") && strayInText.test(l)) bad.push(`${f}:${i + 1} code followed by an expression in screen text`);
  });
}
assert.deepEqual(bad, [], "hand-made money text:\n" + bad.join("\n"));
console.log("moneyFormat ok");

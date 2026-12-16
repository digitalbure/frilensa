import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { FIJI_PACK, packFor, activePack, PACK_CURRENCY, PACK_VAT_RATE, PACK_TIME_ZONE, COUNTRY_PACKS } from "../src/lib/countryPack";
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from "../src/lib/choices";
import { DEFAULT_TIME_ZONE } from "../src/lib/retainers";

// The Fiji pack must keep exactly the values the app used before packs existed.
assert.equal(FIJI_PACK.currency, 'FJD'); assert.equal(FIJI_PACK.tax.defaultRate, 12.5); assert.equal(FIJI_PACK.timeZone, 'Pacific/Fiji');
assert.equal(FIJI_PACK.tax.authority, 'FRCS'); assert.equal(FIJI_PACK.tax.name, 'VAT'); assert.equal(FIJI_PACK.tax.idLabel, 'TIN');
assert.equal(FIJI_PACK.payroll.pension, 'FNPF'); assert.equal(FIJI_PACK.payroll.incomeTax, 'PAYE'); assert.equal(FIJI_PACK.phoneCode, '679');
assert.equal(PACK_CURRENCY, 'FJD'); assert.equal(PACK_VAT_RATE, 12.5); assert.equal(PACK_TIME_ZONE, 'Pacific/Fiji'); assert.equal(DEFAULT_TIME_ZONE, 'Pacific/Fiji');
assert.equal(EXPENSE_CATEGORIES.length, 14); assert.equal(EXPENSE_CATEGORIES[0], 'Office Supplies'); assert.equal(EXPENSE_CATEGORIES[13], 'Other Expense');
assert.equal(PAYMENT_METHODS.length, 10); assert.equal(PAYMENT_METHODS[0].value, 'Vodafone M-PAiSA'); assert.ok(PAYMENT_METHODS.some(m => m.value === 'Digicel MyCash'));
assert.equal(EXPENSE_CATEGORIES, FIJI_PACK.expenseCategories, 'forms and the pack share one list');

// Choosing a pack
assert.equal(packFor('fj'), FIJI_PACK); assert.equal(packFor('WS'), FIJI_PACK, 'no Samoa pack yet: Fiji'); assert.equal(packFor(undefined), FIJI_PACK); assert.equal(activePack(), FIJI_PACK);
for (const [code, p] of Object.entries(COUNTRY_PACKS)) {
  assert.equal(p.code, code); assert.match(p.currency, /^[A-Z]{3}$/); assert.ok(p.tax.defaultRate >= 0 && p.tax.defaultRate < 100); assert.ok(p.paymentMethods.length && p.expenseCategories.length);
  assert.doesNotThrow(() => new Intl.DateTimeFormat('en-CA', { timeZone: p.timeZone }));
}

// Guard: the defaults live in the pack. A new "|| 'FJD'", "?? 12.5" or "Pacific/Fiji" in the code is a miss.
const bad: string[] = [];
const walk = (dir: string) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
  const p = path.join(dir, f.name);
  if (f.isDirectory()) { if (!['node_modules', 'help', 'data'].includes(f.name)) walk(p); continue; }
  if (!/\.(ts|tsx)$/.test(f.name) || f.name === 'countryPack.ts') continue;
  const s = fs.readFileSync(p, 'utf8');
  if (/(\|\||\?\?) ?['"]FJD['"]|(\|\||\?\?) 12\.5(?!\d)|['"]Pacific\/Fiji['"]/.test(s)) bad.push(p);
} };
walk('src'); walk('server');
assert.deepEqual(bad, [], 'use PACK_CURRENCY / PACK_VAT_RATE / PACK_TIME_ZONE from src/lib/countryPack');
console.log('countryPack tests passed');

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

// The rules moved into the pack answer exactly as before
import { computeVatReturn, vatPeriod } from "../src/lib/vatReturn";
import { annualTax, payeFor, DEFAULT_PAYROLL, employerFnpfRate, cleanPayroll } from "../src/lib/payroll";
assert.equal(FIJI_PACK.payroll.annualTax(60_000), 5_600, 'tax on 60,000: 18% of 20,000 (3,600) + 20% of 10,000 (2,000)');
assert.equal(annualTax(60_000), 5_600); assert.equal(annualTax(20_000), 0); assert.equal(annualTax(60_000, 'non_resident'), 12_000);
assert.equal(DEFAULT_PAYROLL, FIJI_PACK.payroll.defaults); assert.equal(DEFAULT_PAYROLL.fnpfEmployee, 8); assert.equal(DEFAULT_PAYROLL.secondaryRate, 20);
assert.equal(employerFnpfRate(DEFAULT_PAYROLL, '2026-06-01'), 10); assert.equal(employerFnpfRate(DEFAULT_PAYROLL, '2026-09-01'), 8);
assert.deepEqual(cleanPayroll(null), DEFAULT_PAYROLL);
assert.equal(payeFor({ taxCode: 'S', residency: 'resident', frequency: 'monthly', payDate: '2026-12-15', normalPay: 1000, extraPay: 0 }, { normal: 0, extra: 0, paye: 0 }), 200, 'code S is a flat 20%');
assert.deepEqual(vatPeriod('this_quarter', '2026-12-14'), { from: '2026-10-01', to: '2026-12-31' });
assert.deepEqual(FIJI_PACK.tax.period('last_year', '2026-12-14'), { from: '2025-01-01', to: '2025-12-31' });
assert.equal(computeVatReturn({ documents: [], expenses: [], transactions: [], clients: [], businesses: [], userProfile: { defaultCurrency: 'FJD' } } as any, { from: '2026-01-01', to: '2026-12-31' }).netVat, 0);

// Withholding rules reached through the pack
import { ptFor, nrwhtFor, ptDueDate, coeValid, countryName, DEFAULT_WITHHOLDING, TAX_TREATIES } from "../src/lib/withholding";
assert.equal(DEFAULT_WITHHOLDING, FIJI_PACK.withholding.defaults); assert.deepEqual(DEFAULT_WITHHOLDING, { rate: 5, threshold: 1000, nonResidentRate: 15 });
assert.equal(TAX_TREATIES, FIJI_PACK.withholding.treaties); assert.equal(TAX_TREATIES.MY.enterprise, 15); assert.equal(TAX_TREATIES.AU.enterprise, null);
assert.equal(ptDueDate("2026-12"), "2027-01-31"); assert.equal(coeValid({ coeNumber: "C1", coeExpiry: "2026-06-30" }, "2026-07-01"), false);
assert.equal(countryName({ country: "IN", countryName: "" }), "India");
const wc: any = { id: "c", name: "A", residency: "resident", writtenAgreement: true, expectedYearly: 5000, vatRegistered: false };
assert.equal(ptFor(wc, { date: "2026-05-01", gross: 1000, vat: 0 }, { base: 0, notWithheldBase: 0 }).withheld, 50, "5% provisional tax");
assert.equal(nrwhtFor({ ...wc, residency: "non_resident", country: "OTHER" }, { invoice: 1000, method: "net_off" }).tax, 150, "15% non-resident tax");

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
  if (f.isDirectory()) { if (!['node_modules', 'help', 'data', 'packs'].includes(f.name)) walk(p); continue; }
  if (!/\.(ts|tsx)$/.test(f.name) || f.name === 'countryPack.ts') continue;
  const s = fs.readFileSync(p, 'utf8');
  if (/(\|\||\?\?) ?['"]FJD['"]|(\|\||\?\?) 12\.5(?!\d)|['"]Pacific\/Fiji['"]/.test(s)) bad.push(p);
} };
walk('src'); walk('server');
assert.deepEqual(bad, [], 'use PACK_CURRENCY / PACK_VAT_RATE / PACK_TIME_ZONE from src/lib/countryPack');
console.log('countryPack tests passed');

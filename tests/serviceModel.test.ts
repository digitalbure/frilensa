import assert from "node:assert/strict";
import { rateExVat, rateIncVat, lineFromService, currencyNote, chargeTypeLabel } from "../src/lib/serviceModel";
import { lineTotals } from "../src/lib/invoiceTotals";

const base: any = { id: "s1", name: "Sound day", description: "", rate: 500, unit: "Day", itemType: "labor", category: "Crew" };

// Rates are VAT-exclusive unless marked "price includes VAT"; VAT is added on top.
assert.equal(rateExVat(500, undefined, 12.5), 500);
assert.equal(rateExVat(500, false, 12.5), 500);
assert.equal(rateExVat(562.5, true, 12.5), 500);
assert.equal(rateIncVat(base, 12.5), 562.5, "ex-VAT price plus 12.5% on top");
assert.equal(rateIncVat({ ...base, priceIncludesVat: true }, 12.5), 500, "an inclusive price is what the client pays");
assert.equal(rateIncVat({ ...base, isTaxable: false }, 12.5), 500, "no VAT charged");

// An inclusive price entered as 562.50 shows the same total to the client: 500 ex VAT + 62.50 VAT.
const exVat = rateExVat(562.5, true, 12.5);
const line = lineFromService({ ...base, rate: 562.5, priceIncludesVat: true }, 2, exVat, "l1");
const t = lineTotals([line]);
assert.equal(t.subtotal, 1000);
assert.equal(Math.round(t.subtotal * 12.5) / 100, 125);
assert.equal(t.subtotal + 125, 2 * 562.5);

// A document line keeps what labour, kit and extras are so they can be grouped.
assert.equal(line.itemType, "labor");
assert.equal(line.unit, "Day");
assert.equal(line.category, "Crew");
assert.equal(chargeTypeLabel("travel"), "Travel");
assert.equal(chargeTypeLabel("surcharge"), "Surcharge");

// A rate in another currency is flagged, never silently charged.
assert.equal(currencyNote({ currency: "USD" }, "FJD"), "This rate is in USD, but the document is in FJD. Check the rate before adding it.");
assert.equal(currencyNote({ currency: "FJD" }, "FJD"), null);
assert.equal(currencyNote({}, "FJD"), null);
console.log("serviceModel ok");

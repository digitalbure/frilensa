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

// ---- Item 26/27: rate cards work on ex-VAT rates, and items with no price never reach the public ----
import { exVatService } from "../src/lib/serviceModel";
import { rateCardServices, bookableServices } from "../src/lib/bookings";
import { isListable } from "../src/lib/catalogue";
{
  const inc: any = { id: "i", name: "Kit day", description: "", rate: 562.5, unit: "Day", priceIncludesVat: true, isTaxable: true,
    conditionRates: [{ conditionId: "intl", rate: 1125, parts: [{ label: "Kit", rate: 562.5 }, { label: "Crew", rate: 562.5 }] }] };
  const ex = exVatService(inc, 12.5);
  assert.equal(ex.rate, 500);
  assert.equal(ex.conditionRates![0].rate, 1000);
  assert.deepEqual(ex.conditionRates![0].parts!.map((p: any) => p.rate), [500, 500]);
  assert.equal(exVatService(inc, 0), inc, "no VAT, nothing to take off");
  const plain: any = { ...inc, priceIncludesVat: false };
  assert.equal(exVatService(plain, 12.5), plain, "an ordinary rate is already before VAT");

  // The public rate card and booking page receive 500; the calculator adds 12.5% on top = 562.50, what the client was told.
  const services: any[] = [inc, { id: "p", name: "Plain", description: "", rate: 100, unit: "Day" }, { id: "z", name: "Kit, no price", description: "", rate: 0, unit: "Day", itemType: "parts" }, { id: "h", name: "Hidden", description: "", rate: 50, unit: "Day", showOnRateCard: false }, { id: "x", name: "Archived", description: "", rate: 50, unit: "Day", isActive: false }];
  const card = rateCardServices(services, "b1", 12.5);
  assert.deepEqual(card.map(s => s.id), ["i", "p"], "no price, hidden and archived items are never listed");
  assert.equal(card[0].rate, 500);
  assert.equal(Math.round(card[0].rate * 1.125 * 100) / 100, 562.5, "VAT added on top gives the price people were shown");
  assert.equal(card[1].rate, 100, "a rate not marked inclusive is unchanged");
  const b = bookableServices(services, { id: "b1" } as any, 12.5);
  assert.equal(b.find(s => s.id === "i")!.rate, 500);
  assert.equal(b.some(s => s.id === "z"), false);

  // An item with no price can be saved and used on a quote, just never shown publicly.
  assert.equal(isListable({ rate: 0 } as any), false);
  assert.equal(isListable({ rate: 0, conditionRates: [{ conditionId: "intl", rate: 900 }] } as any), true, "priced only for a condition still lists");
  assert.equal(isListable({ rate: 10, showOnRateCard: false } as any), false);
  console.log("serviceModel rates ok");
}

// Packages and quote templates (round 5, item 24). Run: npm run test:unit
import assert from "node:assert/strict";
import { packageDocLines, fixedPriceIn, packageTotalIn, starterProposals } from "../src/lib/packages";
import { cleanTemplates, templateToDraft, templateFromQuote } from "../src/lib/quoteTemplates";

const svc = (id: string, name: string, rate: number, extra: any = {}): any => ({ id, name, rate, unit: "Day", kind: "service", isActive: true, isTaxable: true, ...extra });
const rec = svc("rec", "Location Sound Recordist (Documentary and Factual)", 600, { conditionRates: [{ conditionId: "intl", rate: 700 }] });
const kit = svc("kit", "Documentary Sound Package (per shoot day)", 300, { kind: "rental", conditionRates: [{ conditionId: "intl", rate: 300 }] });
const marine = svc("mar", "Sound Recordist & Field Mixing Marine & Overwater (Add On)", 150, { conditionRates: [{ conditionId: "intl", rate: 100 }] });
const travel = svc("trv", "Travel Day", 450, { conditionRates: [{ conditionId: "intl", rate: 500 }] });
const business: any = { id: "b1", name: "SLEDIEN", rateConditions: [{ id: "intl", name: "International production in Fiji", description: "", currency: "AUD" }] };
const o = { vatRate: 12.5, currency: "FJD", baseCurrency: "FJD", business, idPrefix: "p" };

// (b) per-unit quantities: 3 shoot days multiplies every item
const sum: any = { id: "pk", name: "Documentary Sound Day", rate: 0, unit: "Shoot Day", kind: "package", packageItems: [{ serviceId: "rec", quantity: 1 }, { serviceId: "kit", quantity: 1 }] };
const one = packageDocLines(sum, [rec, kit], o);
assert.deepEqual(one.lines.map(l => [l.name, l.quantity, l.rate, l.total]), [[rec.name, 1, 600, 600], [kit.name, 1, 300, 300]]);
assert.ok(one.lines.every(l => l.groupName === "Documentary Sound Day"));
const three = packageDocLines(sum, [rec, kit], { ...o, units: 3 });
assert.deepEqual(three.lines.map(l => [l.quantity, l.total]), [[3, 1800], [3, 900]]);
assert.equal(three.itemsTotal, 2700);

// International prices come from the rate condition in that currency, not from converting
const aud = packageDocLines(sum, [rec, kit], { ...o, currency: "AUD" });
assert.deepEqual(aud.lines.map(l => l.rate), [700, 300]);
assert.deepEqual(aud.converted, []);
// An item with no AUD price is converted and flagged
const noCond = packageDocLines({ ...sum, packageItems: [{ serviceId: "x", quantity: 1 }] }, [svc("x", "Edit", 100)], { ...o, currency: "AUD" });
assert.deepEqual(noCond.converted, ["Edit"]);

// (a) fixed price: the difference is one discount line, per currency, scaled by units
const fixed: any = { ...sum, packagePricing: "fixed", packagePrices: [{ currency: "FJD", price: 850 }, { currency: "AUD", price: 950 }] };
const f1 = packageDocLines(fixed, [rec, kit], o);
assert.equal(f1.lines.at(-1)!.name, "Package discount"); assert.equal(f1.lines.at(-1)!.total, -50);
assert.equal(f1.lines.reduce((s, l) => s + l.total, 0), 850);
const f3 = packageDocLines(fixed, [rec, kit], { ...o, units: 3 });
assert.equal(f3.lines.reduce((s, l) => s + l.total, 0), 2550, "850 x 3");
assert.equal(f3.lines.at(-1)!.total, -150);
assert.equal(packageDocLines(fixed, [rec, kit], { ...o, currency: "AUD" }).lines.reduce((s, l) => s + l.total, 0), 950);
// a fixed price above the items is an adjustment, and an exact match adds no line
assert.equal(packageDocLines({ ...fixed, packagePrices: [{ currency: "FJD", price: 1000 }] }, [rec, kit], o).lines.at(-1)!.name, "Package adjustment");
assert.equal(packageDocLines({ ...fixed, packagePrices: [{ currency: "FJD", price: 900 }] }, [rec, kit], o).lines.length, 2);
// no price in the currency: the items' prices are charged and it says so
const usd = packageDocLines(fixed, [rec, kit], { ...o, currency: "USD" });
assert.equal(usd.missingFixed, true); assert.ok(!usd.lines.some(l => l.name.startsWith("Package")));
assert.equal(fixedPriceIn(fixed, "AUD", "FJD"), 950);
assert.equal(packageTotalIn(fixed, [rec, kit], { vatRate: 12.5, currency: "FJD", baseCurrency: "FJD", business, units: 2 }), 1700);

// (e) a document made from a package is a copy: changing the package or an item afterwards does not touch it
const made = packageDocLines(sum, [rec, kit], o).lines;
const snapshot = JSON.stringify(made);
rec.rate = 999; sum.packageItems.push({ serviceId: "kit", quantity: 5 });
assert.equal(JSON.stringify(made), snapshot);
rec.rate = 600; sum.packageItems.pop();

// (d) starter packages are made only from items the business has, priced by those items
const services = [rec, kit, marine, travel];
const props = starterProposals(services, business, "FJD", 12.5, i => `new-${i}`);
assert.deepEqual(props.map(p => [p.name, p.fiji, p.international, p.internationalCurrency]), [
  ["Documentary Sound Day", 900, 1000, "AUD"], ["Documentary Sound Day, Marine", 1050, 1100, "AUD"], ["Travel Day", 450, 500, "AUD"]]);
assert.equal(props[0].pkg!.packageUnit, "shoot day");
// missing items: not offered, and the proposal says what is missing
const lacking = starterProposals([rec], business, "FJD", 12.5, i => `n${i}`);
assert.deepEqual(lacking[0].missing, ["Documentary Sound Package (per shoot day)"]); assert.equal(lacking[0].pkg, undefined);
// already made: not offered again
assert.equal(starterProposals([...services, { ...props[0].pkg!, id: "have" }], business, "FJD", 12.5, i => `n${i}`).some(p => p.key === "doc-sound-day"), false);

// (c) quote templates
const raw = [{ id: "t1", name: "Doc day", currency: "fjd", validDays: 14, depositPercent: 50, paymentTerms: "7 days", kitList: "833 recorder\nBoom", lines: [{ serviceId: "pk", quantity: 2 }, { name: "Travel by boat", rate: 120, quantity: 1 }, { serviceId: "", name: "", rate: 5 }] }, { name: "no id" }, { id: "x", name: "" }];
const tpls = cleanTemplates(raw);
assert.equal(tpls.length, 1); assert.equal(tpls[0].lines.length, 2); assert.equal(tpls[0].currency, "FJD");
const draft = templateToDraft(tpls[0], [rec, kit, { ...sum, id: "pk" }], business, "2026-12-14", { vatRate: 12.5, baseCurrency: "FJD", idPrefix: "q" });
assert.deepEqual(draft.items.map(l => [l.name, l.quantity, l.total]), [[rec.name, 2, 1200], [kit.name, 2, 600], ["Travel by boat", 1, 120]]);
assert.equal(draft.dueDate, "2026-12-28", "valid for the template's 14 days");
assert.ok(draft.notes.includes("7 days") && draft.notes.includes("50%") && draft.notes.includes("Boom"));
assert.equal(draft.depositPercent, 50);
// a removed item is left out with a warning, and editing the template never changes a draft already made
const gone = templateToDraft({ ...tpls[0], lines: [{ serviceId: "missing", quantity: 1 }] }, [], business, "2026-12-14", { vatRate: 12.5, baseCurrency: "FJD", idPrefix: "q" });
assert.equal(gone.items.length, 0); assert.equal(gone.warnings.length, 1);
// saving a quote as a template keeps catalogue links and typed lines, and turns package lines back into the package
const saved = templateFromQuote("Mine", "t9", [...packageDocLines(sum, [rec, kit], o).lines, { id: "a", itemId: "rec", name: "x", quantity: 2, rate: 1, total: 2 }, { id: "b", name: "Typed", quantity: 1, rate: 50, total: 50 }], { currency: "FJD" }, [rec, kit, { ...sum, id: "pk" }]);
assert.deepEqual(saved.lines, [{ serviceId: "pk", quantity: 1 }, { serviceId: "rec", quantity: 2 }, { name: "Typed", description: undefined, rate: 50, quantity: 1, unit: undefined }]);

// Items 107 to 109: a fixed-price package in AUD keeps AUD, converts on an FJD document, stays AUD on an AUD one; an FJD package is unchanged
const audPkg: any = { id: "pa", name: "Documentary Sound Day Rate, International", rate: 1000, currency: "AUD", unit: "Day", kind: "package", packagePricing: "fixed", packageItems: [{ serviceId: "rec", quantity: 1 }, { serviceId: "kit", quantity: 1 }] };
const onAud = packageDocLines(audPkg, [rec, kit], { ...o, currency: "AUD" });
assert.equal(onAud.fixedTotal, 1000, "AUD document keeps AUD 1,000");
const onFjd = packageDocLines(audPkg, [rec, kit], { ...o, currency: "FJD" });
assert.ok(onFjd.fixedTotal && onFjd.fixedTotal > 1000, "FJD document converts from AUD (more FJD than AUD)");
assert.ok(!onFjd.missingFixed && onFjd.converted.includes(audPkg.name), "converted and flagged");
const fjdPkg: any = { ...audPkg, id: "pf", name: "PKG-DAY-FJ", rate: 900, currency: undefined };
assert.equal(packageDocLines(fjdPkg, [rec, kit], o).fixedTotal, 900, "FJD package still FJ$ 900");
console.log("packages ok");

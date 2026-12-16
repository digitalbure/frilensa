// propose_services (items 96 to 98). Run: npm run test:unit
import assert from "node:assert/strict";
import { planChange } from "../src/lib/pendingChanges";

const CAT = "Vibrant DOOH";
const set = [
  ["10-second spot, 1 week", 75], ["10-second spot, 4 weeks upfront", 270], ["10-second spot, 13 weeks upfront", 780], ["20-second double spot, 1 week", 140],
  ["First in the loop, 1 week", 95], ["Ad design, still image", 50], ["Ad design, short motion ad", 150], ["Activation space, 1 day with screen takeover", 250],
  ["Resize an existing ad to portrait", 30], ["Product photos at the advertiser's shop", 200], ["Extra artwork change within 4 weeks", 20]
] as [string, number][];
const rows = set.map(([name, rate]) => ({ name, category: CAT, rate, unit: "Item", vatCode: "standard" as const }));
const data = (): any => ({ userProfile: { defaultCurrency: "FJD" }, businesses: [{ id: "b1", name: "B" }], activeBusinessId: "b1", clients: [], projects: [], documents: [], expenses: [], transactions: [], services: [] });

const all = planChange(data(), "service_add", { services: rows, changeId: "abc123" });
assert.ok(all.ok, all.error);
assert.equal(all.data!.services!.length, 11, "all eleven are added");
assert.equal(all.diffs.length, 11); assert.ok(all.diffs.every(d => d.list === "services" && d.before === null));
assert.equal(all.effects.ledgerNet.before, all.effects.ledgerNet.after, "a rate card is never money");
assert.ok(all.data!.services!.every((s: any) => s.category === CAT && s.businessId === "b1" && s.isTaxable === true));

// approve some, and change a price in the table
const some = planChange(data(), "service_add", { services: rows, changeId: "abc123", selection: [{ index: 0 }, { index: 5, rate: 55 }] });
assert.ok(some.ok); assert.equal(some.data!.services!.length, 2);
assert.equal(some.data!.services!.find((s: any) => s.name === rows[5].name)!.rate, 55);
assert.equal(planChange(data(), "service_add", { services: rows, selection: [] }).ok, false, "nothing chosen is refused");

// a duplicate name in the same category is refused and names the existing item; the same name in another category is fine
const live: any = { ...data(), services: [{ id: "VD-01", name: rows[0].name, category: CAT, rate: 75, unit: "Item", businessId: "b1", description: "" }] };
const dup = planChange(live, "service_add", { services: rows.slice(0, 2) });
assert.equal(dup.ok, false); assert.ok(/VD-01/.test(dup.error!) && /serviceId/.test(dup.error!), "offers a proposed edit");
assert.ok(planChange(live, "service_add", { services: [{ ...rows[0], category: "Other" }] }).ok);
assert.equal(planChange(data(), "service_add", { services: [rows[0], rows[0]] }).ok, false, "twice in one request");

// the offered edit: needs the current price
const edit = planChange(live, "service_add", { services: [{ ...rows[0], rate: 80, serviceId: "VD-01", expectedRate: 75 }] });
assert.ok(edit.ok, edit.error); assert.equal(edit.data!.services![0].rate, 80); assert.equal(edit.diffs[0].before!.rate, 75);
assert.equal(planChange(live, "service_add", { services: [{ ...rows[0], rate: 80, serviceId: "VD-01", expectedRate: 70 }] }).ok, false, "stale price refused");

// bad input
assert.equal(planChange(data(), "service_add", { services: [{ ...rows[0], rate: -1 }] }).ok, false);
assert.equal(planChange(data(), "service_add", { services: [{ ...rows[0], unit: "" }] }).ok, false);
assert.equal(planChange(data(), "service_add", { services: [] }).ok, false);
assert.equal(planChange(data(), "service_add", { services: Array.from({ length: 51 }, (_, i) => ({ ...rows[0], name: "n" + i })) }).ok, false);
assert.equal(planChange(data(), "service_add", { businessId: "nope", services: rows }).ok, false);
console.log("serviceAdd tests passed");

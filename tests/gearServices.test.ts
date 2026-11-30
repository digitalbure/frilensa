// Unit tests for services kept from synced gear, and gear availability. Run: npm run test:unit
import assert from "node:assert/strict";
import { autoServicesOn, cleanGearItem, gearLink, gearServiceId, planGearServices, unavailableClash, type SyncedGear } from "../src/lib/gearSync";
import { usageOf } from "../src/lib/billing";

const item = (extra: any = {}): SyncedGear => ({
  ...(cleanGearItem({ name: "FX6 Camera Kit", brand: "Sony", dayRate: 450, weekRate: 1800, currency: "FJD", kit: ["24-70mm lens"], updatedAt: "2026-11-10T10:00:00Z", ...extra }, extra.externalId || "abc") as any),
  id: "u1_packer_tools_x", source: "packer_tools", sourceName: "Packer Tools", removed: false, syncedAt: "", links: {}, ...extra
});

assert.equal(autoServicesOn({}, "packer_tools"), true, "on by default for Packer Tools");
assert.equal(autoServicesOn({ packer_tools: false }, "packer_tools"), false);
assert.equal(autoServicesOn({}, "other_app"), false, "off by default for other apps");

// New item: a day service and a week service, linked back to the gear
const g = item();
let p = planGearServices([g], [], "b1", "2026-11-30T00:00:00Z");
assert.equal(p.services.length, 2); assert.equal(p.created, 2);
const [day, week] = p.services;
assert.equal(day.id, gearServiceId("packer_tools", "abc", "day")); assert.equal(day.rate, 450); assert.equal(day.unit, "Day");
assert.equal(day.name, "Sony FX6 Camera Kit"); assert.match(day.description, /Kit: 24-70mm lens/); assert.equal(day.businessId, "b1");
assert.equal(week.name, "Sony FX6 Camera Kit (week)"); assert.equal(week.rate, 1800); assert.equal(week.unit, "Week");
assert.deepEqual(gearLink(day), { source: "packer_tools", externalId: "abc" });
assert.equal(p.linked.abc, day.id);
assert.equal(planGearServices([item({ weekRate: 0 })], [], "b1").services.length, 1, "no week service without a week rate");

// Same again: nothing to do. Rate changes: updated.
let services = p.services;
assert.equal(planGearServices([g], services, "b1").services.length, 0, "unchanged");
p = planGearServices([item({ dayRate: 500 })], services, "b1");
assert.equal(p.services.length, 1); assert.equal(p.services[0].rate, 500); assert.equal(p.created, 0);
services = services.map(s => p.services.find(x => x.id === s.id) || s);

// The user edits the day service: it's left alone and flagged, the week one still follows
services = services.map(s => s.id === day.id ? { ...s, name: "FX6 with operator" } : s);
p = planGearServices([item({ dayRate: 550, weekRate: 2000 })], services, "b1");
assert.deepEqual(p.edited, ["abc"]);
assert.equal(p.services.length, 1); assert.equal(p.services[0].id, week.id); assert.equal(p.services[0].rate, 2000);
assert.equal(services.find(s => s.id === day.id)!.name, "FX6 with operator");

// Removed in Packer Tools: the services it can change become inactive (never deleted)
const fresh = planGearServices([g], [], "b1").services;
p = planGearServices([item({ removed: true })], fresh, "b1");
assert.equal(p.services.length, 2); assert.ok(p.services.every(s => s.isActive === false));
assert.equal(planGearServices([item({ status: "retired" })], fresh, "b1").services.every(s => s.isActive === false), true, "retired too");
assert.equal(planGearServices([item({ removed: true })], [], "b1").services.length, 0, "nothing made for removed gear");

// Made by hand before (no gear link): that service is the user's
assert.equal(planGearServices([item({ links: { serviceId: "svc-mine" } })], [{ id: "svc-mine", name: "My FX6", description: "", rate: 400, unit: "Day" } as any], "b1").services.length, 0);

// Gear services don't count toward the plan's service limit
assert.equal(usageOf({ documents: [], clients: [], services: [...fresh, { id: "s1" } as any], businesses: [], projects: [] }, "2026-11").services, 1);

// Availability
const booked = item({ unavailable: [{ from: "2026-12-01", to: "2026-12-03", reason: "Booked" }] });
assert.deepEqual(unavailableClash(booked, "2026-12-03", "2026-12-05"), { from: "2026-12-01", to: "2026-12-03", reason: "Booked" });
assert.equal(unavailableClash(booked, "2026-12-04", "2026-12-06"), null);
assert.ok(unavailableClash(booked, "2026-11-28", "2026-12-10"), "a range covering the booking");
assert.ok(unavailableClash(booked, "2026-12-02", ""), "a single day");

console.log("gear service checks passed");

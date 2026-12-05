// Unit tests for the analytics engine: funnel, cohorts, campaign attribution and daily rollups. Run: npm run test:unit
import assert from "node:assert/strict";
import { addDays, blankFacts, buildAttribution, buildCohorts, buildFunnel, mergeRollups, rollupDay, sumRollups, weekStart, withActiveDays, withMilestones, type UserFacts } from "../src/lib/analyticsEngine";

const u = (uid: string, o: Partial<UserFacts>): UserFacts => ({ ...blankFacts(uid, "2026-11-02"), ...o });

// Funnel: each step counts who reached it; a step can be skipped.
const users = [
  u("a", { verified: true, firstSeen: "2026-11-02", clientAt: "2026-11-03", documentAt: "2026-11-04", invoiceAt: "2026-11-05", paidAt: "2026-11-12", campaign: "fiji-launch", source: "facebook" }),
  u("b", { verified: true, firstSeen: "2026-11-02", documentAt: "2026-11-02", campaign: "fiji-launch", source: "facebook" }),
  u("c", { verified: true, firstSeen: "2026-11-03" }),
  u("d", {}),
];
const f = buildFunnel(users);
assert.deepEqual(f.steps.map(s => s.count), [4, 3, 3, 1, 2, 1, 1]);
assert.equal(f.steps[0].ofSignups, 100); assert.equal(f.steps[4].ofSignups, 50);
assert.equal(f.steps[1].ofPrevious, 75, "verified of signed up");
assert.equal(f.steps[3].ofPrevious, 33, "a step is a share of the step before it");
assert.equal(f.medianDaysToDocument, 1, "median of 2 days and 0 days");
assert.equal(f.medianDaysToPaid, 10);
assert.equal(buildFunnel([]).steps[0].ofSignups, null, "no sign-ups, no percentages");

// Attribution
const attr = buildAttribution(users);
assert.deepEqual(attr.map(r => [r.campaign, r.source, r.signups, r.activated, r.paid]), [["fiji-launch", "facebook", 2, 2, 1], ["direct", "", 2, 0, 0]], "most sign-ups first, then most activated");
assert.equal(attr.find(r => r.campaign === "fiji-launch")!.activationRate, 100);
assert.equal(attr.find(r => r.campaign === "fiji-launch")!.paidRate, 50);

// Weeks start on Monday
assert.equal(weekStart("2026-11-08"), "2026-11-02"); assert.equal(weekStart("2026-11-02"), "2026-11-02"); assert.equal(weekStart("2026-11-09"), "2026-11-09");

// Cohorts: share active in each following week; unfinished weeks are empty
const today = "2026-11-25";
const members = [
  u("x", { created: "2026-11-03", activeDates: ["2026-11-10", "2026-11-18"] }),
  u("y", { created: "2026-11-05", activeDates: ["2026-11-11"] }),
  u("z", { created: "2026-11-06", activeDates: [] }),
  u("w", { created: "2026-11-24", activeDates: ["2026-11-24"] }),
];
const cohorts = buildCohorts(members, today);
assert.equal(cohorts.length, 8); assert.equal(cohorts[7].week, "2026-11-23");
const c = cohorts.find(x => x.week === "2026-11-02")!;
assert.equal(c.size, 3);
assert.deepEqual(c.weeks, [67, 33, null, null], "week 1 two of three, week 2 one of three, later weeks not finished");
assert.deepEqual(cohorts[7].weeks, [null, null, null, null]);

// Facts only move forward
let p = withActiveDays(blankFacts("p", "2026-11-01"), ["2026-11-03", "2026-11-01", "2026-11-03"]);
assert.deepEqual(p.activeDates, ["2026-11-01", "2026-11-03"]); assert.equal(p.firstSeen, "2026-11-01"); assert.equal(p.lastSeen, "2026-11-03");
p = withActiveDays(p, ["2026-12-01"]); assert.equal(p.lastSeen, "2026-12-01"); assert.equal(p.firstSeen, "2026-11-01");
p = withActiveDays(p, Array.from({ length: 120 }, (_, i) => addDays("2027-01-01", i)));
assert.equal(p.activeDates.length, 90, "only the latest 90 days are kept");
let m = withMilestones(blankFacts("m"), { client: true }, "2026-11-05");
m = withMilestones(m, { client: true, document: true }, "2026-11-09");
assert.equal(m.clientAt, "2026-11-05", "a reached milestone keeps its first date"); assert.equal(m.documentAt, "2026-11-09"); assert.equal(m.invoiceAt, "");

// Rollups
const a = rollupDay("2026-11-02", [{ uid: "1", screens: { billing: 2 }, actions: { invoice_created: 1 }, device: "phone", version: "4.34.0", events: 3 }, { uid: "2", screens: { billing: 1, clients: 4 }, device: "desktop", events: 5 }]);
assert.equal(a.active, 2); assert.equal(a.events, 8); assert.deepEqual(a.screens, { billing: 3, clients: 4 }); assert.deepEqual(a.devices, { phone: 1, desktop: 1 });
const both = mergeRollups(a, rollupDay("2026-11-02", [{ uid: "3", screens: { billing: 1 }, device: "phone", events: 1 }]));
assert.equal(both.active, 3); assert.equal(both.screens.billing, 4); assert.equal(both.devices.phone, 2);
const t = sumRollups([a, rollupDay("2026-11-03", [{ uid: "1", screens: { billing: 5 }, events: 5 }])]);
assert.equal(t.events, 13); assert.equal(t.screens.billing, 8);
assert.deepEqual(rollupDay("2026-11-04", []).screens, {});

console.log("analytics engine checks passed");

// Setup choices report
{
  const { buildSetupReport, blankFacts } = await import('../src/lib/analyticsEngine');
  const mk = (uid: string, setup: any, documentAt = '') => ({ ...blankFacts(uid, '2026-01-01'), documentAt, setup });
  const r = buildSetupReport([
    mk('a', { status: 'done', mode: 'focused', role: 'freelancer', goals: ['get_paid'], features: ['invoices', 'clients'], heardFrom: 'facebook', at: '2026-01-01' }, '2026-01-02'),
    mk('b', { status: 'done', mode: 'full', role: 'freelancer', goals: ['expenses'], features: ['invoices', 'finance'], heardFrom: '', at: '2026-01-01' }),
    mk('c', { status: 'skipped', mode: 'full', role: '', goals: [], features: [], heardFrom: '', at: '2026-01-01' }),
    blankFacts('d', '2026-01-01')
  ]);
  assert.equal(r.done, 2); assert.equal(r.skipped, 1); assert.equal(r.notYet, 1);
  assert.equal(r.byRole[0].id, 'freelancer'); assert.equal(r.byRole[0].share, 100);
  assert.equal(r.byFeature[0].id, 'invoices'); assert.equal(r.byFeature[0].count, 2);
  assert.equal(r.modes[0].madeDocument, 100); assert.equal(r.modes[1].madeDocument, 0);
  assert.equal(r.byHeard.length, 1);
  console.log('setup report checks passed');
}

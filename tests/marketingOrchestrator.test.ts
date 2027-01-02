// The AI orchestrator's routing, cost caps, fallback and audit trail. Run: npm run test:unit
import assert from "node:assert/strict";
import { cleanCaps, cleanProviderSettings, DEFAULT_CAPS, estimateMicro, planJob, providerOverview, runJob, type ProviderSpec } from "../packages/marketing-core/src/marketingOrchestrator";

const specs: ProviderSpec[] = [
  { id: "a", name: "A", kinds: ["text", "image"], models: { text: "a-text", image: "a-img" }, unitCostMicro: { text: 1_000, image: 40_000 }, priority: 10 },
  { id: "b", name: "B", kinds: ["text"], models: { text: "b-text" }, unitCostMicro: { text: 500 }, priority: 20 },
  { id: "v", name: "V", kinds: ["video", "voice"], models: { video: "v-vid" }, unitCostMicro: { video: 100_000, voice: 1_000 } }, // voice has no model
];
const on = (...ids: string[]) => Object.fromEntries(ids.map(i => [i, { enabled: true }]));
const caps = { perJobMicro: 1_000_000, monthMicro: 5_000_000 };

// Routing: only switched-on, healthy providers that can do the kind; priority, then price; a preference wins
assert.equal(planJob({ kind: "text", units: 100 }, specs, {}, caps, 0).ok, false, "nothing is on by default");
let p: any = planJob({ kind: "text", units: 100 }, specs, on("a", "b"), caps, 0); assert.deepEqual([p.provider, p.model, p.estimateMicro, p.fallbacks], ["a", "a-text", 100_000, ["b"]]);
p = planJob({ kind: "text", units: 100, prefer: "b" }, specs, on("a", "b"), caps, 0); assert.equal(p.provider, "b");
p = planJob({ kind: "text", units: 100 }, specs, { a: { enabled: true, healthy: false }, b: { enabled: true } }, caps, 0); assert.equal(p.provider, "b", "an unhealthy provider is skipped");
assert.equal((planJob({ kind: "image", units: 1 }, specs, on("b"), caps, 0) as any).reason, "no_provider");
assert.equal((planJob({ kind: "voice", units: 10 }, specs, on("v"), caps, 0) as any).reason, "no_provider", "a provider with no model for the kind is not usable");
assert.equal((planJob({ kind: "text", units: 0 }, specs, on("a"), caps, 0) as any).reason, "bad_job"); assert.equal((planJob({ kind: "text", units: NaN }, specs, on("a"), caps, 0) as any).reason, "bad_job"); assert.equal((planJob({ kind: "audio" as any, units: 1 }, specs, on("a"), caps, 0) as any).reason, "bad_job");

// Caps: per job and per month, stated in dollars; a cheaper provider can still fit
let r: any = planJob({ kind: "video", units: 30 }, specs, on("v"), caps, 0); assert.equal(r.reason, "too_costly"); assert.match(r.message, /US\$3\.00.*US\$1\.00/);
r = planJob({ kind: "image", units: 5 }, specs, on("a"), caps, 4_900_000); assert.equal(r.reason, "over_month"); assert.match(r.message, /US\$5\.00/);
r = planJob({ kind: "text", units: 1500 }, specs, on("a", "b"), caps, 0); assert.equal(r.provider, "b", "over the cap for A, within it for B"); assert.deepEqual(r.fallbacks, []);
assert.equal(estimateMicro(specs[0], "image", 2.2), 88_000, "rounded up"); assert.equal(estimateMicro(specs[0], "video", 5), 0);

// Running: fallback on failure, audit has names and numbers only, refusals don't call anything
const calls: string[] = [];
let run: any = await runJob({ kind: "text", units: 100 }, { specs, settings: on("a", "b"), caps, spentMicro: 0, actor: "admin", now: () => "t" }, async (prov) => { calls.push(prov); if (prov === "a") throw new Error("rate limited: secret-token-123 " + "x".repeat(300)); return { result: "hello", costMicro: 42 }; });
assert.deepEqual(calls, ["a", "b"]); assert.equal(run.ok, true); assert.equal(run.provider, "b"); assert.equal(run.costMicro, 42); assert.equal(run.result, "hello");
assert.deepEqual(run.audit.map((e: any) => [e.provider, e.outcome]), [["a", "failed"], ["b", "done"]]); assert.ok(run.audit[0].note.length <= 120);
assert.ok(!JSON.stringify(run.audit).includes("hello"), "the result is never in the audit");
calls.length = 0;
run = await runJob({ kind: "text", units: 100 }, { specs, settings: on("a", "b"), caps, spentMicro: 0, actor: "admin" }, async (prov) => { calls.push(prov); throw new Error("down"); });
assert.equal(run.ok, false); assert.deepEqual(calls, ["a", "b"]); assert.deepEqual(run.audit.map((e: any) => e.outcome), ["failed", "failed"]);
calls.length = 0;
run = await runJob({ kind: "video", units: 30 }, { specs, settings: on("v"), caps, spentMicro: 0, actor: "admin" }, async (prov) => { calls.push(prov); return { result: 1 }; });
assert.equal(run.ok, false); assert.deepEqual(calls, [], "a refused job calls no provider"); assert.equal(run.audit[0].outcome, "refused"); assert.equal(run.audit[0].note, "too_costly");
run = await runJob({ kind: "image", units: 2 }, { specs, settings: on("a"), caps, spentMicro: 0, actor: "admin" }, async () => ({ result: "img" })); assert.equal(run.costMicro, 80_000, "the estimate is used when the host gives no cost");

// Settings from a request are cleaned: known providers only, booleans only, caps bounded
assert.deepEqual(cleanProviderSettings({ a: { enabled: true }, b: { enabled: "yes" }, zzz: { enabled: true } }, specs), { a: { enabled: true }, b: { enabled: false }, v: { enabled: false } });
assert.deepEqual(cleanCaps(null), DEFAULT_CAPS); assert.deepEqual(cleanCaps({ perJobMicro: -5, monthMicro: "x" }), DEFAULT_CAPS);
assert.deepEqual(cleanCaps({ perJobMicro: 5_000_000, monthMicro: 1_000_000 }), { perJobMicro: 5_000_000, monthMicro: 5_000_000 }, "the month can't be below one job");
assert.equal(cleanCaps({ perJobMicro: 1e15, monthMicro: 1e15 }).monthMicro, 10_000_000_000);
assert.deepEqual(providerOverview(specs, on("v")).find(o => o.id === "v")!.ready, ["video"]);
console.log("marketing orchestrator ok");

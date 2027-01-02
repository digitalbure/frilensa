// The AI orchestrator's routing, cost caps, fallback and audit trail. Run: npm run test:unit
import assert from "node:assert/strict";
import { cleanModelId, effectiveSpecs, cleanCaps, cleanProviderSettings, DEFAULT_CAPS, estimateMicro, planJob, providerOverview, runJob, type ProviderSpec } from "../packages/marketing-core/src/marketingOrchestrator";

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

// ---- Settings can supply a model id and a cost, so a new model is not a code change ----
{
  const base: ProviderSpec[] = [
    { id: 'a', name: 'A', kinds: ['text'], models: { text: 'a-1' }, unitCostMicro: { text: 100_000 }, priority: 10 },
    { id: 'b', name: 'B', kinds: ['text', 'image'], models: {}, unitCostMicro: {}, priority: 20 }
  ];
  const caps = { perJobMicro: 1_000_000, monthMicro: 5_000_000 };
  // B has no model or cost yet, so it can't be planned even when switched on
  let plan: any = planJob({ kind: 'text', units: 1 }, base, { a: { enabled: false }, b: { enabled: true } }, caps, 0);
  assert.equal(plan.ok, false);
  // Once the admin names a model and a cost, it is usable, and it goes first when A is off
  const set = { a: { enabled: false }, b: { enabled: true, models: { text: 'Astra 6.3 light' }, costMicro: { text: 60_000 } } };
  plan = planJob({ kind: 'text', units: 1 }, base, set, caps, 0);
  assert.deepEqual([plan.ok, plan.provider, plan.model, plan.estimateMicro], [true, 'b', 'Astra 6.3 light', 60_000]);
  // The admin's model replaces the built-in one, and a cost over the limit still refuses
  plan = planJob({ kind: 'text', units: 1 }, base, { a: { enabled: true, models: { text: 'a-2' } }, b: { enabled: false } }, caps, 0);
  assert.equal(plan.model, 'a-2');
  plan = planJob({ kind: 'text', units: 1 }, base, { a: { enabled: true, costMicro: { text: 2_000_000 } }, b: { enabled: false } }, caps, 0);
  assert.equal(plan.ok, false); assert.equal(plan.reason, 'too_costly');
  // A setting for a kind the provider can't make is ignored
  const img = effectiveSpecs(base, { a: { enabled: true, models: { image: 'x' }, costMicro: { image: 1 } } });
  assert.deepEqual(img[0].models, { text: 'a-1' }); assert.deepEqual(img[0].unitCostMicro, { text: 100_000 });
  // The overview shows what is in force
  const ov = providerOverview(base, set); assert.deepEqual(ov[1].models, { text: 'Astra 6.3 light' }); assert.deepEqual(ov[1].ready, ['text']);
  // Cleaning: model ids are plain, costs are bounded numbers, unknown kinds and providers are dropped
  assert.equal(cleanModelId('  Astra 6.3 light  '), 'Astra 6.3 light'); assert.equal(cleanModelId('vendor/model:tag-1'), 'vendor/model:tag-1');
  assert.equal(cleanModelId('<script>'), ''); assert.equal(cleanModelId('x'.repeat(81)), ''); assert.equal(cleanModelId(7), ''); assert.equal(cleanModelId('-bad'), '');
  const clean = cleanProviderSettings({ b: { enabled: true, models: { text: ' Astra 6.3 light ', image: '<b>', video: 'x' }, costMicro: { text: 60000.4, image: -5, voice: 1 } }, zzz: { enabled: true } }, base);
  assert.deepEqual(clean.b, { enabled: true, models: { text: 'Astra 6.3 light' }, costMicro: { text: 60000 } }); assert.ok(!('zzz' in clean)); assert.deepEqual(clean.a, { enabled: false });
  assert.equal(cleanProviderSettings({ b: { costMicro: { text: 9e12 } } }, base).b.costMicro!.text, 50_000_000);
}
console.log('marketing orchestrator settings ok');

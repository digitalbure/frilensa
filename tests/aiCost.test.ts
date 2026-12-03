// Unit tests for the AI usage maths. Run: npm run test:unit
import assert from "node:assert/strict";
import { DEFAULT_PRICES, addTally, buildMeterReport, cleanAiSettings, costMicro, dollars, effectivePrices, emptyTally, fromAnthropicUsage, fromGeminiUsage, metricKey, newAlertLevels, priceFor, tallyOf, type DayMeter } from "../src/lib/aiCost";

// Which price row a model uses
assert.equal(priceFor("claude-opus-5-5")!.key, "opus"); assert.equal(priceFor("claude-sonnet-5-5")!.key, "sonnet"); assert.equal(priceFor("claude-haiku-5-5")!.key, "haiku");
assert.equal(priceFor("gemini-flash-lite-latest")!.key, "flash-lite", "flash-lite is not priced as flash"); assert.equal(priceFor("gemini-flash-latest")!.key, "flash");
assert.equal(priceFor("mystery-model"), null);

// Cost: $/M tokens × tokens = micro-dollars
const e = { model: "claude-sonnet-5-5", inTokens: 1_000_000, outTokens: 100_000, cacheRead: 2_000_000, cacheWrite: 0, searches: 0 };
assert.equal(costMicro(e), 3_000_000 + 1_500_000 + 600_000); assert.equal(dollars(costMicro(e)), 5.1);
assert.equal(costMicro({ ...e, model: "mystery", inTokens: 5, outTokens: 5, cacheRead: 0, cacheWrite: 0, searches: 0 }), 0, "an unpriced model counts as zero");
assert.equal(costMicro({ model: "claude-opus-5-5", inTokens: 0, outTokens: 0, cacheRead: 0, cacheWrite: 0, searches: 6 }), 60_000, "6 searches at $10 per 1,000 is $0.06");
assert.equal(costMicro({ ...e, model: "claude-sonnet-5-5" }, { sonnet: { in: 6, out: 0, cacheRead: 0, cacheWrite: 0 } }), 6_000_000, "the admin's own prices win");
assert.equal(costMicro({ model: "claude-sonnet-5-5", inTokens: NaN, outTokens: -5, cacheRead: 0, cacheWrite: 0, searches: 0 }), 0);

// Reading each provider's usage
assert.deepEqual(fromAnthropicUsage({ input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 5, cache_creation_input_tokens: 7, server_tool_use: { web_search_requests: 2 } }), { inTokens: 10, outTokens: 20, cacheRead: 5, cacheWrite: 7, searches: 2 });
assert.deepEqual(fromAnthropicUsage(undefined), { inTokens: 0, outTokens: 0, cacheRead: 0, cacheWrite: 0, searches: 0 });
assert.deepEqual(fromGeminiUsage({ promptTokenCount: 100, cachedContentTokenCount: 30, candidatesTokenCount: 40, thoughtsTokenCount: 10 }), { inTokens: 70, outTokens: 50, cacheRead: 30, cacheWrite: 0, searches: 0 });
assert.equal(metricKey("Receipt OCR!"), "receipt_ocr_"); assert.equal(metricKey(""), "unknown");

// Tallies add up, and a failed call counts as an error
const t = addTally(tallyOf({ provider: "anthropic", model: "claude-haiku-5-5", feature: "x", inTokens: 100, outTokens: 50, cacheRead: 0, cacheWrite: 0, searches: 0, ok: true, ms: 300 }), tallyOf({ provider: "anthropic", model: "claude-haiku-5-5", feature: "x", inTokens: 0, outTokens: 0, cacheRead: 0, cacheWrite: 0, searches: 0, ok: false, ms: 100 }));
assert.deepEqual([t.calls, t.errors, t.inTokens, t.outTokens, t.ms], [2, 1, 100, 50, 400]);

// Report: days filled in, totals, breakdowns by cost, month projection
const day = (date: string, cost: number, calls: number, extra: Partial<DayMeter> = {}): DayMeter => ({ ...emptyTally(), date, costMicro: cost, calls, inTokens: calls * 100, outTokens: calls * 10, models: {}, features: {}, ...extra });
const docs = [
  day("2026-12-01", 1_000_000, 4, { models: { "claude-opus-5-5": { calls: 1, costMicro: 900_000 }, "gemini-flash-latest": { calls: 3, costMicro: 100_000 } }, features: { assistant: { calls: 4, costMicro: 1_000_000 } } }),
  day("2026-12-03", 2_000_000, 6, { models: { "claude-opus-5-5": { calls: 2, costMicro: 1_800_000 } }, features: { assistant: { calls: 2, costMicro: 1_000_000 }, marketing_ideas: { calls: 4, costMicro: 1_000_000 } } })
];
const r = buildMeterReport(docs, "2026-12-01", "2026-12-03", docs, "2026-12-03");
assert.deepEqual(r.days.map(d => [d.date, d.calls]), [["2026-12-01", 4], ["2026-12-02", 0], ["2026-12-03", 6]]);
assert.equal(r.total.costMicro, 3_000_000); assert.equal(r.total.calls, 10);
assert.deepEqual(r.byModel.map(m => m.name), ["claude-opus-5-5", "gemini-flash-latest"]); assert.equal(r.byModel[0].costMicro, 2_700_000);
assert.deepEqual(r.byFeature.map(f => f.name), ["assistant", "marketing_ideas"]); assert.equal(r.byFeature[0].costMicro, 2_000_000);
assert.equal(r.month.costMicro, 3_000_000); assert.equal(r.month.daysIn, 3); assert.equal(r.month.daysInMonth, 31); assert.equal(r.month.projectedMicro, 31_000_000);

// Settings and budget alerts
assert.deepEqual(cleanAiSettings({}), { monthlyBudgetUsd: 0, pauseWhenOver: false, prices: {}, alerted: { month: "", levels: [] } });
const s = cleanAiSettings({ monthlyBudgetUsd: "50.499", pauseWhenOver: true, prices: { Opus: { in: 6, out: "x", cacheRead: -1, cacheWrite: 1 }, bad: 5 }, alerted: { month: "2026-12", levels: [80, 7] } });
assert.equal(s.monthlyBudgetUsd, 50.5); assert.equal(s.pauseWhenOver, true); assert.deepEqual(s.prices, { opus: { in: 6, out: 0, cacheRead: 0, cacheWrite: 1 } }); assert.deepEqual(s.alerted, { month: "2026-12", levels: [80] });
assert.equal(effectivePrices(s).opus.in, 6); assert.equal(effectivePrices(s).sonnet.in, DEFAULT_PRICES.sonnet.in);
assert.deepEqual(newAlertLevels(40_000_000, 50, { month: "2026-12", levels: [] }, "2026-12"), [80]);
assert.deepEqual(newAlertLevels(40_000_000, 50, { month: "2026-12", levels: [80] }, "2026-12"), []);
assert.deepEqual(newAlertLevels(55_000_000, 50, { month: "2026-12", levels: [80] }, "2026-12"), [100]);
assert.deepEqual(newAlertLevels(45_000_000, 50, { month: "2026-11", levels: [80, 100] }, "2026-12"), [80], "a new month starts over");
assert.deepEqual(newAlertLevels(99_000_000, 0, { month: "", levels: [] }, "2026-12"), [], "no budget, no alerts");
console.log("aiCost tests passed");

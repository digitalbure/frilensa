import assert from "node:assert/strict";
import { countsAsApiCall, isGearSync } from "../src/lib/apiPlan";
import { cleanPlatformConfig, DEFAULT_PLATFORM_CONFIG, planHighlights } from "../src/lib/platformConfigShared";
import { featureProblem } from "../src/lib/billing";

// MCP: only a tool call counts, not the handshake or the tool list.
assert.equal(countsAsApiCall({ originalUrl: "/api/v1/summary" }), true);
assert.equal(countsAsApiCall({ originalUrl: "/mcp", body: { method: "initialize" } }), false);
assert.equal(countsAsApiCall({ originalUrl: "/mcp", body: { method: "tools/list" } }), false);
assert.equal(countsAsApiCall({ originalUrl: "/mcp", body: { method: "tools/call", params: { name: "list_documents" } } }), true);
assert.equal(countsAsApiCall({ originalUrl: "/mcp?x=1", body: [{ method: "tools/list" }, { method: "tools/call" }] }), true);
assert.equal(countsAsApiCall({ originalUrl: "/mcp", body: undefined }), false);

// Gear sync stays open.
assert.equal(isGearSync("/api/v1/gear"), true);
assert.equal(isGearSync("/api/v1/gear/abc?source=packer_tools"), true);
assert.equal(isGearSync("/api/v1/gearbox"), false);
assert.equal(isGearSync("/api/v1/clients"), false);

// Defaults: Free reads with a small allowance, paid plans write and are unlimited.
const plans = DEFAULT_PLATFORM_CONFIG.plans;
assert.equal(plans.free.features.allowApiWrites, false);
assert.equal(plans.free.limits.maxApiCallsPerMonth, 100);
for (const t of ["pro", "premium"] as const) {
  assert.equal(plans[t].features.allowApiWrites, true);
  assert.equal(plans[t].limits.maxApiCallsPerMonth, -1);
}
assert.match(featureProblem(plans, "free", "allowApiWrites") || "", /Upgrade to Pro/);
assert.equal(featureProblem(plans, "pro", "allowApiWrites"), null);
assert.ok(planHighlights(plans.free).some(h => /Read-only assistant \(MCP\) and API access, up to 100 calls a month/.test(h)));
assert.ok(planHighlights(plans.pro).some(h => /Assistant \(MCP\) and API access, with drafts$/.test(h)));

// A plan list saved before this existed gets the defaults; admin edits are kept and cleaned.
const old = JSON.parse(JSON.stringify(plans));
for (const t of Object.keys(old)) { delete old[t].limits.maxApiCallsPerMonth; delete old[t].features.allowApiWrites; }
const cleaned = cleanPlatformConfig({ plans: old });
assert.equal(cleaned.plans.free.features.allowApiWrites, false);
assert.equal(cleaned.plans.free.limits.maxApiCallsPerMonth, 100);
const edited = cleanPlatformConfig({ plans: { ...plans, free: { ...plans.free, limits: { ...plans.free.limits, maxApiCallsPerMonth: 0 }, features: { ...plans.free.features, allowApiWrites: true } } } });
assert.equal(edited.plans.free.limits.maxApiCallsPerMonth, 0);
assert.equal(edited.plans.free.features.allowApiWrites, true);
assert.ok(planHighlights(edited.plans.free).includes("No assistant (MCP) or API access"));

console.log("apiPlan tests passed");

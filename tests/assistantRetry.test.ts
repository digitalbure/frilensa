import assert from "node:assert/strict";
import { fetchWithRetry, explainAssistantFailure, shouldRetry } from "../src/lib/assistantRetry";

const res = (status: number) => new Response("{}", { status });
const noSleep = async () => {};

let calls = 0;
let r = await fetchWithRetry(async () => (++calls < 3 ? res(503) : res(200)), { sleep: noSleep });
assert.equal(r.status, 200); assert.equal(calls, 3);

calls = 0;
r = await fetchWithRetry(async () => { calls++; throw new TypeError("network"); }, { sleep: noSleep }).catch(e => e as any);
assert.ok(r instanceof TypeError); assert.equal(calls, 3);

calls = 0;
r = await fetchWithRetry(async () => { calls++; return res(429); }, { sleep: noSleep });
assert.equal(r.status, 429); assert.equal(calls, 1, "rate limits are not retried");

calls = 0; let retried = 0;
r = await fetchWithRetry(async () => { calls++; return res(500); }, { sleep: noSleep, onRetry: () => retried++ });
assert.equal(r.status, 500); assert.equal(calls, 3); assert.equal(retried, 2);

assert.ok(shouldRetry(undefined, true)); assert.ok(!shouldRetry(400, false));
assert.ok(!/didn't respond/.test(explainAssistantFailure({ status: 503 })));
assert.match(explainAssistantFailure({ status: 429 }), /hour/);
console.log("assistantRetry ok");

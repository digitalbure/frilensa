// Frilensa fits the Marketing Brain's host contract. Run: npm run test:unit
import assert from "node:assert/strict";
import { hostProblems } from "../packages/marketing-core/src/marketingHost";
import { frilensaHost } from "../server/marketingHost";

const host = frilensaHost("admin@example.com");
assert.deepEqual(hostProblems(host), []);
assert.deepEqual(host.identity(), { id: "frilensa", actor: "admin@example.com" });
assert.deepEqual(await host.channels(), [], "sending stays with the schedule");
assert.equal((await host.send({ channel: "facebook", text: "x" })).ok, false);
console.log("frilensa host ok");

// The contract a platform implements to plug in the Marketing Brain. Run: npm run test:unit
import assert from "node:assert/strict";
import { canSend, hostProblems, kitProblems, memoryStore, STORE_KINDS, type MarketingHost } from "../packages/marketing-core/src/marketingHost";

const kit: any = { kitVersion: 1, generatedAt: "x", app: { id: "demo", name: "Demo", tagline: "", url: "https://demo.example", supportEmail: "help@demo.example" }, brand: {}, profile: { voice: "" }, features: [] };

assert.ok(hostProblems(null)[0]); assert.equal(hostProblems({}).length, 6, "every part is named when missing");
const host: MarketingHost = {
  identity: () => ({ id: "demo", actor: "a" }), kit: async () => kit, results: async () => ({ total: 0, byChannel: {} }),
  store: memoryStore(), channels: async () => ["facebook"], send: async () => ({ ok: true })
};
assert.deepEqual(hostProblems(host), []);
assert.deepEqual(hostProblems({ ...host, store: { get: host.store.get } as any }), ["Missing store.list().", "Missing store.put().", "Missing store.remove()."]);

// A kit: an https app, a profile, features, and no stray emails
assert.deepEqual(kitProblems(kit), []);
assert.ok(kitProblems({ ...kit, app: { ...kit.app, url: "http://x" } }).some(p => /https/.test(p)));
assert.ok(kitProblems({ ...kit, proof: [{ label: "Contact", value: "jane@client.example" }] } as any).some(p => /email/.test(p)));
assert.deepEqual(kitProblems({ ...kit, proof: [{ label: "Support", value: "help@demo.example" }] } as any), [], "the support address is allowed");
assert.ok(kitProblems({} as any).length >= 3);

// Channels: connected, and not empty
assert.ok(canSend(["facebook"], { channel: "facebook", text: "Bula" })); assert.ok(!canSend(["facebook"], { channel: "tiktok", text: "Bula" })); assert.ok(!canSend(["facebook"], { channel: "facebook", text: "  " }));

// The memory store works for every kind, copies what it keeps, and refuses unknown kinds
for (const k of STORE_KINDS) {
  const s = memoryStore(); const rec = { id: "a", n: 1 };
  await s.put(k, rec); rec.n = 2;
  assert.equal((await s.get(k, "a"))!.n, 1, "a stored record is a copy"); assert.equal((await s.list(k)).length, 1);
  await s.remove(k, "a"); assert.equal(await s.get(k, "a"), null);
}
await assert.rejects(() => memoryStore().get("users" as any, "a"), /Unknown kind/);
console.log("marketing host ok");

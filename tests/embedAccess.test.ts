// Who may embed a page: paid plans, grandfathered pages, and the websites an owner lists. Run: npm run test:unit
import assert from "node:assert/strict";
import { cleanEmbedSites, embedAccess, frameSources, grandfathered, EMBED_GATE_FROM, MAX_EMBED_SITES } from "../src/lib/embedAccess";

assert.deepEqual(cleanEmbedSites("Example.com, https://shop.example.com/path?x=1 http://plain.example.com javascript:alert(1) https://*.bad.com localhost https://user:pw@evil.example.com"), ["https://example.com", "https://shop.example.com"]);
assert.deepEqual(cleanEmbedSites(["https://a.example.com", "https://a.example.com/", "A.EXAMPLE.COM", 5, null]), ["https://a.example.com"]);
assert.deepEqual(cleanEmbedSites(undefined), []);
assert.equal(cleanEmbedSites(Array.from({ length: 30 }, (_, i) => `s${i}.example.com`)).length, MAX_EMBED_SITES);
assert.deepEqual(cleanEmbedSites("https://x.example.com;frame-ancestors *"), ["https://x.example.com"], "a typed directive never reaches the header");

const OLD = "2026-12-01T00:00:00Z", NEW = `${EMBED_GATE_FROM}T00:00:00Z`;
assert.ok(grandfathered(OLD) && !grandfathered(NEW) && !grandfathered(undefined));
const free = "Booking page embedded on your website is not part of the Free Starter plan.";
// Paid (or paid plans off): needs a list of websites
assert.deepEqual(frameSources(embedAccess({ planProblem: null, claimedAt: NEW })), null, "paid, no website listed: shown nowhere yet");
assert.deepEqual(frameSources(embedAccess({ planProblem: null, claimedAt: NEW, sites: "shop.example.com" })), ["'self'", "https://shop.example.com"]);
// Free, new page: never framed, even if a list was typed
const blocked = embedAccess({ planProblem: free, claimedAt: NEW, sites: "shop.example.com" });
assert.equal(blocked.allowed, false); assert.equal(blocked.problem, free); assert.equal(frameSources(blocked), null);
// Free, old page: unchanged on any website; a list, if they set one, is honoured
const legacy = embedAccess({ planProblem: free, claimedAt: OLD });
assert.ok(legacy.allowed && legacy.grandfathered && !legacy.paid && legacy.problem === null); assert.deepEqual(frameSources(legacy), ["*"]);
assert.deepEqual(frameSources(embedAccess({ planProblem: free, claimedAt: OLD, sites: "shop.example.com" })), ["'self'", "https://shop.example.com"]);
// Old page while paid plans are off: still unchanged
assert.deepEqual(frameSources(embedAccess({ planProblem: null, claimedAt: OLD })), ["*"]);
// Unknown claim date on a free plan: not grandfathered
assert.equal(embedAccess({ planProblem: free }).allowed, false);
console.log("embed access ok");

// Unit tests for the Marketing Brain (brand kit and campaigns). Run: npm run test:unit
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildBrandKit, buildCampaign, campaignLink, campaignSlug, checkBrief, cleanProfile, kitAsText, parseFeatures, roundForClaim, DEFAULT_MARKETING_PROFILE } from "../src/lib/marketingBrain";
import { parseChangelog } from "../src/lib/changelog";

// Features: only ✅ items, cleaned of markdown, file paths and version tags
const f = parseFeatures(`# Features\n- ✅ works\n- ⚠️ gap\n### Invoicing\n- ✅ **Quotes** and \`invoices\` (\`server/x.ts\`) *(4.2.0)*\n- ⚠️ Not done\n- ❌ No\n### Empty\n- ⚠️ nothing`);
assert.deepEqual(f, [{ area: "Invoicing", items: ["Quotes and invoices"] }], "the key above the first heading is not a feature");
const real = parseFeatures(fs.readFileSync("docs/FEATURES.md", "utf8"));
assert.ok(real.length > 3 && real.every(g => g.items.every(i => !i.includes("⚠️") && !i.includes("`"))), "real FEATURES.md parses");

// Proof points: rounded down, nothing too small to boast about
assert.equal(roundForClaim(12840), "12,000+"); assert.equal(roundForClaim(381220), "380,000+"); assert.equal(roundForClaim(150), "150+"); assert.equal(roundForClaim(99), ""); assert.equal(roundForClaim(NaN), "");

// Profile cleaning
const p = cleanProfile({ voice: "  Warm  ", hashtags: ["Fiji", "#Bula"], audiences: [{ name: "Crews", who: "Film crews" }], wordsToAvoid: "nope" });
assert.equal(p.voice, "Warm"); assert.deepEqual(p.hashtags, ["#Fiji", "#Bula"]); assert.equal(p.audiences[0].id, "audience-1");
assert.deepEqual(p.wordsToAvoid, DEFAULT_MARKETING_PROFILE.wordsToAvoid, "bad input falls back");

const kit = buildBrandKit({
  app: { id: "frilensa", name: "Frilensa", tagline: "Invoicing and Fiji tax for freelancers", url: "https://frilensa.com", supportEmail: "support@frilensa.com" },
  brand: { primaryColor: "#0284c7", accentColor: "#14b8a6", logoUrl: "https://frilensa.com/logo.png", iconUrl: "" },
  featuresMarkdown: "### Getting paid\n- ✅ Pay now with PayPal and card\n- ✅ WhatsApp reminders\n### Books\n- ✅ VAT return",
  releases: parseChangelog(fs.readFileSync("CHANGELOG.md", "utf8")),
  plans: [{ id: "free", name: "Free Starter", price: 0, limits: { maxInvoicesPerMonth: 5, maxClients: -1 }, features: { allowClientPortal: true, allowMultiCurrency: false } }, { id: "pro", name: "Pro", price: 25 }],
  currency: "FJD", help: ["Send your first invoice"], totals: { workspaces: 1234, documents: 50, activeMonth: 0 }, now: "2026-12-03T00:00:00Z"
});
assert.equal(kit.kitVersion, 1); assert.equal(kit.features.length, 2);
assert.deepEqual(kit.proof, [{ label: "businesses and freelancers using it", value: "1,200+" }], "small numbers left out");
assert.ok(kit.plans[0].highlights.includes("invoices per month: 5") && kit.plans[0].highlights.includes("clients: unlimited") && kit.plans[0].highlights.includes("client portal"));
assert.ok(!kit.plans[0].highlights.some(h => h.includes("multi currency")), "switched-off features aren't claimed");
assert.ok(kit.releases.length >= 1 && kit.releases[0].highlights.length >= 1 && !kit.releases[0].highlights[0].includes("**"));
assert.ok(kit.rules.some(r => /FRCS/.test(r)) && kit.rules.some(r => /invent/.test(r)));
const text = kitAsText(kit);
assert.match(text, /Pay now with PayPal and card/); assert.match(text, /1,200\+ businesses/); assert.match(text, /Pro: FJD 25 a month/);

// Campaigns
assert.equal(campaignSlug("Tax Time Push!", "2027-01-05"), "tax-time-push-270105");
assert.equal(campaignLink("https://frilensa.com", "s", "tiktok"), "https://frilensa.com/?utm_source=tiktok&utm_medium=social&utm_campaign=s");
assert.match(checkBrief({ name: "x", goal: "feature", audienceId: "freelancers", channels: ["facebook"], startDate: "2027-01-05", weeks: 2 }, kit)!, /feature/);
assert.match(checkBrief({ name: "x", goal: "signups", audienceId: "nobody", channels: ["facebook"], startDate: "2027-01-05", weeks: 2 }, kit)!, /audience/);
assert.equal(checkBrief({ name: "x", goal: "signups", audienceId: "freelancers", channels: ["facebook"], startDate: "2027-01-05", weeks: 2 }, kit), null);

const c = buildCampaign(kit, { name: "Get paid faster", goal: "signups", audienceId: "freelancers", channels: ["instagram", "tiktok", "linkedin"], startDate: "2027-01-04", weeks: 2 });
assert.equal(c.slug, "get-paid-faster-270104");
assert.equal(c.posts.length, (3 + 2 + 1) * 2, "posts per week by channel");
assert.deepEqual(c.posts.map(p => p.n), c.posts.map((_, i) => i + 1));
assert.ok(c.posts.every((p, i) => i === 0 || p.date >= c.posts[i - 1].date), "in date order");
assert.ok(c.posts.every(p => p.date >= "2027-01-04" && p.date <= "2027-01-17"), "within the weeks");
assert.ok(c.posts.filter(p => p.channel === "tiktok").every(p => p.format.ratio === "9:16"));
assert.ok(c.posts.every(p => p.link === c.links[p.channel] && p.link.includes("utm_campaign=get-paid-faster-270104")));
assert.ok(c.posts.every(p => /#0284C7/.test(p.visualPrompt) && /#14B8A6/.test(p.visualPrompt)), "brand colours in every visual prompt");
assert.ok(c.posts.filter(p => p.format.ratio === "9:16").every(p => /hook in the first 2 seconds/.test(p.visualPrompt)));
assert.ok(new Set(c.posts.map(p => p.angle)).size >= 5, "angles vary");
assert.match(c.copyPrompt, /Freelancers and creatives/); assert.match(c.copyPrompt, /Never use: .*FRCS approved/); assert.match(c.copyPrompt, /There is no special offer/);
assert.match(c.copyPrompt, /12\. \d{4}-\d{2}-\d{2} · /); assert.match(c.creativePrompt, /never publish anything/);

const feat = buildCampaign(kit, { name: "Reminders", goal: "feature", focus: "WhatsApp reminders", audienceId: "freelancers", channels: ["facebook"], startDate: "2027-02-01", weeks: 1 });
assert.ok(feat.posts.every(p => p.feature === "WhatsApp reminders"));
const rel = buildCampaign(kit, { name: "New version", goal: "release", releaseVersion: kit.releases[0].version, audienceId: "freelancers", channels: ["x"], startDate: "2027-02-01", weeks: 1 });
assert.ok(rel.posts.every(p => kit.releases[0].highlights.includes(p.feature))); assert.match(rel.copyPrompt, new RegExp(`Announce version ${kit.releases[0].version.replace(/\./g, "\\.")}`));
assert.throws(() => buildCampaign(kit, { name: "", goal: "signups", audienceId: "freelancers", channels: ["x"], startDate: "2027-02-01", weeks: 1 }), /name/);

console.log("marketing brain checks passed");

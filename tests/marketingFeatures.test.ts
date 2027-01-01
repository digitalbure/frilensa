// Unit tests for how the Marketing Brain picks features: what may be promoted, relevance picking, plans and billing,
// ideas keeping their features, and the checks. Uses the real docs/FEATURES.md. Run: npm run test:unit
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildBrandKit, buildCampaign, checkConcept, checkDraft, draftNeedsRewrite, draftSystemPrompt, kitAsText, kitFeatureList, conceptSystemPrompt, type BrandKit, type CampaignBrief } from "@marketing-core/marketingBrain";
import { buildCatalog, classifyFeature, cleanFeatureState, featureId, featureLines, internalWording, storedFeatureState } from "@marketing-core/marketingFeatures";
import { audienceFlags, briefFromIdea, cleanIdea, ideaSystemPrompt, IDEA_SCHEMA } from "@marketing-core/marketingIdeas";
import { DEFAULT_PLATFORM_CONFIG } from "../src/lib/platformConfigShared";

const md = fs.readFileSync("docs/FEATURES.md", "utf8");
const plans = Object.values(DEFAULT_PLATFORM_CONFIG.plans).map((p: any) => ({ id: p.id, name: p.name, price: p.price, description: p.description, limits: p.limits, features: p.features }));
const mk = (over: any = {}): BrandKit => buildBrandKit({
  app: { id: "frilensa", name: "Frilensa", tagline: "Invoicing and bookkeeping for Fiji", url: "https://frilensa.com/", supportEmail: "" },
  brand: { primaryColor: "#0ea5e9", accentColor: "#f59e0b", logoUrl: "", iconUrl: "" },
  featuresMarkdown: md, releases: [], currency: "FJD", help: [], plans, billing: { paidPlansOn: false }, now: "2027-01-05T00:00:00Z", ...over
});
const kit = mk();
const all = featureLines(md);
const catalog = buildCatalog(all);

// ---- Defaults: internal, admin-only and security items are held back; customer features are promoted
const held = (re: RegExp) => catalog.entries.filter(e => re.test(e.source));
for (const re of [/sign-in/i, /auto-logout/i, /Sign-up control/i, /invite codes/i, /Admin →/, /REST API and MCP/, /Branded emails/]) {
  assert.ok(held(re).length && held(re).every(e => !e.promote), `held back by default: ${re}`);
}
for (const re of [/^Pay now on invoices/, /^Expense logging/, /^VAT return for any period/, /^Document builder/, /^P&L with category/]) {
  assert.ok(held(re).length && held(re).every(e => e.promote), `promoted by default: ${re}`);
}
assert.ok(catalog.entries.filter(e => e.area === "Platform").every(e => !e.promote), "the Platform area is held back until reviewed");
assert.equal(classifyFeature("Billing", "Email via `RESEND_API_KEY`").promote, false);
assert.equal(classifyFeature("Billing", "Quotes and invoices").promote, true);
assert.ok(internalWording("see server/marketing.ts") && internalWording("set RESEND_API_KEY") && internalWording("Admin → Modules") && !internalWording("Home → Who owes you") && !internalWording("Pay with M-PAiSA"), "developer wording is spotted, plain wording is not");

// ---- The kit carries promoted features only, in customer wording
const promotedTexts = kitFeatureList(kit).map(f => f.text);
assert.equal(promotedTexts.length, catalog.entries.filter(e => e.promote).length);
for (const e of catalog.entries.filter(x => !x.promote)) assert.ok(!promotedTexts.includes(e.text) && !kit.features.some(g => g.items.includes(e.text)), `held back and not in the kit: ${e.source.slice(0, 40)}`);
const text = kitAsText(kit);
for (const bad of ["auto-logout", "invite codes", "RESEND_API_KEY", "firestore.rules", "server/", "Admin →"]) {
  assert.ok(!text.includes(bad), `"${bad}" is not in the kit text`);
  assert.ok(!draftSystemPrompt(kit).includes(bad) && !conceptSystemPrompt(kit).includes(bad) && !ideaSystemPrompt(kit, false).includes(bad), `"${bad}" is not in any prompt`);
}
assert.ok(promotedTexts.every(t => !internalWording(t)), "no promoted feature carries developer wording");

// ---- The kava campaign: a 2-week sign-ups campaign on Facebook and LinkedIn
const kava: CampaignBrief = { name: "Kava Bill: know before you grow or sell", goal: "signups", audienceId: "freelancers", channels: ["facebook", "linkedin"], startDate: "2027-01-11", weeks: 2, notes: "Yaqona farmers, vendors, processors and exporters: receipts, invoices, VAT, CSV exports and accountants." };
const c = buildCampaign(kit, kava);
assert.equal(c.posts.length, 8);
const banned = /sign-in|sign in|auto-logout|inactivity|sign-up control|invite code|workspace switcher|ventures|firestore|server\/|Admin/i;
for (const p of c.posts) assert.ok(!banned.test(p.feature), `no sign-in, security or switcher feature: ${p.feature}`);
assert.ok(c.posts.filter(p => /receipt|invoice|VAT|CSV|expense|report|export|bank|P&L/i.test(p.feature)).length >= 6, "features come from receipts, invoices, VAT, exports and reports");
assert.equal(new Set(c.posts.map(p => p.feature)).size, 8, "no feature repeats while there are others that fit");
// Same campaign twice is the same plan (deterministic), and post numbers and dates don't depend on features
assert.deepEqual(buildCampaign(kit, kava).posts.map(p => [p.n, p.date, p.channel, p.feature]), c.posts.map(p => [p.n, p.date, p.channel, p.feature]));
assert.deepEqual(c.posts.map(p => p.n), [1, 2, 3, 4, 5, 6, 7, 8]);
// No feature twice on one day
for (const d of new Set(c.posts.map(p => p.date))) { const f = c.posts.filter(p => p.date === d).map(p => p.feature); assert.equal(new Set(f).size, f.length, `no repeat on ${d}`); }
// Nothing non-promoted in any post or prompt
for (const p of c.posts) assert.ok(promotedTexts.includes(p.feature), "every post feature is a promoted feature");
assert.ok(!c.copyPrompt.includes("auto-logout") && !c.creativePrompt.includes("invite codes"));

// ---- The ask: plan-aware, and billing-aware
const ask = c.posts.find(p => p.angle === "The ask")!;
assert.equal(ask.plan, "free", "while paid plans are off the ask invites people to the free plan");
assert.match(ask.angleBrief, /Free Starter/); assert.doesNotMatch(ask.angleBrief, /FJD|Pro Consultant|Premium/);
assert.ok(kit.rules.some(r => /Paid plans are not on yet/.test(r)), "a rule says so");
assert.doesNotMatch(kitAsText(kit), /Pro Consultant|FJD 25|FJD 50/, "paid plans are left out of the kit text while they are off");
const kitOn = mk({ billing: { paidPlansOn: true } });
assert.match(kitAsText(kitOn), /Pro Consultant/); assert.ok(!kitOn.rules.some(r => /Paid plans are not on yet/.test(r)));
const switcher = kitFeatureList(kit).find(f => /Workspace switcher/.test(f.text))!;
assert.equal(switcher.minPlan, "pro", "the switcher needs a plan with more than one business");
for (const only of [kit, kitOn]) {
  const forced = buildCampaign(only, { ...kava, features: [switcher.id] });
  const a = forced.posts.find(p => p.angle === "The ask")!;
  if (only === kit) assert.notEqual(a.feature, switcher.text, "Free Starter is never paired with a feature it does not include");
  else { assert.equal(a.feature, switcher.text); assert.equal(a.plan, "pro", "with paid plans on the ask names the plan that includes it"); }
}

// ---- features on the brief restrict the pool; unknown ids fall back to ranking
const chosen = kitFeatureList(kit).filter(f => /^P&L|^VAT return|^Document builder/.test(f.text)).map(f => f.id);
const only = buildCampaign(kit, { ...kava, features: chosen });
assert.ok(only.posts.every(p => chosen.includes(kitFeatureList(kit).find(f => f.text === p.feature)!.id)), "posts take features only from the chosen ones");
assert.deepEqual(buildCampaign(kit, { ...kava, features: ["nope"] }).posts.map(p => p.feature), c.posts.map(p => p.feature), "unknown ids fall back to the planner's picks");

// ---- goal feature and release keep their behaviour; release highlights skip internal items
assert.ok(buildCampaign(kit, { ...kava, goal: "feature", focus: "WhatsApp reminders" }).posts.every(p => p.feature === "WhatsApp reminders"));
const rel = mk({ releases: [{ version: "9.9.9", date: "2027-01-01", sections: [{ heading: "Added", items: ["Marketing → Brand kit → Assets: keep the logo pack.", "Download your receipts as one CSV for your accountant."] }] }] });
const relC = buildCampaign(rel, { ...kava, goal: "release", releaseVersion: "9.9.9" });
assert.ok(relC.posts.every(p => /receipts as one CSV/.test(p.feature)), "release posts skip admin-only highlights");
const relNone = mk({ releases: [{ version: "9.9.9", date: "2027-01-01", sections: [{ heading: "Added", items: ["Admin → Modules: a new switch."] }] }] });
assert.ok(buildCampaign(relNone, { ...kava, goal: "release", releaseVersion: "9.9.9" }).posts.every(p => p.feature === relNone.app.tagline), "nothing marketable: the tagline");

// ---- Rebuilding a saved campaign keeps hand edits
const edited = buildCampaign(kit, kava, { edits: { "3": { feature: "WhatsApp reminders", angle: "My angle", editedAt: "2027-01-06T00:00:00Z" } } });
assert.equal(edited.posts[2].feature, "WhatsApp reminders"); assert.equal(edited.posts[2].angle, "My angle"); assert.equal(edited.posts[2].edited, true);
assert.equal(edited.posts[3].feature, c.posts[3].feature, "other posts are unchanged");

// ---- The copy-is-old notice
const post = c.posts[0];
assert.equal(draftNeedsRewrite({ updatedAt: "2027-01-06", feature: post.feature }, post, undefined, "signups"), false);
assert.equal(draftNeedsRewrite({ updatedAt: "2027-01-06", feature: "Something else" }, post, undefined, "signups"), true, "the feature changed since the copy was written");
assert.equal(draftNeedsRewrite({ updatedAt: "2027-01-06" }, post, undefined, "signups"), true, "a draft that never recorded its feature is treated as old");
assert.equal(draftNeedsRewrite({ updatedAt: "2027-01-06" }, post, undefined, "feature"), false, "goal feature keeps its feature");
assert.equal(draftNeedsRewrite({ updatedAt: "2027-01-06" }, post, { feature: "x" }, "signups"), false, "a hand-set feature wins");
assert.equal(draftNeedsRewrite({ updatedAt: "2027-01-05", feature: post.feature }, post, { editedAt: "2027-01-06" }, "signups"), true, "the concept was edited after the copy");
assert.equal(draftNeedsRewrite(undefined, post, undefined, "signups"), false, "no draft, nothing to rewrite");

// ---- Checks on concepts and drafts
assert.match(checkConcept({ feature: "Inactivity auto-logout (configurable, default 15 minutes)." }, kit).join(" "), /isn't a promoted feature/);
assert.match(checkConcept({ angleBrief: "Set RESEND_API_KEY and check firestore.rules" }, kit).join(" "), /developer wording/);
assert.ok(!checkConcept({ feature: post.feature }, kit).some(f => /promoted|developer/.test(f)), "a promoted feature is fine");
assert.match(checkConcept({ angleBrief: "Try Pro Consultant today" }, kit, undefined, ask).join(" "), /Names the Pro Consultant plan, but paid plans are not on yet/);
assert.match(checkConcept({ angleBrief: "Get the switcher on Free Starter", feature: switcher.text }, kit).join(" "), /needs Pro Consultant or higher, but this puts it on Free Starter/);
const ok = { hook: "Know your numbers", copy: "Your receipts, invoices and VAT in one place.", hashtags: ["#Fiji"], altText: "A phone" };
assert.deepEqual(checkDraft(ok, post, kit), [], JSON.stringify(checkDraft(ok, post, kit)));
assert.match(checkDraft({ ...ok, copy: "Go to Admin → Modules and set RESEND_API_KEY" }, post, kit).join(" "), /developer wording/);
assert.match(checkDraft(ok, { ...post, feature: "Inactivity auto-logout (configurable, default 15 minutes)." }, kit).join(" "), /isn't a promoted feature/);
assert.match(checkDraft({ ...ok, copy: "Join on Premium Agency" }, post, kit).join(" "), /paid plans are not on yet/);
assert.ok(!checkDraft({ ...ok, copy: "Join on Premium Agency" }, post, kitOn).join(" ").includes("not on yet"));
// A kit from before features were curated still works (no index, no billing)
const old = JSON.parse(JSON.stringify(kit)); delete old.featureIndex; delete old.billing;
assert.ok(kitFeatureList(old).length === kitFeatureList(kit).length && buildCampaign(old, kava).posts.length === 8);
assert.deepEqual(checkDraft(ok, buildCampaign(old, kava).posts[0], old), []);

// ---- The admin's choices: stable ids, rewording, new and vanished features, safe wording
const lines = featureLines("### Billing\n- ✅ Partial payments and payment logging with FX and bank-fee deductions.\n- ✅ PDF export and print, with branding and a QR code.\n### Books\n- ✅ VAT return for any period");
const cat1 = buildCatalog(lines);
assert.equal(cat1.entries[0].id, featureId("Billing", "Partial payments and payment logging with FX and bank-fee deductions."));
const saved = cleanFeatureState({ reviews: cat1.entries.map(e => ({ id: e.id, promote: e.id !== cat1.entries[1].id, text: e.id === cat1.entries[0].id ? "Take part payments and keep track of what's left." : "", tags: ["payments", "bogus"], audiences: ["freelancers", "ghost"], minPlan: "pro" })), core: [cat1.entries[0].id, cat1.entries[1].id] }, cat1.entries, kit.profile.audiences, ["free", "pro"], "2027-01-05T00:00:00Z") as any;
assert.equal(typeof saved, "object");
assert.deepEqual(saved.reviews[cat1.entries[0].id].tags, ["payments"]); assert.deepEqual(saved.reviews[cat1.entries[0].id].audiences, ["freelancers"]);
assert.deepEqual(saved.core, [cat1.entries[0].id], "a held-back feature can't be core");
assert.equal(saved.seen.length, 3);
assert.match(cleanFeatureState({ reviews: [{ id: cat1.entries[0].id, promote: true, text: "Uses server/payments.ts" }] }, cat1.entries, [], [], "x") as string, /developer wording/);
// FEATURES.md is reworded: the choice follows (and keeps its id); a new line is marked new; a vanished one is an orphan
const reworded = featureLines("### Billing\n- ✅ Partial payments and payment logging, with FX and bank fee deductions. *(4.99.0)*\n- ✅ Brand new thing about receipts.\n### Books\n- ✅ VAT return for any period");
const cat2 = buildCatalog(reworded, storedFeatureState(JSON.parse(JSON.stringify(saved))));
assert.equal(cat2.entries[0].id, cat1.entries[0].id, "a reworded feature keeps its stored id, so campaigns that chose it still find it");
assert.equal(cat2.entries[0].text, "Take part payments and keep track of what's left.");
assert.equal(cat2.entries[1].isNew, true); assert.equal(cat2.entries[0].isNew, false);
assert.equal(cat2.orphans.length, 1, "the PDF export choice lost its feature"); assert.equal(cat2.orphans[0].id, cat1.entries[1].id);
assert.equal(cat2.entries[2].promote, true);
// Each feature's id doesn't change with version tags or spacing
assert.equal(featureId("A", "Quotes  and invoices *(4.2.0)*".replace(/\*\(.*\)\*/, "")), featureId("A", "Quotes and invoices"));

// ---- Ideas keep their features and get their audience checked
const ideaKit = mk();
const ctx = { id: "b-1", now: "2027-01-05T00:00:00Z", batch: "b", searched: false };
const rawIdea = (over: any = {}) => ({ title: "Know your kava numbers", type: "industry", boldness: "safe", why: "Yaqona farmers and vendors need clean receipts before they sell, and this audience is the closest.", hook: "Know before you grow.", postIdeas: ["Receipts first", "VAT on exports", "Send the CSV"], visualIdea: "A market stall", goal: "signups", audienceId: "freelancers", channels: ["facebook"], suggestedStart: "", weeks: 2, sourceTitle: "", sourceUrl: "", sourceDate: "", risk: "", features: ["VAT return for any period (invoice or payments basis) with warnings, CSV and print; CSV exports for accountants.", "Inactivity auto-logout", "Invented feature that does not exist"], ...over });
const idea = cleanIdea(rawIdea(), ideaKit, new Set(), ctx)!;
assert.equal(idea.features!.length, 1, "unknown and held-back feature text from Claude is dropped");
assert.equal(kitFeatureList(ideaKit).find(f => f.id === idea.features![0])!.text.slice(0, 10), "VAT return");
assert.ok(idea.flags.some(f => /Check the audience/.test(f) && /farmers/.test(f)), `farmers for Freelancers and creatives is flagged: ${idea.flags.join(" | ")}`);
assert.deepEqual(briefFromIdea(idea, ideaKit, "2027-01-05").features, idea.features, "the idea's features reach the brief");
assert.equal(briefFromIdea({ ...idea, features: undefined }, ideaKit, "2027-01-05").features, undefined, "ideas saved before features existed still plan");
const fitting = cleanIdea(rawIdea({ title: "Photographers: VAT on your shoots", why: "Photographers chase VAT at year end.", hook: "Shoot first, VAT later.", postIdeas: ["a"] }), ideaKit, new Set(), ctx)!;
assert.ok(!fitting.flags.some(f => /Check the audience/.test(f)), "no flag when the audience fits");
assert.deepEqual(audienceFlags({ ...idea, audienceId: "ghost" }, ideaKit), ["Check the audience: it is not one of the audiences in the brand kit."]);
assert.ok((IDEA_SCHEMA as any).properties.ideas.items.required.includes("features") && (IDEA_SCHEMA as any).properties.ideas.items.properties.features.type === "array");
assert.match(ideaSystemPrompt(ideaKit, false), /Choose the audience whose problem the idea is about/);

console.log("marketing feature picking tests passed");

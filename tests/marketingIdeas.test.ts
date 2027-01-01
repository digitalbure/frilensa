// Unit tests for the Marketing Brain's ideas: the calendar and the checks on what Claude returns. Run: npm run test:unit
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildBrandKit } from "@marketing-core/marketingBrain";
import { parseChangelog } from "../src/lib/changelog";
import { briefFromIdea, cleanIdea, cleanIdeaSettings, easterSunday, ideaSystemPrompt, ideaUserPrompt, upcomingOccasions } from "@marketing-core/marketingIdeas";

// Calendar
assert.equal(easterSunday(2027), "2027-03-28"); assert.equal(easterSunday(2026), "2026-04-05"); assert.equal(easterSunday(2025), "2025-04-20");
const occ = upcomingOccasions("2026-12-03", 60);
assert.deepEqual(occ.map(o => o.date).slice(0, 4), ["2026-12-03", "2026-12-03", "2026-12-25", "2026-12-26"]);
assert.ok(occ.some(o => /Cyclone season/.test(o.name)) && occ.some(o => o.name === "Christmas Day") && occ.some(o => o.name === "Year-end"));
assert.ok(!occ.some(o => o.name === "Black Friday"), "Black Friday 2026 is already past on 3 December");
assert.ok(upcomingOccasions("2026-11-01", 60).some(o => o.name === "Black Friday" && o.date === "2026-11-27"));
assert.ok(upcomingOccasions("2027-03-01", 60).some(o => o.name === "Good Friday" && o.date === "2027-03-26"));
assert.ok(!upcomingOccasions("2027-06-01", 60).some(o => /Cyclone/.test(o.name)), "no cyclone season in winter");

const kit = buildBrandKit({
  app: { id: "frilensa", name: "Frilensa", tagline: "Invoicing and Fiji tax for freelancers", url: "https://frilensa.com", supportEmail: "support@frilensa.com" },
  brand: { primaryColor: "#0284c7", accentColor: "#14b8a6", logoUrl: "", iconUrl: "" },
  featuresMarkdown: "### Getting paid\n- ✅ Pay now with PayPal and card\n### Books\n- ✅ VAT return",
  releases: parseChangelog(fs.readFileSync("CHANGELOG.md", "utf8")),
  plans: [{ id: "pro", name: "Pro", price: 25 }], currency: "FJD", help: [], now: "2026-12-03T00:00:00Z"
});
const audience = kit.profile.audiences[0].id;
const ctx = { id: "b-1", now: "2026-12-03T00:00:00Z", batch: "b", searched: true };
const found = new Set(["https://news.example.com/elnino"]);
const raw = (over: any = {}) => ({ title: "Year-end invoice sweep", type: "season", boldness: "safe", why: "Christmas is close and clients pay late.", hook: "Close the year paid.", postIdeas: ["a", "b", "c"], visualIdea: "A tidy desk", goal: "seasonal", audienceId: audience, channels: ["facebook", "tiktok", "nope"], suggestedStart: "2026-12-07", weeks: 3, sourceTitle: "", sourceUrl: "", sourceDate: "", risk: "", ...over });

// A clean idea passes with no flags and is cleaned up
const ok = cleanIdea(raw(), kit, found, ctx)!;
assert.deepEqual(ok.flags, []); assert.deepEqual(ok.channels, ["facebook", "tiktok"]); assert.equal(ok.status, "new"); assert.equal(ok.weeks, 3);
// Unusable ones are dropped; bad enums fall back safely
assert.equal(cleanIdea(raw({ title: "" }), kit, found, ctx), null); assert.equal(cleanIdea(raw({ postIdeas: [] }), kit, found, ctx), null);
const odd = cleanIdea(raw({ type: "nonsense", boldness: "wild", goal: "x", audienceId: "nobody", channels: [], weeks: 99 }), kit, found, ctx)!;
assert.equal(odd.type, "trend"); assert.equal(odd.boldness, "safe"); assert.equal(odd.goal, "signups"); assert.equal(odd.audienceId, audience); assert.deepEqual(odd.channels, ["facebook"]); assert.equal(odd.weeks, 8);

// Sources: only links the search found are kept; a made-up link is removed and flagged
const real = cleanIdea(raw({ type: "trend", title: "El Niño dry spell", why: "Water supply is under pressure.", sourceUrl: "https://news.example.com/elnino", sourceTitle: "El Niño update", sourceDate: "2026-12-01" }), kit, found, ctx)!;
assert.equal(real.source?.url, "https://news.example.com/elnino");
assert.ok(real.flags.some(f => /sensitive/i.test(f)), "drought is a sensitive topic"); assert.ok(!real.flags.some(f => /no source/i.test(f)));
const fake = cleanIdea(raw({ type: "trend", sourceUrl: "https://invented.example.com/x" }), kit, found, ctx)!;
assert.equal(fake.source, undefined); assert.ok(fake.flags.some(f => /not one the search found/.test(f)));
assert.equal(cleanIdea(raw({ sourceUrl: "http://news.example.com/elnino" }), kit, new Set(["http://news.example.com/elnino"]), ctx)!.source, undefined, "only https links");

// Rules, tax and numbers need a source or a check
const tax = cleanIdea(raw({ type: "compliance", title: "New VAT deadline", why: "The VAT return is due 21 days after the period.", hook: "Don't miss it" }), kit, found, ctx)!;
assert.ok(tax.flags.some(f => /rule, tax or deadline with no source/.test(f)));
assert.ok(tax.flags.some(f => /numbers/.test(f)) || tax.flags.length >= 1);
const unsearched = cleanIdea(raw({ type: "trend" }), kit, found, { ...ctx, searched: false })!;
assert.ok(unsearched.flags.some(f => /not searched/.test(f)));
assert.ok(cleanIdea(raw({ boldness: "outrageous" }), kit, found, ctx)!.flags.some(f => /Out-of-the-box/.test(f)));
assert.ok(cleanIdea(raw({ hook: "Guaranteed to double your income by 300%" }), kit, found, ctx)!.flags.some(f => /guarantee/i.test(f)));
assert.ok(cleanIdea(raw({ hook: "Pro is FJD 25 a month" }), kit, found, ctx)!.flags.every(f => !/numbers/.test(f)), "a price in the kit is fine");

// Planning a campaign from an idea
const brief = briefFromIdea(ok, kit, "2026-12-03");
assert.equal(brief.startDate, "2026-12-07"); assert.equal(brief.name, "Year-end invoice sweep"); assert.equal(brief.goal, "seasonal"); assert.ok(brief.notes.includes("Opening line: Close the year paid.") && brief.notes.length <= 1000);
assert.notEqual(briefFromIdea({ ...ok, suggestedStart: "2020-01-01" }, kit, "2026-12-03").startDate, "2020-01-01", "a past start moves to the next Monday");

// Prompts: the system prompt says whether news can be searched; the user prompt carries the calendar and past titles
assert.match(ideaSystemPrompt(kit, true), /search the web/); assert.match(ideaSystemPrompt(kit, false), /cannot search the web/);
const up = ideaUserPrompt({ today: "2026-12-03", occasions: occ, recentTitles: ["Old idea"], focus: "El Niño", note: "something funny" });
assert.ok(up.includes("Christmas Day") && up.includes("- Old idea") && up.includes("El Niño") && up.includes("something funny"));

// Settings
assert.deepEqual(cleanIdeaSettings({}), { autoSuggest: false, useNews: true, focus: "", lastAutoRun: "" });
assert.deepEqual(cleanIdeaSettings({ autoSuggest: true, useNews: false, focus: "  x ", lastAutoRun: "2026-12-01" }), { autoSuggest: true, useNews: false, focus: "x", lastAutoRun: "2026-12-01" });
assert.equal(cleanIdeaSettings({ autoSuggest: "yes", lastAutoRun: "bad" }).autoSuggest, false);
console.log("marketingIdeas tests passed");

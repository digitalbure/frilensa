// Unit tests for beta invitations and the email footer's social links. Run: npm run test:unit
import assert from "node:assert/strict";
import { cleanBetaSettings, cleanPersonName, DEFAULT_BETA, firstName, inviteEmailContent, inviteLink } from "../src/lib/betaInvite";
import { renderEmail } from "../src/lib/emailLayout";
import { cleanBranding, DEFAULT_BRANDING } from "../src/lib/brandingShared";

// Settings: off by default, numbers kept in range
assert.equal(DEFAULT_BETA.enabled, false);
assert.deepEqual(cleanBetaSettings(undefined), DEFAULT_BETA);
const s = cleanBetaSettings({ enabled: true, dailyCap: 9999, seatCap: -5, days: 0, plan: "gold" });
assert.deepEqual(s, { enabled: true, dailyCap: 500, seatCap: 0, days: 1, plan: "free" });
assert.equal(cleanBetaSettings({ enabled: "yes" }).enabled, false, "only a real true switches it on");

// Names: no markup or control characters, first name for the greeting
assert.equal(cleanPersonName('  Mere   <b>Tuilau</b> "x" \n'), "Mere b Tuilau /b x");
assert.equal(firstName("Mere Tuilau"), "Mere"); assert.equal(firstName("   "), "there"); assert.equal(firstName("<>"), "there");

// Link carries the code and email
assert.equal(inviteLink("https://frilensa.com", "FRILENSA-AB12CD", "mere@example.com"), "https://frilensa.com/?invite=FRILENSA-AB12CD&email=mere%40example.com");
assert.equal(inviteLink("https://frilensa.com/", "X1", ""), "https://frilensa.com/?invite=X1");

// Wording
const inv = inviteEmailContent({ kind: "invited", name: "Mere Tuilau", days: 14 });
assert.match(inv.subject, /Mere, you're invited/); assert.match(inv.heading, /Hi Mere/); assert.ok(inv.lines.some(l => /14 days/.test(l)));
assert.equal(inv.actionLabel, "Create my account");
const req = inviteEmailContent({ kind: "requested", name: "Jone", days: 0 });
assert.match(req.heading, /Thanks, Jone/); assert.ok(!req.lines.some(l => /stays open/.test(l)), "no expiry line when it never expires");
assert.match(req.footer, /entered on the Frilensa beta form/);

// Footer socials: https only, escaped, in html and text
const brand = { name: "Frilensa", logoUrl: "", primaryColor: "#0284c7", accentColor: "#14b8a6", socials: [
  { label: "Facebook", url: "https://www.facebook.com/FrilensaApp" }, { label: "Instagram", url: "https://www.instagram.com/frilensaapp/" },
  { label: "Bad", url: "javascript:alert(1)" }, { label: "Plain", url: "http://insecure.example" }] };
const out = renderEmail(brand, { heading: "Hi", lines: ["x"], action: { label: "Go", url: "https://frilensa.com/?invite=A" } });
assert.match(out.html, /href="https:\/\/www\.facebook\.com\/FrilensaApp"[^>]*>Facebook</); assert.match(out.html, /href="https:\/\/www\.instagram\.com\/frilensaapp\/"[^>]*>Instagram</);
assert.ok(!/javascript:/.test(out.html) && !/insecure\.example/.test(out.html) && !/>Bad</.test(out.html) && !/>Plain</.test(out.html), "only https links");
assert.match(out.text, /Facebook: https:\/\/www\.facebook\.com\/FrilensaApp/); assert.match(out.text, /Instagram: https:\/\/www\.instagram\.com\/frilensaapp\//);
assert.ok(!/frilensaapp/i.test(renderEmail({ ...brand, socials: [] }, { heading: "Hi", lines: ["x"] }).html), "no socials, no links");

// Branding: defaults are Frilensa's pages; edits must be https; empty hides one
assert.equal(DEFAULT_BRANDING.facebookUrl, "https://www.facebook.com/FrilensaApp"); assert.equal(DEFAULT_BRANDING.instagramUrl, "https://www.instagram.com/frilensaapp/");
assert.deepEqual(cleanBranding({ facebookUrl: "http://x.example", instagramUrl: "" }), { instagramUrl: "" });
assert.equal(cleanBranding({ facebookUrl: " https://www.facebook.com/Other " }).facebookUrl, "https://www.facebook.com/Other");
console.log("beta invite tests passed");

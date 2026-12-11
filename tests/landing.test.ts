import assert from "node:assert/strict";
import { showsLanding, personaFor, PERSONAS, exampleInvoice, isLandingEvent, LANDING_KEYS } from "../src/lib/landing";
import { landingHtml, renderLandingSafe } from "../server/landing";
import { DEFAULT_BRANDING } from "../src/lib/brandingShared";

// Which links show the landing page and which go to the app.
assert.equal(showsLanding({}), true);
assert.equal(showsLanding({ utm_campaign: "first-invoice", utm_source: "facebook", fbclid: "x" }), true);
assert.equal(showsLanding({ for: "tourism" }), true);
for (const k of ["invite", "email", "beta", "updates", "mode", "oobCode", "doc", "viewDoc", "portalToken", "clientToken", "token", "tab", "app", "source"]) {
  assert.equal(showsLanding({ [k]: "1" }), false, `?${k} goes to the app`);
}
assert.equal(showsLanding({ utm_source: "x", invite: "ABC" }), false);
assert.ok(!LANDING_KEYS.has("app"));

// Personas.
assert.equal(new Set(PERSONAS.map(p => p.id)).size, PERSONAS.length);
for (const p of PERSONAS) assert.ok(p.uses.length >= 3 && p.moment && p.headline && p.name, p.id);
assert.equal(personaFor("trades")?.id, "trades");
assert.equal(personaFor("nope"), undefined);

// The example invoice adds up at the given rate.
const inv = exampleInvoice(12.5);
assert.equal(inv.subtotal, 1940);
assert.equal(inv.vat, 242.5);
assert.equal(inv.total, 2182.5);
assert.equal(exampleInvoice(0).total, 1940);

// Counted names are a fixed list.
assert.equal(isLandingEvent("cta_join"), true);
assert.equal(isLandingEvent("email=a@b.c"), false);

// The page: calls to action, no data: images, no plans or prices, names are escaped.
const html = landingHtml({ ...DEFAULT_BRANDING, name: 'A<b>"Co' }, 12.5, "trades");
assert.ok(html.includes('href="/?beta=1"') && html.includes('href="/?app=1"'));
assert.ok(!html.includes("data:image"));
assert.ok(!/\bpricing\b|\bper month\b|\/month/i.test(html));
assert.ok(!html.includes("<b>\"Co") && html.includes("A&lt;b&gt;&quot;Co"));
assert.ok(/<details class="persona" name="persona" data-id="trades" open>/.test(html));
assert.ok(html.includes(PERSONAS.find(p => p.id === "trades")!.headline.replace(/'/g, "&#39;")));
// The hero shows a picture of the real invoice page, with a text alternative and a fixed size.
assert.ok(/<img class="sheet" src="\/landing-app-invoice\.png" width="672" height="482" alt="[^"]+"/.test(html));
console.log("landing tests passed");

// The home page still renders when the database can't be read (it used to become an error page).
(async () => {
  const down = () => Promise.reject(new Error("firestore unavailable"));
  const page = await renderLandingSafe({}, { branding: down, vatRate: down });
  assert.ok(page.includes("<!doctype html>") && page.includes('href="/?app=1"'));
  const withPersona = await renderLandingSafe({ for: "trades" }, { branding: down, vatRate: () => Promise.resolve(15) });
  assert.ok(withPersona.includes('data-id="trades" open'));
  console.log("landing fallback tests passed");
})();

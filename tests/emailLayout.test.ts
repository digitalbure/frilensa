// Unit tests for the branded email layout. Run: npm run test:unit
import assert from "node:assert/strict";
import { renderEmail, safeColor, textOn } from "../src/lib/emailLayout";

const brand = { name: "Frilensa", logoUrl: "https://frilensa.com/api/public/branding/logo?v=3", primaryColor: "#0284c7", accentColor: "#14b8a6", supportEmail: "support@frilensa.com", footerNote: "frilensa.com" };
const { html, text } = renderEmail(brand, { heading: "A client reported a payment", lines: ["Reef <Films> paid INV-1", ""], action: { label: "Review", url: "https://frilensa.com/?tab=dashboard" }, footer: "Turn these off in Settings" });

assert.match(html, /<img src="https:\/\/frilensa\.com\/api\/public\/branding\/logo\?v=3" alt="Frilensa"/, "logo as a real image link");
assert.match(html, /bgcolor="#0284c7"/); assert.match(html, /bgcolor="#14b8a6"/, "primary header and accent line");
assert.match(html, /Reef &lt;Films&gt; paid INV-1/, "text is escaped");
assert.ok(!html.includes("<Films>"));
assert.match(html, /href="https:\/\/frilensa\.com\/\?tab=dashboard"[^>]*color:#ffffff/, "button text readable on the colour");
assert.match(html, /mailto:support@frilensa\.com/); assert.match(html, /frilensa\.com<\/p>/); assert.match(html, /Turn these off in Settings/);
assert.match(html, /display:none[^>]*>Reef &lt;Films&gt; paid INV-1</, "inbox preview text");
assert.ok(!/class="/.test(html) && /role="presentation"/.test(html), "tables and inline styles, no classes");
assert.match(text, /^A client reported a payment\n\nReef <Films> paid INV-1\n\nReview: https:\/\/frilensa\.com\/\?tab=dashboard\n\n--\nTurn these off in Settings\nfrilensa\.com\nQuestions\? support@frilensa\.com$/);

// No usable logo: the name with initials; data: and http logos are never used
for (const logoUrl of ["", "data:image/png;base64,AAAA", "http://x.com/l.png", 'https://x.com/a"onerror="x']) {
  const h = renderEmail({ ...brand, logoUrl, name: "Reef Films", logoText: "RF" }, { heading: "Hi", lines: ["x"] }).html;
  assert.ok(!h.includes("<img"), `logo ${logoUrl} used`); assert.match(h, />RF</); assert.match(h, />Reef Films</);
}
// Bad colours fall back; unsafe links are dropped
const bad = renderEmail({ ...brand, primaryColor: "red;background:url(x)", accentColor: "#12" }, { heading: "Hi", lines: [], action: { label: "Go", url: "javascript:alert(1)" } }).html;
assert.ok(!bad.includes("url(x)") && !bad.includes("javascript:"), "unsafe colour or link");
assert.match(bad, /bgcolor="#0284c7"/); assert.ok(!bad.includes(">Go<"), "a button with an unsafe link is left out");
assert.equal(safeColor(" #ABCDEF ", "#000000"), "#ABCDEF"); assert.equal(safeColor("blue", "#000000"), "#000000");
// Text colour on light and dark brand colours
assert.equal(textOn("#0f172a"), "#ffffff"); assert.equal(textOn("#fde047"), "#0f172a"); assert.equal(textOn("#0284c7"), "#ffffff");
// Sent for a business
assert.match(renderEmail({ ...brand, supportEmail: "" }, { heading: "Hi", lines: ["x"], poweredBy: "Sent with Frilensa" }).html, /Sent with Frilensa/);
assert.ok(!renderEmail({ ...brand, supportEmail: "not an email" }, { heading: "Hi", lines: ["x"] }).html.includes("mailto"));

console.log("email layout checks passed");

// Wordmark: the name as a picture replaces the name text beside the logo.
{
  const brand = { name: "Frilensa", logoUrl: "https://x.test/logo.png", wordmarkUrl: "https://x.test/wordmark.png", primaryColor: "#0284c7", accentColor: "#14b8a6", showNameWithLogo: true };
  const withWm = renderEmail(brand, { heading: "Hi", lines: ["Hello"] }).html;
  assert.ok(withWm.includes("https://x.test/wordmark.png"));
  assert.ok(!/>Frilensa<\/td>/.test(withWm.split("</tr></table>")[0]), "name text is replaced by the wordmark");
  assert.ok(!renderEmail({ ...brand, wordmarkUrl: "data:image/png;base64,AAAA" }, { heading: "Hi", lines: [] }).html.includes("data:image"), "data: URIs never go in emails");
  assert.ok(!renderEmail({ ...brand, showNameWithLogo: false }, { heading: "Hi", lines: [] }).html.includes("wordmark.png"), "a business's emails don't use Frilensa's wordmark");
  console.log("wordmark email checks passed");
}

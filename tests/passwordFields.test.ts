// Item 99: only real secret fields may be password inputs or carry a password autocomplete hint. Run: npm run test:unit
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Sign-in and sign-up, the portal PIN, the PayPal secret, the Facebook token and "confirm with your password" are real secrets.
const ALLOWED = new Set(["AuthView.tsx", "PayNowSettingsCard.tsx", "MarketingPosting.tsx", "DeleteAccountCard.tsx"]);
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".tsx") ? [path.join(d, e.name)] : []);
const offenders = walk("src").filter(f => /type=["']password["']|autoComplete=["'](new|current)-password["']/.test(fs.readFileSync(f, "utf8")) && !ALLOWED.has(path.basename(f)));
assert.deepEqual(offenders, [], "a password field outside the secret-field allowlist: " + offenders.join(", "));
// the Services screen in particular
const services = fs.readFileSync("src/components/ServicesView.tsx", "utf8");
assert.ok(!/type=["']password["']|password/i.test(services.replace(/Password-free/gi, "")), "ServicesView has nothing password-like");
console.log("passwordFields ok");

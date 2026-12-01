// Unit tests for the email providers (Resend, SendGrid) and their error messages. Run: npm run test:unit
import assert from "node:assert/strict";
import http from "node:http";
import { emailProvider, explainEmailError, sendEmail } from "../src/lib/transactionalEmailServer";

const from = "noreply@frilensa.com";
const sg = (status: number, message: string) => `SendGrid API returned status ${status}: ${JSON.stringify({ errors: [{ message, field: "from", help: null }] })}`;
const rs = (status: number, message: string, name = "validation_error") => `Resend API returned status ${status}: ${JSON.stringify({ statusCode: status, message, name })}`;

// ---------- Explanations ----------
assert.match(explainEmailError(sg(403, "The from address does not match a verified Sender Identity."), from), /SendGrid hasn't verified the sender noreply@frilensa\.com/);
assert.match(explainEmailError(sg(401, "The provided authorization grant is invalid, expired, or revoked"), from), /SendGrid refused the API key\. Check SENDGRID_API_KEY/);
assert.match(explainEmailError(sg(429, "too many"), from), /SendGrid is limiting sends/);
assert.match(explainEmailError(sg(400, "Invalid to address"), from), /status 400: Invalid to address/);
assert.match(explainEmailError(rs(403, "The frilensa.com domain is not verified. Please, add and verify your domain on https://resend.com/domains"), from), /Resend hasn't verified frilensa\.com, so it won't send from noreply@frilensa\.com\. In Resend, open Domains/);
assert.match(explainEmailError(rs(401, "API key is invalid"), from), /Resend refused the API key\. Check RESEND_API_KEY/);
assert.match(explainEmailError(rs(422, "Invalid `to` field."), from), /Resend refused the email \(status 422: Invalid `to` field\.\)/);
assert.match(explainEmailError("fetch failed", from), /Couldn't reach the email service \(fetch failed\)/);
assert.match(explainEmailError(undefined, from), /Try again in a minute/);

// ---------- Which provider, and what goes to Resend ----------
const env = { ...process.env };
delete process.env.RESEND_API_KEY; delete process.env.SENDGRID_API_KEY;
assert.equal(emailProvider(), null);
process.env.SENDGRID_API_KEY = "SG.x"; assert.equal(emailProvider(), "sendgrid");
process.env.RESEND_API_KEY = "re_test"; assert.equal(emailProvider(), "resend", "Resend wins when both are set");

const seen: any[] = [];
let reply = { status: 200, body: { id: "em_123" } as any };
const server = http.createServer((req, res) => {
  let b = ""; req.on("data", c => b += c);
  req.on("end", () => { seen.push({ auth: req.headers.authorization, body: JSON.parse(b) }); res.writeHead(reply.status, { "Content-Type": "application/json" }); res.end(JSON.stringify(reply.body)); });
});
await new Promise<void>(r => server.listen(0, r));
process.env.RESEND_API_URL = `http://127.0.0.1:${(server.address() as any).port}/emails`;
try {
  const ok = await sendEmail({ fromEmail: from, fromName: 'Reef "Films"', toEmail: "client@one.fj", toName: "Client One", replyToEmail: "owner@reef.fj", replyToName: "Reef Films", ccEmail: "me@reef.fj", subject: "Invoice INV-1", htmlContent: "<p>Hi</p>", textContent: "Hi", pdfAttachmentBase64: "data:application/pdf;base64,QUJD", pdfFilename: "INV-1.pdf" });
  assert.deepEqual(ok, { success: true, messageId: "em_123", provider: "resend" });
  const sent = seen[0];
  assert.equal(sent.auth, "Bearer re_test");
  assert.equal(sent.body.from, '"Reef Films" <noreply@frilensa.com>', "quotes in the name removed");
  assert.deepEqual(sent.body.to, ['"Client One" <client@one.fj>']);
  assert.deepEqual(sent.body.cc, ["me@reef.fj"]); assert.deepEqual(sent.body.reply_to, ['"Reef Films" <owner@reef.fj>']);
  assert.equal(sent.body.subject, "Invoice INV-1"); assert.equal(sent.body.html, "<p>Hi</p>"); assert.equal(sent.body.text, "Hi");
  assert.deepEqual(sent.body.attachments, [{ filename: "INV-1.pdf", content: "QUJD" }], "data: prefix stripped");

  reply = { status: 403, body: { statusCode: 403, name: "validation_error", message: "The frilensa.com domain is not verified." } };
  const bad = await sendEmail({ fromEmail: from, toEmail: "client@one.fj", subject: "x", htmlContent: "x" });
  assert.equal(bad.success, false); assert.match(explainEmailError(bad.error, from), /Resend hasn't verified frilensa\.com/);

  delete process.env.RESEND_API_KEY; delete process.env.SENDGRID_API_KEY;
  const none = await sendEmail({ fromEmail: from, toEmail: "client@one.fj", subject: "x", htmlContent: "x" });
  assert.equal(none.success, false); assert.match(explainEmailError(none.error, from), /isn't set up on the server/);
} finally {
  server.close();
  process.env = env;
}

console.log("email provider checks passed");

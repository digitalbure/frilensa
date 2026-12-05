import express, { type NextFunction, type Response } from "express";
import { getAuth } from "firebase-admin/auth";
import { getAdminApp } from "./security";
import { rateLimit, isEmail } from "./security";
import { appUrl, emailNotice, platformEmailBrand } from "./notify";

// "Email me a sign-in link": passwordless sign-in for people who already have an account. The server asks Firebase
// for a one-time sign-in code and emails it in Frilensa's own branded email, with a link back to frilensa.com
// (the app finishes the sign-in in the browser). It only ever emails an address that already has an account, so
// it can't be used to send mail to strangers, and it answers the same either way so it doesn't reveal who has
// an account. New people still sign up through the sign-up rules (open, invite-only, closed): a link can't
// get around them, because the workspace is only created after /api/account/register approves the account.

const COOLDOWN_MS = () => Number(process.env.SIGN_IN_LINK_COOLDOWN_MS ?? 60_000);
const lastSent = new Map<string, number>();

export function createPublicSignInLinkRouter() {
  const router = express.Router();
  router.post("/", rateLimit({ name: "sign-in-link", max: Number(process.env.SIGN_IN_LINK_IP_LIMIT ?? 10), windowMs: 10 * 60_000, key: r => r.ip || "anon" }), async (req, res, next) => {
    try {
      const email = String(req.body?.email || "").trim().toLowerCase();
      if (!isEmail(email) || email.length > 120) return res.status(400).json({ error: "Enter a valid email address." });
      const done = { ok: true };
      const now = Date.now();
      if (now - (lastSent.get(email) || 0) < COOLDOWN_MS()) return res.json(done);
      const auth = getAuth(getAdminApp());
      const user = await auth.getUserByEmail(email).catch(() => null);
      if (!user || user.disabled) return res.json(done);
      lastSent.set(email, now);
      if (lastSent.size > 5000) for (const [k, t] of lastSent) if (now - t > 3_600_000) lastSent.delete(k);

      const oob = await auth.generateSignInWithEmailLink(email, { url: `${appUrl()}/`, handleCodeInApp: true });
      const code = new URL(oob).searchParams.get("oobCode");
      if (!code) throw new Error("No sign-in code from Firebase");
      const brand = await platformEmailBrand();
      const params = new URLSearchParams({ mode: "signIn", oobCode: code, email });
      const sent = await emailNotice(email, {
        subject: `Your ${brand.name} sign-in link`,
        heading: `Sign in to ${brand.name}`,
        lines: [
          "Tap the button below to sign in. No password needed.",
          "The link works once and expires in about an hour. If you didn't ask for it, you can ignore this email: nobody can sign in without it."
        ],
        actionLabel: "Sign in",
        actionPath: `/?${params.toString()}`,
        footer: `You're getting this because someone asked to sign in to ${brand.name} with this email address.`,
        brand, fromName: brand.name, ...(brand.supportEmail ? { replyTo: brand.supportEmail } : {})
      });
      if (!sent.ok) { lastSent.delete(email); console.warn("[sign-in link] Email failed:", sent.error); }
      res.json(done);
    } catch (err) { next(err); }
  });
  router.use((err: any, _req: any, res: Response, _next: NextFunction) => {
    console.error("[sign-in link] Request failed:", err?.message || err);
    res.status(500).json({ error: "Couldn't send the link. Please try again shortly." });
  });
  return router;
}

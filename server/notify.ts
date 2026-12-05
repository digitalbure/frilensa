import { getAuth } from "firebase-admin/auth";
import { getAdminDb, escapeHtml, isEmail } from "./security";
import { sendEmail, emailConfigured, emailFrom, emailFromName, explainEmailError } from "../src/lib/transactionalEmailServer";
import { renderEmail, safeColor, type EmailBrand } from "../src/lib/emailLayout";
import { getBranding } from "./branding";
import type { Business } from "../src/types";

// Email notifications for things that happen while the consultant isn't looking at the app:
// payments reported, quotes accepted, client messages, directory bookings.
// Best effort: failures are logged and never block the action that triggered them.

const PER_RECIPIENT_PER_HOUR = 20;
const sentLog = new Map<string, number[]>();

function allowSend(key: string): boolean {
  const now = Date.now();
  const recent = (sentLog.get(key) || []).filter(t => now - t < 60 * 60_000);
  if (recent.length >= PER_RECIPIENT_PER_HOUR) return false;
  recent.push(now);
  sentLog.set(key, recent);
  return true;
}

export function appUrl(path = "") {
  return `${(process.env.APP_URL || "https://frilensa.com").replace(/\/$/, "")}${path}`;
}

export interface Notice {
  subject: string;
  heading: string;
  lines: string[];      // plain text; escaped for HTML here
  actionLabel: string;
  actionPath: string;   // e.g. "/?tab=dashboard"
  footer?: string;      // replaces the "turn these emails off" line (e.g. for emails to clients)
  fromName?: string;    // sender name shown to the recipient (default "Frilensa")
  replyTo?: string;     // replies go here (e.g. the business's email)
  /** The business's brand for emails a business sends to its clients; Frilensa's own otherwise. */
  brand?: EmailBrand;
  /** Small print for emails sent through Frilensa for someone else ("Sent with Frilensa"). */
  poweredBy?: string;
}

/** Frilensa's own brand (Admin → Branding) for its emails. */
export async function platformEmailBrand(): Promise<EmailBrand> {
  const b = await getBranding();
  const logo = b.logoType === "image" && b.logoUrl ? (b.logoUrl.startsWith("http") ? b.logoUrl : appUrl(b.logoUrl)) : "";
  const wordmark = b.wordmarkUrl ? (b.wordmarkUrl.startsWith("http") ? b.wordmarkUrl : appUrl(b.wordmarkUrl)) : "";
  return {
    name: b.name || "Frilensa", logoUrl: logo, wordmarkUrl: wordmark, primaryColor: safeColor(b.primaryColor, "#0284c7"), accentColor: safeColor(b.accentColor, "#14b8a6"),
    logoText: b.logoText || "", supportEmail: b.supportEmail || "", footerNote: b.footerNote || "",
    showNameWithLogo: true,
    socials: [{ label: "Facebook", url: b.facebookUrl }, { label: "Instagram", url: b.instagramUrl }].filter(x => x.url)
  };
}

/**
 * A business's brand for emails it sends to its clients through Frilensa. Its logo needs a public https address:
 * pass `logoUrl` (e.g. the logo route of a document it sent), or the business's own https logo is used.
 */
export function businessEmailBrand(business: Partial<Business> | undefined, logoUrl = ""): EmailBrand {
  const own = typeof business?.logoUrl === "string" && /^https:\/\//.test(business.logoUrl) ? business.logoUrl : "";
  return {
    name: business?.name || "Your supplier",
    logoUrl: business?.logoType === "image" || business?.logoUrl ? (logoUrl || own) : "",
    primaryColor: safeColor(business?.colorTheme, "#0284c7"),
    accentColor: "#0f172a",
    logoText: business?.logoText || "",
    supportEmail: "",
    footerNote: ""
  };
}

/** The branded email for a notice (Frilensa's brand unless the notice carries a business's). */
export function render(n: Notice, brand: EmailBrand) {
  return renderEmail(brand, {
    heading: n.heading,
    lines: n.lines,
    ...(n.actionLabel ? { action: { label: n.actionLabel, url: appUrl(n.actionPath) } } : {}),
    footer: n.footer ?? "You can turn these emails off in Frilensa under Settings → Notifications.",
    ...(n.poweredBy ? { poweredBy: n.poweredBy } : {})
  });
}

async function deliver(key: string, to: string, n: Notice): Promise<{ ok: boolean; error?: string }> {
  if (!emailConfigured()) return { ok: false, error: "Email isn't set up on the server yet." };
  if (!isEmail(to)) return { ok: false, error: "That isn't a valid email address." };
  if (!allowSend(key)) return { ok: false, error: "Too many emails to this address in the last hour. Try again later." };
  const { html, text } = render(n, n.brand || await platformEmailBrand());
  const fromEmail = emailFrom("noreply@frilensa.com");
  const result = await sendEmail({
    fromEmail,
    fromName: (n.fromName || "").replace(/[\r\n<>"]/g, "").slice(0, 80) || emailFromName("Frilensa"),
    ...(n.replyTo && isEmail(n.replyTo) ? { replyToEmail: n.replyTo.trim(), replyToName: n.fromName } : {}),
    toEmail: to,
    subject: n.subject.slice(0, 200),
    htmlContent: html,
    textContent: text
  });
  if (!result.success) console.warn(`[notify] Email to ${key} failed: ${result.error}`);
  return result.success ? { ok: true } : { ok: false, error: explainEmailError(result.error, fromEmail) };
}

/** Emails a consultant unless they've turned notifications off. */
export async function notifyConsultant(consultantId: string, notice: Notice) {
  try {
    const snap = await getAdminDb().collection("consultants").doc(consultantId).get();
    const ws = snap.data() || {};
    if (ws.userProfile?.emailNotifications === false) return;
    let to = ws.consultantEmail || ws.userProfile?.email || (isEmail(consultantId) ? consultantId : "");
    if (!to) to = (await getAuth().getUser(consultantId).catch(() => null))?.email || "";
    await deliver(`consultant:${consultantId}`, to, notice);
  } catch (err: any) {
    console.warn("[notify] Could not notify consultant:", err?.message || err);
  }
}

/** Emails any address directly (used for directory booking updates to the requester). */
export async function notifyEmail(to: string, notice: Notice) {
  try {
    await deliver(`email:${String(to).toLowerCase()}`, to, notice);
  } catch (err: any) {
    console.warn("[notify] Could not send email:", err?.message || err);
  }
}

/** Emails any address and says whether it went (for admin actions that show the result). */
export async function emailNotice(to: string, notice: Notice): Promise<{ ok: boolean; error?: string }> {
  try { return await deliver(`email:${String(to).toLowerCase()}`, to, notice); }
  catch (err: any) { console.warn("[notify] Could not send email:", err?.message || err); return { ok: false, error: "The email couldn't be sent. Try again." }; }
}

// Fire-and-forget helper so callers never wait on email.
export function later(task: Promise<unknown>) {
  task.catch(() => {});
}

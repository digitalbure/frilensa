import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "./security";
import { decryptSecret, encryptSecret, secretsConfigured } from "./secrets";
import { DEFAULT_DAILY_CAP, afterFailure, dueNow, facebookRequest, fijiDay, readFacebookReply, staleClaims, type ScheduledPost, type SendFailure } from "../src/lib/marketingSchedule";
import type { DraftPost } from "@marketing-core/marketingBrain";
import { pictureChangedProblem } from "@marketing-core/marketingImages";
import { readPicture, readPictureFile } from "./marketingImages";

// Marketing Brain stage 3: posts approved in Admin → Marketing are scheduled and sent to the business's own
// Facebook Page. Admin-only, server-only. The Page access token is encrypted with PAYMENT_SECRETS_KEY and never
// reaches the browser. A post goes out only if it is still approved exactly as scheduled, posting is switched on,
// and the day's limit isn't reached. Each post is claimed in a transaction first, so it can never go out twice.

export const SCHEDULE = "marketing_schedule";
const SOCIAL = { collection: "platform", id: "marketing_social" };
const CAMPAIGNS = "marketing_campaigns";
const graphBase = () => (process.env.FACEBOOK_GRAPH_URL || "https://graph.facebook.com/v21.0").replace(/\/$/, "");

export interface SocialSettings {
  facebook?: { pageId: string; pageName: string; token: string; connectedAt: string; connectedBy: string; problem?: string };
  posting: { enabled: boolean; dailyCap: number };
}

const socialRef = () => getAdminDb().collection(SOCIAL.collection).doc(SOCIAL.id);

export async function readSocial(): Promise<SocialSettings> {
  const d = (await socialRef().get()).data() || {};
  const cap = Math.round(Number(d.posting?.dailyCap));
  return { facebook: d.facebook?.token ? d.facebook : undefined, posting: { enabled: d.posting?.enabled === true, dailyCap: Number.isFinite(cap) && cap >= 1 && cap <= 20 ? cap : DEFAULT_DAILY_CAP } };
}

/** What the browser may see: never the token. */
export function publicSocial(s: SocialSettings) {
  return {
    configured: secretsConfigured(),
    posting: s.posting,
    facebook: s.facebook ? { pageId: s.facebook.pageId, pageName: s.facebook.pageName, connectedAt: s.facebook.connectedAt, connectedBy: s.facebook.connectedBy, problem: s.facebook.problem || "" } : null
  };
}

async function graph(path: string, token: string, init: { method: "GET" | "POST"; params?: Record<string, string>; file?: { bytes: Buffer; mime: string } }) {
  let body: string | FormData | undefined;
  if (init.method === "POST") {
    if (init.file) {
      const form = new FormData();
      for (const [k, v] of Object.entries(init.params || {})) form.append(k, v);
      form.append("source", new Blob([new Uint8Array(init.file.bytes)], { type: init.file.mime }), `picture.${init.file.mime === "image/png" ? "png" : init.file.mime === "image/webp" ? "webp" : "jpg"}`);
      body = form; // the content type (with its boundary) is set by fetch
    } else body = new URLSearchParams(init.params || {}).toString();
  }
  const r = await fetch(`${graphBase()}${path}`, {
    method: init.method,
    headers: { Authorization: `Bearer ${token}`, ...(init.method === "POST" && !init.file ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    ...(body !== undefined ? { body } : {}),
    signal: AbortSignal.timeout(25_000)
  });
  return { status: r.status, body: await r.json().catch(() => ({})) as any };
}

/** Checks a Page id and access token with Facebook and returns the Page's name. */
export async function verifyFacebookPage(pageId: string, token: string): Promise<{ id: string; name: string }> {
  let r;
  try { r = await graph(`/${encodeURIComponent(pageId)}?fields=id,name`, token, { method: "GET" }); }
  catch { throw new Error("Facebook couldn't be reached. Try again in a minute."); }
  if (r.status !== 200 || !r.body?.id) throw new Error(`Facebook didn't accept that Page id and token${r.body?.error?.message ? `: ${String(r.body.error.message).slice(0, 200)}` : ""}.`);
  return { id: String(r.body.id), name: String(r.body.name || "Facebook Page") };
}

export async function saveFacebook(pageId: string, token: string, by: string) {
  const page = await verifyFacebookPage(pageId, token);
  await socialRef().set({ facebook: { pageId: page.id, pageName: page.name, token: encryptSecret(token), connectedAt: new Date().toISOString(), connectedBy: by } }, { merge: true });
  return page;
}

export const disconnectFacebook = () => socialRef().set({ facebook: FieldValue.delete() }, { merge: true });

export async function savePosting(enabled: boolean, dailyCap: number, by: string) {
  await socialRef().set({ posting: { enabled, dailyCap, updatedAt: new Date().toISOString(), updatedBy: by } }, { merge: true });
}

/** Why a scheduled post may no longer go out: it was edited, unapproved or deleted since it was scheduled. */
async function whyNotApproved(item: ScheduledPost): Promise<string | null> {
  const snap = await getAdminDb().collection(CAMPAIGNS).doc(item.slug).get();
  if (!snap.exists) return "The campaign was deleted.";
  const draft = ((snap.data() as any).drafts?.posts || []).find((d: DraftPost) => d.n === item.n);
  if (!draft || draft.status !== "approved") return "The post is no longer approved.";
  if (draft.updatedAt !== item.draftUpdatedAt) return "The post was changed after it was scheduled.";
  if (item.pictureId) {
    const problem = pictureChangedProblem(await readPicture(item.pictureId), item.pictureDecidedAt);
    if (problem) return problem;
  }
  return null;
}

/** Marks a post as being sent, in a transaction, so two runs can't both send it. Null when it isn't claimable. */
async function claim(id: string, opts: { force: boolean; now: Date; allowed: ScheduledPost["status"][] }): Promise<ScheduledPost | null> {
  const db = getAdminDb();
  const ref = db.collection(SCHEDULE).doc(id);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const item = snap.data() as ScheduledPost | undefined;
    if (!item || !opts.allowed.includes(item.status)) return null;
    if (!opts.force && (Date.parse(item.scheduledFor) > opts.now.getTime())) return null;
    const next = { status: "posting" as const, postingAt: opts.now.toISOString(), claimDay: fijiDay(opts.now) };
    tx.update(ref, next);
    return { ...item, ...next };
  });
}

const patch = (id: string, fields: Partial<ScheduledPost>) => {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) clean[k] = v;
  return getAdminDb().collection(SCHEDULE).doc(id).update(clean);
};

/** Sends one claimed post to the Page and records the result. */
async function deliver(item: ScheduledPost, fb: NonNullable<SocialSettings["facebook"]>, now: Date): Promise<ScheduledPost["status"]> {
  const reason = await whyNotApproved(item);
  if (reason) { await patch(item.id, { status: "held", heldReason: `${reason} Approve it and schedule it again.` }); return "held"; }
  let outcome: { id: string } | SendFailure;
  try {
    const req = facebookRequest(fb.pageId, item);
    let file: { bytes: Buffer; mime: string } | undefined;
    if (req.file) {
      const rec = await readPicture(item.pictureId!);
      const bytes = rec && await readPictureFile(rec).catch(() => null);
      if (!rec || !bytes) { await patch(item.id, { status: "held", heldReason: "The picture file is missing. Choose a picture and schedule it again." }); return "held"; }
      file = { bytes, mime: rec.mime };
    }
    const r = await graph(req.path, decryptSecret(fb.token), { method: "POST", params: req.params, ...(file ? { file } : {}) });
    outcome = readFacebookReply(r.status, r.body);
  } catch {
    // A timeout can happen after Facebook has the post, so this is never retried automatically.
    outcome = { message: "Frilensa couldn't confirm that Facebook received the post. It may have gone out: check the Page before posting it again.", retry: false };
  }
  if ("id" in outcome) {
    await patch(item.id, { status: "posted", postedAt: now.toISOString(), externalId: outcome.id, postUrl: `https://www.facebook.com/${outcome.id}`, lastError: "", attempts: item.attempts + 1 });
    return "posted";
  }
  const failure = afterFailure(item, outcome, now);
  await patch(item.id, failure);
  if (/refused the connection/.test(outcome.message)) await socialRef().set({ facebook: { problem: outcome.message } }, { merge: true });
  return failure.status as ScheduledPost["status"];
}

/** "Post now" for one post: the same checks as the scheduled run, apart from its time. */
export async function postNow(id: string, now = new Date()): Promise<{ status: ScheduledPost["status"]; error?: string }> {
  const social = await readSocial();
  if (!social.posting.enabled) return { status: "held", error: "Posting is switched off. Turn it on first." };
  if (!social.facebook) return { status: "held", error: "Connect the Facebook Page first." };
  const item = await claim(id, { force: true, now, allowed: ["scheduled", "paused", "failed", "held"] });
  if (!item) return { status: "held", error: "This post can't be sent right now." };
  const status = await deliver(item, social.facebook, now);
  const row = (await getAdminDb().collection(SCHEDULE).doc(id).get()).data() as ScheduledPost;
  return { status, ...(status !== "posted" ? { error: row.lastError || row.heldReason || "It didn't go out." } : {}) };
}

/** The scheduled job (every few minutes): sends what is due, holds what is too late, and flags lost claims. */
export async function runDueMarketingPosts(now = new Date()) {
  const summary = { posted: 0, failed: 0, held: 0, waiting: 0, lost: 0 };
  const db = getAdminDb();
  const snap = await db.collection(SCHEDULE).where("status", "in", ["scheduled", "posting"]).limit(500).get();
  const items = snap.docs.map(d => d.data() as ScheduledPost);
  if (!items.length) return summary;

  for (const lost of staleClaims(items, now)) {
    await patch(lost.id, { status: "failed", lastError: "Frilensa lost track of this post while sending it. It may have gone out: check the Page before posting it again." });
    summary.lost++;
  }
  const { due, late } = dueNow(items, now);
  for (const l of late) {
    await patch(l.id, { status: "held", heldReason: "It missed its time (posting was off or the job wasn't running), so it wasn't sent late. Schedule it again." });
    summary.held++;
  }
  if (!due.length) return summary;

  const social = await readSocial();
  if (!social.posting.enabled || !social.facebook) { summary.waiting = due.length; return summary; }

  const day = fijiDay(now);
  const today = (await db.collection(SCHEDULE).where("claimDay", "==", day).get()).docs.map(d => d.data() as ScheduledPost).filter(i => i.status === "posting" || i.status === "posted");
  const sent: Record<string, number> = {};
  for (const i of today) sent[i.channel] = (sent[i.channel] || 0) + 1;

  for (const d of due.slice(0, 10)) {
    if ((sent[d.channel] || 0) >= social.posting.dailyCap) { summary.waiting++; continue; }
    const item = await claim(d.id, { force: false, now, allowed: ["scheduled"] });
    if (!item) continue;
    sent[d.channel] = (sent[d.channel] || 0) + 1;
    const status = await deliver(item, social.facebook, now);
    if (status === "posted") summary.posted++;
    else if (status === "held") summary.held++;
    else if (status === "scheduled") summary.waiting++;
    else summary.failed++;
  }
  return summary;
}

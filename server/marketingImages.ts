import crypto from "crypto";
import express, { type Router, type Response } from "express";
import { GoogleGenAI } from "@google/genai";
import { getAdminDb, type AuthedRequest } from "./security";
import { assertAiBudget, metered } from "./aiMeter";
import { fileBucket, filesConfigured } from "./files";
import { AiRefused, IMAGE_MODEL, audit, gate } from "./marketingAi";
import { fromGeminiUsage, fromOpenAiUsage } from "../src/lib/aiCost";
import { sniffImage } from "../src/lib/mediaInput";
import type { Campaign } from "@marketing-core/marketingBrain";
import {
  IMAGE_ID, aspectFor, canDecide, imageLimitProblem, imageProblem, imagePrompt, openAiSizeFor, type ImageRecord, type ImageStatus
} from "@marketing-core/marketingImages";

// Pictures for a campaign's posts (Admin → Marketing → a post → Pictures). The picture is made from the post's own
// visual brief plus fixed brand rules (packages/marketing-core/src/marketingImages.ts), through the orchestrator's gate
// and the AI meter, kept in the private FILES_BUCKET under marketing/images/, and listed in `marketing_images`.
// Admin-only. A picture is a draft until a person approves it, and nothing here publishes or attaches it to a post.

export const IMAGES = "marketing_images";
const pathFor = (id: string, mime: string) => `marketing/images/${id}.${mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg"}`;

type Deps = {
  wrap: (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => any;
  fail: (status: number, message: string) => Error;
  loadSaved: (slug: string) => Promise<{ campaign: Campaign }>;
  limit: any;
};

let client: GoogleGenAI | null = null;
const gemini = () => (client ||= new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || "",
  // Only tests point this at a fake; production talks to Google.
  ...(process.env.GEMINI_BASE_URL ? { httpOptions: { baseUrl: process.env.GEMINI_BASE_URL } } : {})
}));

/** Asks OpenAI's image model for one picture (medium quality, base64 back). Same rules for the bytes as any picture. */
async function makeOpenAiPicture(prompt: string, aspect: string, model: string, fail: Deps["fail"]) {
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const data: any = await metered({ provider: "openai", model, feature: "marketing_images" }, async () => {
    const r = await fetch(`${base}/images/generations`, {
      method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, prompt, size: openAiSizeFor(aspect), quality: "medium", complexity: "medium", output_format: "png", n: 1 }),
      signal: AbortSignal.timeout(300_000)
    }).catch(() => { throw fail(502, "The image service couldn't be reached. Try again in a minute."); });
    const json: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.warn("[marketing images] OpenAI error", r.status, String(json?.error?.code || json?.error?.type || ""));
      if (r.status === 401 || r.status === 403) throw fail(503, "The ChatGPT key on the server was refused, or this project can't use that image model.");
      if (r.status === 429) throw fail(429, "The image service is busy right now. Wait a minute and try again.");
      if (json?.error?.code === "moderation_blocked" || json?.error?.type === "image_generation_user_error") throw fail(422, "The image service declined this brief. Change the visual brief under Concept and try again.");
      if (r.status === 400 || r.status === 404) throw fail(502, "The image service couldn't take this request. Check the model name under Marketing → AI.");
      throw fail(502, `The image service couldn't be reached (error ${r.status}). Try again in a minute.`);
    }
    return json;
  }, d => ({ model, ...fromOpenAiUsage(d?.usage) }));
  const b64 = data?.data?.[0]?.b64_json;
  if (!b64) throw fail(422, "The image service didn't return a picture for this brief. Change the visual brief and try again.");
  const buf = Buffer.from(String(b64), "base64");
  const mime = sniffImage(buf);
  if (!mime) throw fail(502, "The image service's reply wasn't a picture. Try again.");
  if (buf.length > 10 * 1024 * 1024) throw fail(502, "The picture came back too large. Try again.");
  return { buf, mime, model };
}

/** Asks the chosen provider for one picture. Returns the bytes, checked by their magic bytes (PNG, JPEG or WebP only). */
export async function makePicture(prompt: string, aspect: string, fail: Deps["fail"], provider = "google", chosenModel?: string) {
  if (provider === "openai") return makeOpenAiPicture(prompt, aspect, chosenModel || "gpt-image-2.6-flare", fail);
  const model = chosenModel || IMAGE_MODEL();
  const response: any = await metered({ provider: "gemini", model, feature: "marketing_images" }, () => gemini().models.generateContent({
    model, contents: prompt, config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: aspect } }
  }), r => fromGeminiUsage((r as any)?.usageMetadata)).catch((err: any) => {
    console.warn("[marketing images] Gemini error", err?.status, String(err?.message || "").slice(0, 160));
    if (err?.status === 401 || err?.status === 403) throw fail(503, "The Gemini key on the server was refused.");
    if (err?.status === 429) throw fail(429, "The image service is busy right now. Wait a minute and try again.");
    throw fail(502, `The image service couldn't be reached (${err?.status ? `error ${err.status}` : "no answer"}). Try again in a minute.`);
  });
  if (response?.promptFeedback?.blockReason) throw fail(422, "The image service declined this brief. Change the visual brief under Concept and try again.");
  const part = (response?.candidates?.[0]?.content?.parts || []).find((p: any) => p?.inlineData?.data);
  if (!part) throw fail(422, "The image service didn't return a picture for this brief. Change the visual brief and try again.");
  const buf = Buffer.from(String(part.inlineData.data), "base64");
  const mime = sniffImage(buf);
  if (!mime) throw fail(502, "The image service's reply wasn't a picture. Try again.");
  if (buf.length > 10 * 1024 * 1024) throw fail(502, "The picture came back too large. Try again.");
  return { buf, mime, model };
}

/** A picture's record, or undefined. */
export async function readPicture(id: string): Promise<ImageRecord | undefined> {
  if (!IMAGE_ID.test(id)) return undefined;
  const snap = await getAdminDb().collection(IMAGES).doc(id).get();
  return snap.exists ? snap.data() as ImageRecord : undefined;
}

/** A picture's bytes from the files bucket. */
export async function readPictureFile(rec: ImageRecord): Promise<Buffer> {
  return (await fileBucket().file(pathFor(rec.id, rec.mime)).download())[0];
}

export function imageRoutes(router: Router, { wrap, fail, loadSaved, limit }: Deps) {
  const col = () => getAdminDb().collection(IMAGES);
  const forCampaign = async (slug: string) => (await col().where("slug", "==", slug).get()).docs.map(d => d.data() as ImageRecord).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const load = async (id: unknown) => {
    if (typeof id !== "string" || !IMAGE_ID.test(id)) throw fail(404, "Picture not found.");
    const snap = await col().doc(id).get();
    if (!snap.exists) throw fail(404, "Picture not found.");
    return snap.data() as ImageRecord;
  };

  router.get("/campaigns/:slug/images", wrap(async (req, res) => {
    res.json({ images: await forCampaign(String(req.params.slug).slice(0, 80)), storage: filesConfigured() });
  }));

  router.post("/campaigns/:slug/posts/:n/images", limit({ name: "marketing-images", max: 20, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    if (!filesConfigured()) throw fail(503, "File storage isn't set up yet (FILES_BUCKET), so pictures can't be kept here.");
    const slug = String(req.params.slug).slice(0, 80);
    const { campaign } = await loadSaved(slug);
    const n = Math.round(Number(req.params.n));
    const post = campaign.posts.find(p => p.n === n);
    if (!post) throw fail(404, "No such post in this campaign.");
    const problem = imageProblem(post.visualPrompt) || imageLimitProblem(await forCampaign(slug).then(all => all.filter(i => i.n === n)));
    if (problem) throw fail(409, problem);
    await assertAiBudget();
    const plan = await gate("image").catch(err => { throw err instanceof AiRefused ? fail(err.status, err.message) : err; });
    const prompt = imagePrompt(post.visualPrompt, post.format.ratio);
    const aspect = aspectFor(post.format.ratio);
    // The planned provider first, then any other switched-on one that fits the limits.
    let made, used = plan.attempts[0], lastErr: unknown = null;
    for (const a of plan.attempts) {
      try { made = await makePicture(prompt, aspect, fail, a.id, a.model); used = a; break; }
      catch (err: any) { lastErr = err; audit({ actor: "admin", kind: "image", provider: a.id, model: a.model, units: 1, estimateMicro: a.estimateMicro, outcome: "failed", note: "pictures" }); }
    }
    if (!made) throw lastErr;
    const id = `img_${crypto.randomBytes(8).toString("hex")}`;
    await fileBucket().file(pathFor(id, made.mime)).save(made.buf, { contentType: made.mime, resumable: false, metadata: { cacheControl: "private, max-age=0" } });
    const record: ImageRecord = { id, slug, n, status: "draft", provider: used.id, model: made.model, aspect, mime: made.mime, bytes: made.buf.length, prompt, createdAt: new Date().toISOString() };
    await col().doc(id).set(record);
    audit({ actor: "admin", kind: "image", provider: used.id, model: made.model, units: 1, estimateMicro: used.estimateMicro, outcome: "done", note: "pictures" });
    res.status(201).json({ image: record });
  }));

  // A copy of a picture with the brand logo on it, drawn in the browser and sent here as PNG. It is a new draft of the same
  // post (so it is approved, or not, like any other picture), costs nothing and calls no AI; the original is not changed.
  router.post("/images/:id/with-logo", limit({ name: "marketing-logo", max: 30, windowMs: 60 * 60_000 }), express.raw({ type: () => true, limit: "12mb" }), wrap(async (req, res) => {
    if (!filesConfigured()) throw fail(503, "File storage isn't set up yet (FILES_BUCKET), so pictures can't be kept here.");
    const from = await load(req.params.id);
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (sniffImage(buf) !== "image/png") throw fail(400, "Send the picture with the logo as a PNG.");
    if (buf.length > 10 * 1024 * 1024) throw fail(413, "That picture is too large.");
    const problem = imageLimitProblem((await forCampaign(from.slug)).filter(i => i.n === from.n));
    if (problem) throw fail(409, problem);
    const id = `img_${crypto.randomBytes(8).toString("hex")}`;
    await fileBucket().file(pathFor(id, "image/png")).save(buf, { contentType: "image/png", resumable: false, metadata: { cacheControl: "private, max-age=0" } });
    const record: ImageRecord = { id, slug: from.slug, n: from.n, status: "draft", provider: "logo", model: "browser", aspect: from.aspect, mime: "image/png", bytes: buf.length, prompt: from.prompt, createdAt: new Date().toISOString(), fromId: from.id };
    await col().doc(id).set(record);
    res.status(201).json({ image: record });
  }));

  // The picture itself, for the admin only.
  router.get("/images/:id/file", wrap(async (req, res) => {
    const rec = await load(req.params.id);
    const [buf] = await fileBucket().file(pathFor(rec.id, rec.mime)).download().catch(() => { throw fail(404, "The picture file is missing."); });
    res.setHeader("Content-Type", rec.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=0");
    if (req.query.download === "1") res.setHeader("Content-Disposition", `attachment; filename="${rec.slug}-post-${rec.n}-${rec.id.slice(4, 10)}.${pathFor(rec.id, rec.mime).split(".").pop()}"`);
    res.send(buf);
  }));

  // A person's decision. Approving marks the picture as good to use; it doesn't post or attach it anywhere.
  router.patch("/images/:id", wrap(async (req, res) => {
    const rec = await load(req.params.id);
    const to = String(req.body?.status || "") as ImageStatus;
    if (!["approved", "rejected", "draft"].includes(to)) throw fail(400, "Choose approved, not used, or waiting.");
    if (!canDecide(rec.status, to)) return res.json({ image: rec });
    const next: ImageRecord = { ...rec, status: to, decidedAt: new Date().toISOString() };
    await col().doc(rec.id).set(next);
    res.json({ image: next });
  }));

  router.delete("/images/:id", wrap(async (req, res) => {
    if (typeof req.params.id !== "string" || !IMAGE_ID.test(req.params.id)) throw fail(404, "Picture not found.");
    const snap = await col().doc(req.params.id).get();
    if (!snap.exists) return res.json({ ok: true });
    const rec = snap.data() as ImageRecord;
    await col().doc(rec.id).delete();
    if (filesConfigured()) await fileBucket().file(pathFor(rec.id, rec.mime)).delete({ ignoreNotFound: true }).catch(() => undefined);
    res.json({ ok: true });
  }));
}

/** Removes every picture of a campaign (used when the campaign is deleted). */
export async function removeCampaignImages(slug: string) {
  const snap = await getAdminDb().collection(IMAGES).where("slug", "==", slug).get();
  for (const d of snap.docs) {
    const rec = d.data() as ImageRecord;
    if (filesConfigured()) await fileBucket().file(pathFor(rec.id, rec.mime)).delete({ ignoreNotFound: true }).catch(() => undefined);
    await d.ref.delete();
  }
}

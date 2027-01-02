import express, { type NextFunction, type Response } from "express";
import fs from "fs";
import path from "path";
import { getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { requireAdmin } from "./admin";
import { getBranding } from "./branding";
import { getPlatformConfig } from "./platformConfig";
import { workspaceStats } from "./workspace";
import { appUrl } from "./notify";
import { ACCESS } from "./access";
import { secretsConfigured } from "./secrets";
import { parseChangelog } from "../src/lib/changelog";
import { FEATURE_TAGS, buildCatalog, cleanFeatureState, featureLines, storedFeatureState } from "@marketing-core/marketingFeatures";
import { HELP_ARTICLES } from "../src/help/articles";
import Anthropic from "@anthropic-ai/sdk";
import { AiPausedError, assertAiBudget, metered } from "./aiMeter";
import { fromAnthropicUsage } from "../src/lib/aiCost";
import { kitAssetList, readPlaybook, skillZip } from "./marketingAssets";
import { IDEAS, IdeaError, generateIdeas, readIdeaSettings, saveIdeaSettings } from "./marketingIdeas";
import { organiseRoutes } from "./marketingOrganise";
import { imageRoutes, readPicture, removeCampaignImages } from "./marketingImages";
import { attachProblem } from "@marketing-core/marketingImages";
import { AiRefused, audit, gate, overview, saveMarketingAi } from "./marketingAi";
import { SCHEDULE, disconnectFacebook, postNow, publicSocial, readSocial, saveFacebook, savePosting } from "./marketingPosting";
import { cleanImageUrl, facebookMessage, fijiToIso, scheduleId, scheduleProblem, type ScheduledPost } from "../src/lib/marketingSchedule";
import { kitFeatureList, buildBrandKit, buildCampaign, checkBrief, checkConcept, checkDraft, cleanConceptEdit, CONCEPT_SCHEMA, conceptSystemPrompt, conceptUserPrompt, type ConceptEdit, cleanDraft, cleanProfile, draftSystemPrompt, draftUserPrompt, nextDraftBatch, CHANNELS, DRAFT_BATCH, DRAFT_SCHEMA, type BrandKit, type Campaign, type CampaignBrief, type DraftPost } from "@marketing-core/marketingBrain";

// The Marketing Brain (Admin → Marketing). Admin-only: the brand kit (assembled live from the app's own
// sources), the marketing profile the admin edits (platform/marketing), and saved campaigns
// (marketing_campaigns). Campaign links carry utm_* tags; the sign-ups they bring are counted from
// account_access (campaign, campaignSource), which the sign-up step records (server/access.ts).
// Stage 3 (server/marketingPosting.ts) posts approved posts to the business's own Facebook Page on a schedule; nothing
// goes out unless posting is switched on and the post is still approved as scheduled. No one's data is used: proof
// points are platform totals only.

const PROFILE_DOC = { collection: "platform", id: "marketing" };
const CAMPAIGNS = "marketing_campaigns";

// Stage 2: Claude writes the drafts (server-side only; the key never reaches the browser).
const DRAFT_MODEL = () => process.env.ANTHROPIC_MARKETING_MODEL || "claude-opus-5-5";
let client: Anthropic | null = null;
const anthropic = () => (client ||= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }));

class MarketingError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) =>
  h(req, res).catch(err => err instanceof MarketingError || err instanceof IdeaError || err instanceof AiPausedError || err instanceof AiRefused ? res.status(err.status).json({ error: err.message }) : next(err));

/** A file shipped next to the server (the Dockerfile copies the docs in), or "" when it isn't there. */
function readDoc(relative: string) {
  try { return fs.readFileSync(path.join(process.cwd(), relative), "utf8"); } catch { return ""; }
}

/** The profile and the feature choices live in one document (platform/marketing). */
async function readMarketingDoc() {
  const data = (await getAdminDb().collection(PROFILE_DOC.collection).doc(PROFILE_DOC.id).get()).data();
  return { profile: cleanProfile(data?.profile || {}), featureState: storedFeatureState(data?.features) };
}

/** The plans as the kit and the feature review see them. */
const kitPlans = (platform: Awaited<ReturnType<typeof getPlatformConfig>>) =>
  Object.values(platform.config.plans || {}).map((p: any) => ({ id: p.id, name: p.name, price: p.price, description: p.description, limits: p.limits, features: p.features }));

export async function currentBrandKit(): Promise<BrandKit> {
  const day = 86_400_000;
  const [branding, platform, { profile, featureState }, totals] = await Promise.all([
    getBranding(),
    getPlatformConfig(),
    readMarketingDoc(),
    workspaceStats({ monthAgo: new Date(Date.now() - 30 * day).toISOString(), weekAgo: new Date(Date.now() - 7 * day).toISOString() }).catch(() => undefined)
  ]);
  const abs = (u?: string) => u ? (u.startsWith("http") ? u : appUrl(u)) : "";
  return buildBrandKit({
    app: { id: "frilensa", name: branding.name || "Frilensa", tagline: branding.tagline || "", url: appUrl("/"), supportEmail: branding.supportEmail || "" },
    brand: { primaryColor: branding.primaryColor, accentColor: branding.accentColor, logoUrl: abs(branding.logoUrl), iconUrl: abs(branding.iconUrl) },
    profile,
    featuresMarkdown: readDoc("docs/FEATURES.md"),
    featureState,
    billing: { paidPlansOn: platform.config.billing?.enabled === true },
    releases: parseChangelog(readDoc("CHANGELOG.md")),
    plans: kitPlans(platform),
    currency: "FJD",
    help: HELP_ARTICLES.map(a => a.title),
    assets: await kitAssetList().catch(() => []),
    totals: totals ? { workspaces: totals.workspaces, documents: totals.documents, activeMonth: totals.activeMonth } : undefined
  });
}

/** Sign-ups credited to a campaign, in total and by channel (counted by the database). */
async function signupsFor(slug: string, channels: string[]) {
  const col = getAdminDb().collection(ACCESS);
  const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;
  const [total, ...each] = await Promise.all([
    count(col.where("campaign", "==", slug)),
    ...channels.map(c => count(col.where("campaign", "==", slug).where("campaignSource", "==", c)))
  ]);
  return { total, byChannel: Object.fromEntries(channels.map((c, i) => [c, each[i]])) };
}

/** /api/admin/marketing: admins only. */
export function createAdminMarketingRouter() {
  const router = express.Router();
  router.use(requireUser, requireAdmin, rateLimit({ name: "admin-marketing", max: Number(process.env.ADMIN_MARKETING_LIMIT) || 120, windowMs: 60_000 }));

  // Folders, status, tags, archive, duplicate and bulk changes. Mounted first so /campaigns/bulk isn't read as a slug.
  organiseRoutes(router, { wrap, fail: (status, message) => new MarketingError(status, message), loadKit: currentBrandKit });

  // Pictures for a campaign's posts: made, checked by a person, approved or not used. Never posted from here.
  imageRoutes(router, { wrap, fail: (status, message) => new MarketingError(status, message), loadSaved: async slug => ({ campaign: (await loadSaved(slug)).campaign }), limit: rateLimit });

  // Which AI providers may be used, their limits, this month's spend and the record of jobs (names and numbers only).
  router.get("/ai", wrap(async (_req, res) => { res.json(await overview()); }));
  router.put("/ai", wrap(async (req, res) => { await saveMarketingAi({ providers: req.body?.providers, caps: req.body?.caps }, req.user!.email || ""); res.json(await overview()); }));

  router.get("/kit", wrap(async (_req, res) => { res.json({ kit: await currentBrandKit() }); }));

  // The marketing skill, built now from the live kit, the playbook and the asset list (no user data in it).
  router.get("/skill.zip", rateLimit({ name: "marketing-skill", max: 20, windowMs: 60 * 60_000 }), wrap(async (_req, res) => {
    const zip = skillZip(await currentBrandKit(), await readPlaybook());
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${zip.name}"`);
    res.setHeader("Cache-Control", "no-store");
    res.end(zip.data);
  }));

  // Which features may be promoted: every done feature in docs/FEATURES.md with its default and the admin's choice.
  // The list (including held-back features) is for this screen only; the kit carries promoted features alone.
  router.get("/features", wrap(async (_req, res) => {
    const [{ profile, featureState }, platform] = await Promise.all([readMarketingDoc(), getPlatformConfig()]);
    const catalog = buildCatalog(featureLines(readDoc("docs/FEATURES.md")), featureState);
    res.json({
      entries: catalog.entries, orphans: catalog.orphans, core: featureState.core, reviewedAt: featureState.reviewedAt || "",
      tags: FEATURE_TAGS, audiences: profile.audiences.map(a => ({ id: a.id, name: a.name })), plans: kitPlans(platform).map(p => ({ id: p.id, name: p.name, price: p.price }))
    });
  }));

  // Saves the admin's choices for every listed feature. The whole `features` map is replaced (mergeFields), so a cleared
  // tag or audience stays cleared; the profile next to it is never touched.
  router.put("/features", wrap(async (req, res) => {
    const [{ profile, featureState }, platform] = await Promise.all([readMarketingDoc(), getPlatformConfig()]);
    const catalog = buildCatalog(featureLines(readDoc("docs/FEATURES.md")), featureState);
    const next = cleanFeatureState(req.body, catalog.entries, profile.audiences, kitPlans(platform).map(p => p.id), new Date().toISOString());
    if (typeof next === "string") throw new MarketingError(400, next);
    await getAdminDb().collection(PROFILE_DOC.collection).doc(PROFILE_DOC.id).set({ features: { ...next, reviewedBy: req.user!.email || "" }, updatedAt: new Date().toISOString() }, { mergeFields: ["features", "updatedAt"] });
    const after = buildCatalog(featureLines(readDoc("docs/FEATURES.md")), next);
    res.json({ entries: after.entries, orphans: after.orphans, core: next.core, reviewedAt: next.reviewedAt });
  }));

  router.put("/profile", wrap(async (req, res) => {
    const profile = cleanProfile(req.body?.profile || {});
    await getAdminDb().collection(PROFILE_DOC.collection).doc(PROFILE_DOC.id).set({ profile, updatedAt: new Date().toISOString(), updatedBy: req.user!.email || "" }, { merge: true });
    res.json({ profile });
  }));

  // Plan a campaign without saving it (a preview), or save it.
  router.post("/campaigns/preview", wrap(async (req, res) => {
    const kit = await currentBrandKit();
    const brief = briefFrom(req.body?.brief);
    const problem = checkBrief(brief, kit) || featuresProblem(kit, brief.features);
    if (problem) throw new MarketingError(400, problem);
    res.json({ campaign: buildCampaign(kit, brief) });
  }));

  router.post("/campaigns", wrap(async (req, res) => {
    const kit = await currentBrandKit();
    const brief = briefFrom(req.body?.brief);
    const problem = checkBrief(brief, kit) || featuresProblem(kit, brief.features);
    if (problem) throw new MarketingError(400, problem);
    const campaign = buildCampaign(kit, brief);
    const ref = getAdminDb().collection(CAMPAIGNS).doc(campaign.slug);
    if ((await ref.get()).exists) throw new MarketingError(409, "A campaign with this name already starts on that date. Change the name or the date.");
    await ref.set({ slug: campaign.slug, brief, createdAt: new Date().toISOString(), createdBy: req.user!.email || "" });
    res.status(201).json({ campaign });
  }));

  router.get("/campaigns", wrap(async (_req, res) => {
    const snap = await getAdminDb().collection(CAMPAIGNS).orderBy("createdAt", "desc").limit(200).get();
    const rows = snap.docs.map(d => { const { drafts, concepts, ...rest } = d.data() as any; return { ...rest, slug: rest.slug || d.id } as { slug: string; brief: CampaignBrief; createdAt: string; createdBy: string; folderId?: string | null; status?: string; tags?: string[]; archivedAt?: string | null }; });
    const results = await Promise.all(rows.map(r => signupsFor(r.slug, r.brief.channels || [])));
    res.json({ campaigns: rows.map((r, i) => ({ ...r, signups: results[i] })) });
  }));

  // A saved campaign rebuilt from its brief with today's kit (so prompts reflect the latest features).
  router.get("/campaigns/:slug", wrap(async (req, res) => {
    const snap = await getAdminDb().collection(CAMPAIGNS).doc(String(req.params.slug).slice(0, 80)).get();
    if (!snap.exists) throw new MarketingError(404, "Campaign not found.");
    const row = snap.data() as SavedRow;
    const kit = await currentBrandKit();
    const problem = checkBrief(row.brief, kit);
    if (problem) throw new MarketingError(409, `This campaign no longer fits the brand kit: ${problem}`);
    const campaign = buildCampaign(kit, row.brief, { slug: row.slug || snap.id, edits: row.concepts });
    res.json({ campaign, signups: await signupsFor(campaign.slug, row.brief.channels), drafts: row.drafts?.posts || [], concepts: row.concepts || {} });
  }));

  // Change the details of a saved campaign: its name, audience, feature or version, offer and notes. The start date,
  // channels and length stay as planned (they decide the posts, their numbers and the links); to change those, plan a new campaign.
  router.patch("/campaigns/:slug", wrap(async (req, res) => {
    const { ref, row, kit } = await loadSaved(String(req.params.slug));
    const b = req.body || {};
    const str = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : undefined;
    const next: CampaignBrief = { ...row.brief };
    if (b.name !== undefined) next.name = str(b.name, 80) || "";
    if (b.audienceId !== undefined) next.audienceId = str(b.audienceId, 60) || "";
    if (b.focus !== undefined) next.focus = str(b.focus, 400) || undefined;
    if (b.releaseVersion !== undefined) next.releaseVersion = str(b.releaseVersion, 30) || undefined;
    if (b.offer !== undefined) next.offer = str(b.offer, 200) || undefined;
    if (b.notes !== undefined) next.notes = str(b.notes, 1000) || undefined;
    if (b.features !== undefined) next.features = featureIds(b.features).length ? featureIds(b.features) : undefined;
    Object.keys(next).forEach(k => (next as any)[k] === undefined && delete (next as any)[k]);
    const problem = checkBrief(next, kit) || featuresProblem(kit, next.features);
    if (problem) throw new MarketingError(400, problem);
    await ref.update({ brief: next, slug: row.slug || ref.id, briefUpdatedAt: new Date().toISOString(), briefUpdatedBy: req.user!.email || "" });
    const campaign = buildCampaign(kit, next, { slug: row.slug || ref.id, edits: row.concepts });
    res.json({ campaign, drafts: row.drafts?.posts || [], concepts: row.concepts || {} });
  }));

  // Change one post's concept by hand (its date, angle, notes, feature, visual or video idea), or put it back to the plan.
  // Nothing already approved or scheduled changes: those use the written copy, not the concept.
  router.put("/campaigns/:slug/concepts/:n", wrap(async (req, res) => {
    const { ref, row, kit, campaign } = await loadSaved(String(req.params.slug));
    const n = String(Math.round(Number(req.params.n)));
    const planned = campaign.posts.find(p => String(p.n) === n);
    if (!planned) throw new MarketingError(404, "No such post in this campaign.");
    const concepts = { ...(row.concepts || {}) };
    if (req.body?.reset === true) delete concepts[n];
    else {
      const edit = cleanConceptEdit(req.body);
      if (typeof edit === "string") throw new MarketingError(400, edit);
      concepts[n] = { ...(concepts[n] || {}), ...edit, editedAt: new Date().toISOString(), editedBy: req.user!.email || "" };
    }
    await ref.update({ concepts });
    const rebuilt = buildCampaign(kit, row.brief, { slug: row.slug || ref.id, edits: concepts });
    const post = rebuilt.posts.find(p => String(p.n) === n)!;
    res.json({ post, concepts, flags: concepts[n] ? checkConcept(concepts[n], kit, row.brief.offer, post) : [], campaign: rebuilt });
  }));

  // Claude improves one post's concept. It only suggests: nothing is saved until a person applies it.
  router.post("/campaigns/:slug/concepts/:n/enhance", rateLimit({ name: "marketing-concepts", max: 40, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    if (!process.env.ANTHROPIC_API_KEY?.trim()) throw new MarketingError(503, "Enhancing needs the Claude API key on the server (the same key the assistant uses).");
    const { row, kit, campaign } = await loadSaved(String(req.params.slug));
    const post = campaign.posts.find(p => p.n === Math.round(Number(req.params.n)));
    if (!post) throw new MarketingError(404, "No such post in this campaign.");
    const instruction = typeof req.body?.instruction === "string" ? req.body.instruction.trim().slice(0, 500) : "";
    await assertAiBudget();
    const plan = await gate("text");
    const playbook = await readPlaybook();
    const response = await metered({ provider: "anthropic", model: DRAFT_MODEL(), feature: "marketing_concepts" }, () => anthropic().beta.messages.create({
      model: DRAFT_MODEL(),
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: CONCEPT_SCHEMA as any } },
      system: [{ type: "text", text: conceptSystemPrompt(kit, playbook), cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: conceptUserPrompt(campaign, post, instruction) }]
    }), r => ({ model: (r as any).model, ...fromAnthropicUsage((r as any).usage) })).catch((err: unknown) => {
      if (err instanceof Anthropic.AuthenticationError) throw new MarketingError(503, "The Claude API key on the server was refused.");
      if (err instanceof Anthropic.RateLimitError) throw new MarketingError(429, "Claude is busy right now. Wait a minute and try again.");
      if (err instanceof Anthropic.APIError) throw new MarketingError(502, `Claude couldn't be reached (${err.status ? `error ${err.status}` : "no answer"}). Try again in a minute.`);
      throw err;
    });
    audit({ actor: "admin", kind: "text", provider: plan.provider, model: plan.model, units: 1, estimateMicro: plan.estimateMicro, outcome: "done", note: "concepts" });
    if (response.stop_reason === "refusal") throw new MarketingError(422, "Claude declined to change this concept. Change the instruction and try again.");
    let parsed: any;
    try { parsed = JSON.parse(response.content.map((c: any) => c.type === "text" ? c.text : "").join("")); } catch { throw new MarketingError(502, "Claude's reply couldn't be read. Try again."); }
    const cleaned = cleanConceptEdit({ angle: parsed?.angle, angleBrief: parsed?.angleBrief, feature: parsed?.feature, visualPrompt: parsed?.visualPrompt, ...(parsed?.videoPrompt ? { videoPrompt: parsed.videoPrompt } : {}) });
    if (typeof cleaned === "string") throw new MarketingError(502, "Claude's reply was incomplete. Try again.");
    const fields = cleaned;
    res.json({ suggestion: fields, flags: checkConcept(fields, kit, row.brief.offer, post) });
  }));

  // Claude writes the next batch of posts (up to DRAFT_BATCH), or rewrites the listed ones (`redo`). Approved
  // posts are only rewritten when listed. Each draft is checked in code and flagged where it needs a closer look.
  router.post("/campaigns/:slug/drafts", rateLimit({ name: "marketing-drafts", max: 30, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    if (!process.env.ANTHROPIC_API_KEY?.trim()) throw new MarketingError(503, "Drafting needs the Claude API key on the server (the same key the assistant uses).");
    const { ref, row, kit, campaign } = await loadSaved(String(req.params.slug));
    const drafts: DraftPost[] = row.drafts?.posts || [];
    const redo = Array.isArray(req.body?.redo) ? req.body.redo.map(Number).filter(Number.isFinite) : undefined;
    const ns = nextDraftBatch(campaign, drafts, redo);
    if (!ns.length) return res.json({ drafts, remaining: 0, written: 0 });
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";

    await assertAiBudget();
    const plan = await gate("text");
    const playbook = await readPlaybook();
    const response = await metered({ provider: "anthropic", model: DRAFT_MODEL(), feature: "marketing_drafts" }, () => anthropic().beta.messages.create({
      model: DRAFT_MODEL(),
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: DRAFT_SCHEMA as any } },
      system: [{ type: "text", text: draftSystemPrompt(kit, playbook), cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: draftUserPrompt(campaign, ns, note, kit) }]
    }), r => ({ model: (r as any).model, ...fromAnthropicUsage((r as any).usage) })).catch((err: unknown) => {
      if (err instanceof Anthropic.AuthenticationError) throw new MarketingError(503, "The Claude API key on the server was refused.");
      if (err instanceof Anthropic.RateLimitError) throw new MarketingError(429, "Claude is busy right now. Wait a minute and try again.");
      if (err instanceof Anthropic.BadRequestError) throw new MarketingError(502, `Claude couldn't take this request: ${err.message}`);
      if (err instanceof Anthropic.APIError) {
        console.error("[marketing drafts] Anthropic error", err.status, err.message);
        throw new MarketingError(502, `Claude couldn't be reached (${err.status ? `error ${err.status}` : "no answer"}: ${String(err.message || "").replace(/\s+/g, " ").slice(0, 240)}). Try again in a minute.`);
      }
      throw err;
    });
    audit({ actor: "admin", kind: "text", provider: plan.provider, model: plan.model, units: 1, estimateMicro: plan.estimateMicro, outcome: "done", note: "drafts" });
    if (response.stop_reason === "refusal") throw new MarketingError(422, "Claude declined to write these posts. Change the campaign notes or offer and try again.");
    if (response.stop_reason === "max_tokens") throw new MarketingError(502, "The drafts were cut off. Try again.");
    const text = response.content.map((c: any) => c.type === "text" ? c.text : "").join("");
    let parsed: any;
    try { parsed = JSON.parse(text); } catch { throw new MarketingError(502, "Claude's reply couldn't be read. Try again."); }

    const now = new Date().toISOString();
    const byN = new Map(drafts.map(d => [d.n, d]));
    let written = 0;
    for (const raw of Array.isArray(parsed?.posts) ? parsed.posts : []) {
      const d = cleanDraft(raw, now);
      const planned = d && ns.includes(d.n) ? campaign.posts.find(p => p.n === d.n) : undefined;
      if (!d || !planned) continue;
      byN.set(d.n, { ...d, feature: planned.feature, status: "draft", edited: false, flags: checkDraft(d, planned, kit, campaign.brief.offer) });
      written++;
    }
    const next = [...byN.values()].sort((a, b) => a.n - b.n);
    await ref.update({ drafts: { posts: next, model: response.model, updatedAt: now } });
    const remaining = campaign.posts.filter(p => !byN.has(p.n)).length;
    res.json({ drafts: next, written, remaining, batch: DRAFT_BATCH });
  }));

  // A person edits, approves or rejects one draft. Approving a flagged draft needs `checked: true`.
  router.patch("/campaigns/:slug/drafts/:n", wrap(async (req, res) => {
    const { ref, row, kit, campaign } = await loadSaved(String(req.params.slug));
    const n = Number(req.params.n);
    const drafts: DraftPost[] = row.drafts?.posts || [];
    const current = drafts.find(d => d.n === n);
    const planned = campaign.posts.find(p => p.n === n);
    if (!current || !planned) throw new MarketingError(404, "No draft for that post yet.");
    const b = req.body || {};
    // Marking a post as posted (by hand) or not doesn't change what was approved.
    if (b.posted !== undefined && !["hook", "copy", "hashtags", "altText", "status"].some(k => b[k] !== undefined)) {
      if (current.status !== "approved") throw new MarketingError(409, "Only an approved post can be marked as posted.");
      const marked: DraftPost = { ...current };
      if (b.posted === true) { marked.postedAt = new Date().toISOString(); marked.postedBy = req.user!.email || ""; } else { delete marked.postedAt; delete marked.postedBy; }
      await ref.update({ "drafts.posts": drafts.map(d => d.n === n ? marked : d) });
      return res.json({ draft: marked });
    }
    const changed = ["hook", "copy", "hashtags", "altText"].some(k => b[k] !== undefined);
    const merged = changed ? cleanDraft({ ...current, ...b, n }, new Date().toISOString())! : current;
    const flags = checkDraft(merged, planned, kit, campaign.brief.offer);
    const status = b.status === "approved" || b.status === "rejected" || b.status === "draft" ? b.status : (changed ? "draft" : current.status);
    if (status === "approved" && flags.length && b.checked !== true) {
      throw new MarketingError(409, `Check ${flags.length === 1 ? "this" : "these"} first: ${flags.join(" ")}`);
    }
    const next: DraftPost = {
      ...current, ...merged, flags, status,
      // A person who rewrites the copy has read it against the feature it is now planned around.
      ...(changed ? { feature: planned.feature } : {}),
      edited: current.edited || changed,
      updatedAt: new Date().toISOString(),
      ...(status === "approved" ? { approvedBy: req.user!.email || "", approvedAt: new Date().toISOString() } : { approvedBy: undefined, approvedAt: undefined })
    };
    Object.keys(next).forEach(k => (next as any)[k] === undefined && delete (next as any)[k]);
    const all = drafts.map(d => d.n === n ? next : d);
    await ref.update({ "drafts.posts": all, "drafts.updatedAt": next.updatedAt });
    // A scheduled post that was edited or unapproved no longer matches what was approved: hold it.
    const sref = getAdminDb().collection(SCHEDULE).doc(scheduleId(campaign.slug, n));
    const sched = (await sref.get()).data() as ScheduledPost | undefined;
    if (sched && (sched.status === "scheduled" || sched.status === "paused") && sched.draftUpdatedAt !== next.updatedAt) {
      await sref.update({ status: "held", heldReason: "The post was changed after it was scheduled. Approve it and schedule it again." });
    }
    res.json({ draft: next });
  }));

  // ---- Ideas: the Brain suggests campaigns (on request, or weekly with Auto-suggest). Nothing is made or posted. ----
  router.get("/ideas/settings", wrap(async (_req, res) => { res.json({ settings: await readIdeaSettings() }); }));
  router.put("/ideas/settings", wrap(async (req, res) => {
    const b = req.body || {};
    res.json({ settings: await saveIdeaSettings({ ...(b.autoSuggest !== undefined ? { autoSuggest: b.autoSuggest === true } : {}), ...(b.useNews !== undefined ? { useNews: b.useNews === true } : {}), ...(typeof b.focus === "string" ? { focus: b.focus } : {}) }, req.user!.email || "") });
  }));
  router.get("/ideas", wrap(async (_req, res) => {
    const snap = await getAdminDb().collection(IDEAS).orderBy("createdAt", "desc").limit(120).get();
    res.json({ ideas: snap.docs.map(d => d.data()).filter((i: any) => i.status !== "dismissed") });
  }));
  router.post("/ideas/generate", rateLimit({ name: "marketing-ideas", max: 10, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    const settings = await readIdeaSettings();
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";
    const result = await generateIdeas(await currentBrandKit(), { note, focus: settings.focus, useNews: req.body?.useNews === undefined ? settings.useNews : req.body.useNews === true });
    res.json(result);
  }));
  router.patch("/ideas/:id", wrap(async (req, res) => {
    const ref = getAdminDb().collection(IDEAS).doc(String(req.params.id).slice(0, 60));
    const snap = await ref.get();
    if (!snap.exists) throw new MarketingError(404, "Idea not found.");
    const status = req.body?.status;
    if (!["new", "saved", "dismissed", "used"].includes(status)) throw new MarketingError(400, "Choose a status.");
    const campaignSlug = typeof req.body?.campaignSlug === "string" ? req.body.campaignSlug.slice(0, 80) : undefined;
    await ref.update({ status, ...(campaignSlug ? { campaignSlug } : {}) });
    res.json({ idea: { ...snap.data(), status, ...(campaignSlug ? { campaignSlug } : {}) } });
  }));

  // ---- Stage 3: posting to the Facebook Page ----
  router.get("/social", wrap(async (_req, res) => { res.json(publicSocial(await readSocial())); }));

  router.put("/social/facebook", rateLimit({ name: "marketing-connect", max: 10, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    if (!secretsConfigured()) throw new MarketingError(503, "The server can't store the Page token yet (PAYMENT_SECRETS_KEY isn't set).");
    const pageId = String(req.body?.pageId || "").trim();
    const token = String(req.body?.token || "").trim();
    if (!/^\d{5,25}$/.test(pageId)) throw new MarketingError(400, "The Page id is the number from the Page's About section.");
    if (token.length < 20 || token.length > 1000) throw new MarketingError(400, "Paste the Page access token.");
    try { await saveFacebook(pageId, token, req.user!.email || ""); } catch (err: any) { throw new MarketingError(400, err?.message || "Couldn't connect the Page."); }
    res.json(publicSocial(await readSocial()));
  }));

  router.delete("/social/facebook", wrap(async (_req, res) => { await disconnectFacebook(); res.json(publicSocial(await readSocial())); }));

  router.put("/social/posting", wrap(async (req, res) => {
    const cap = Math.round(Number(req.body?.dailyCap));
    if (!Number.isFinite(cap) || cap < 1 || cap > 20) throw new MarketingError(400, "The daily limit is between 1 and 20 posts per channel.");
    const enabled = req.body?.enabled === true;
    if (enabled && !(await readSocial()).facebook) throw new MarketingError(409, "Connect the Facebook Page before switching posting on.");
    await savePosting(enabled, cap, req.user!.email || "");
    res.json(publicSocial(await readSocial()));
  }));

  router.get("/campaigns/:slug/schedule", wrap(async (req, res) => {
    const snap = await getAdminDb().collection(SCHEDULE).where("slug", "==", String(req.params.slug).slice(0, 80)).limit(200).get();
    res.json({ items: snap.docs.map(d => d.data() as ScheduledPost).sort((a, b) => a.n - b.n) });
  }));

  // Schedules (or reschedules) an approved post for a Fiji date and time, optionally with a picture address.
  router.put("/campaigns/:slug/schedule/:n", wrap(async (req, res) => {
    const { row, campaign } = await loadSaved(String(req.params.slug));
    const n = Number(req.params.n);
    const draft = (row.drafts?.posts || []).find(d => d.n === n);
    const planned = campaign.posts.find(p => p.n === n);
    const iso = fijiToIso(String(req.body?.date || ""), String(req.body?.time || ""));
    const problem = scheduleProblem(draft, planned, iso);
    if (problem) throw new MarketingError(400, problem);
    const imageUrl = cleanImageUrl(req.body?.imageUrl);
    if (imageUrl === null) throw new MarketingError(400, "The picture must be a public https address.");
    // A picture made in Frilensa: it must be this post's own and approved, and it can't be combined with an address.
    const pictureId = typeof req.body?.pictureId === "string" ? req.body.pictureId.trim() : "";
    const picture = pictureId ? await readPicture(pictureId) : undefined;
    if (pictureId) {
      if (imageUrl) throw new MarketingError(400, "Use either a picture from Frilensa or a picture address, not both.");
      const bad = attachProblem(picture, campaign.slug, n);
      if (bad) throw new MarketingError(400, bad);
    }
    const ref = getAdminDb().collection(SCHEDULE).doc(scheduleId(campaign.slug, n));
    const existing = (await ref.get()).data() as ScheduledPost | undefined;
    if (existing && (existing.status === "posting" || existing.status === "posted")) throw new MarketingError(409, existing.status === "posted" ? "This post has already been posted." : "This post is being sent right now.");
    const item: ScheduledPost = {
      id: ref.id, slug: campaign.slug, n, channel: planned!.channel, campaignName: campaign.brief.name,
      message: facebookMessage(draft!), link: planned!.link, ...(imageUrl ? { imageUrl } : {}), ...(picture ? { pictureId: picture.id, pictureDecidedAt: picture.decidedAt || "" } : {}),
      draftUpdatedAt: draft!.updatedAt, scheduledFor: iso!, scheduledBy: req.user!.email || "", scheduledAt: new Date().toISOString(),
      status: "scheduled", attempts: 0
    };
    await ref.set(item);
    res.json({ item });
  }));

  router.post("/campaigns/:slug/schedule/:n/:action(pause|resume|cancel|post-now)", rateLimit({ name: "marketing-schedule-action", max: 60, windowMs: 60 * 60_000 }), wrap(async (req, res) => {
    const id = scheduleId(String(req.params.slug).slice(0, 80), Number(req.params.n));
    const ref = getAdminDb().collection(SCHEDULE).doc(id);
    const item = (await ref.get()).data() as ScheduledPost | undefined;
    if (!item) throw new MarketingError(404, "This post isn't scheduled.");
    const action = String(req.params.action);
    if (action === "post-now") {
      if (req.body?.confirm !== true) throw new MarketingError(400, "Confirm that you want to post this to Facebook now.");
      const result = await postNow(id);
      const fresh = (await ref.get()).data() as ScheduledPost;
      return res.status(result.error && result.status !== "failed" ? 409 : 200).json({ item: fresh, ...(result.error ? { error: result.error } : {}) });
    }
    if (item.status === "posting" || item.status === "posted") throw new MarketingError(409, item.status === "posted" ? "This post has already been posted." : "This post is being sent right now.");
    const to = action === "pause" ? "paused" : action === "resume" ? "scheduled" : "cancelled";
    if (action === "pause" && item.status !== "scheduled") throw new MarketingError(409, "Only a scheduled post can be paused.");
    if (action === "resume" && item.status !== "paused") throw new MarketingError(409, "Only a paused post can be resumed.");
    if (action === "resume" && Date.parse(item.scheduledFor) < Date.now() + 60_000) throw new MarketingError(409, "Its time has passed. Schedule it again for a new time.");
    await ref.update({ status: to });
    res.json({ item: { ...item, status: to } });
  }));

  router.delete("/campaigns/:slug", wrap(async (req, res) => {
    const slug = String(req.params.slug).slice(0, 80);
    // Anything still waiting to go out is cancelled with the campaign.
    const waiting = await getAdminDb().collection(SCHEDULE).where("slug", "==", slug).get();
    await Promise.all(waiting.docs.filter(d => ["scheduled", "paused", "held"].includes(d.data().status)).map(d => d.ref.update({ status: "cancelled" })));
    await getAdminDb().collection(CAMPAIGNS).doc(slug).delete();
    await removeCampaignImages(slug);
    res.json({ ok: true });
  }));

  return router;
}

type SavedRow = { slug: string; brief: CampaignBrief; drafts?: { posts: DraftPost[] }; concepts?: Record<string, ConceptEdit> };
async function loadSaved(slug: string): Promise<{ ref: FirebaseFirestore.DocumentReference; row: SavedRow; kit: BrandKit; campaign: Campaign }> {
  const ref = getAdminDb().collection(CAMPAIGNS).doc(slug.slice(0, 80));
  const snap = await ref.get();
  if (!snap.exists) throw new MarketingError(404, "Campaign not found.");
  const row = snap.data() as SavedRow;
  const kit = await currentBrandKit();
  const problem = checkBrief(row.brief, kit);
  if (problem) throw new MarketingError(409, `This campaign no longer fits the brand kit: ${problem}`);
  return { ref, row, kit, campaign: buildCampaign(kit, row.brief, { slug: row.slug || slug, edits: row.concepts }) };
}

function briefFrom(raw: any): CampaignBrief {
  const s = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
  return {
    name: s(raw?.name, 80),
    goal: raw?.goal,
    audienceId: s(raw?.audienceId, 40),
    channels: Array.isArray(raw?.channels) ? [...new Set(raw.channels.filter((c: string) => c in CHANNELS))] as any : [],
    startDate: s(raw?.startDate, 10),
    weeks: Math.round(Number(raw?.weeks) || 0),
    ...(s(raw?.focus, 300) ? { focus: s(raw.focus, 300) } : {}),
    ...(s(raw?.releaseVersion, 20) ? { releaseVersion: s(raw.releaseVersion, 20) } : {}),
    ...(s(raw?.offer, 300) ? { offer: s(raw.offer, 300) } : {}),
    ...(s(raw?.notes, 1000) ? { notes: s(raw.notes, 1000) } : {}),
    ...(featureIds(raw?.features).length ? { features: featureIds(raw.features) } : {})
  };
}

const featureIds = (v: unknown): string[] => Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && /^[\w-]{1,40}$/.test(x)))].slice(0, 12) : [];

/** Features chosen for a campaign must be promoted ones. Checked when a campaign is saved or changed, never when one is opened, so an old campaign always opens. */
function featuresProblem(kit: BrandKit, ids?: string[]) {
  if (!ids?.length) return null;
  const known = new Set(kitFeatureList(kit).map(f => f.id));
  return ids.every(id => known.has(id)) ? null : "One of the chosen features isn't promoted any more. Choose again from the list.";
}

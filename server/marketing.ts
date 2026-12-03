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
import { parseChangelog } from "../src/lib/changelog";
import { HELP_ARTICLES } from "../src/help/articles";
import { buildBrandKit, buildCampaign, checkBrief, cleanProfile, CHANNELS, type BrandKit, type CampaignBrief } from "../src/lib/marketingBrain";

// The Marketing Brain (Admin → Marketing). Admin-only: the brand kit (assembled live from the app's own
// sources), the marketing profile the admin edits (platform/marketing), and saved campaigns
// (marketing_campaigns). Campaign links carry utm_* tags; the sign-ups they bring are counted from
// account_access (campaign, campaignSource), which the sign-up step records (server/access.ts).
// Nothing here posts anywhere or uses anyone's data: proof points are platform totals only.

const PROFILE_DOC = { collection: "platform", id: "marketing" };
const CAMPAIGNS = "marketing_campaigns";

class MarketingError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) =>
  h(req, res).catch(err => err instanceof MarketingError ? res.status(err.status).json({ error: err.message }) : next(err));

/** A file shipped next to the server (the Dockerfile copies the docs in), or "" when it isn't there. */
function readDoc(relative: string) {
  try { return fs.readFileSync(path.join(process.cwd(), relative), "utf8"); } catch { return ""; }
}

async function readProfile() {
  const snap = await getAdminDb().collection(PROFILE_DOC.collection).doc(PROFILE_DOC.id).get();
  return cleanProfile(snap.data()?.profile || {});
}

export async function currentBrandKit(): Promise<BrandKit> {
  const day = 86_400_000;
  const [branding, platform, profile, totals] = await Promise.all([
    getBranding(),
    getPlatformConfig(),
    readProfile(),
    workspaceStats({ monthAgo: new Date(Date.now() - 30 * day).toISOString(), weekAgo: new Date(Date.now() - 7 * day).toISOString() }).catch(() => undefined)
  ]);
  const abs = (u?: string) => u ? (u.startsWith("http") ? u : appUrl(u)) : "";
  return buildBrandKit({
    app: { id: "frilensa", name: branding.name || "Frilensa", tagline: branding.tagline || "", url: appUrl("/"), supportEmail: branding.supportEmail || "" },
    brand: { primaryColor: branding.primaryColor, accentColor: branding.accentColor, logoUrl: abs(branding.logoUrl), iconUrl: abs(branding.iconUrl) },
    profile,
    featuresMarkdown: readDoc("docs/FEATURES.md"),
    releases: parseChangelog(readDoc("CHANGELOG.md")),
    plans: Object.values(platform.config.plans || {}).map((p: any) => ({ id: p.id, name: p.name, price: p.price, description: p.description, limits: p.limits, features: p.features })),
    currency: "FJD",
    help: HELP_ARTICLES.map(a => a.title),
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
  router.use(requireUser, requireAdmin, rateLimit({ name: "admin-marketing", max: 120, windowMs: 60_000 }));

  router.get("/kit", wrap(async (_req, res) => { res.json({ kit: await currentBrandKit() }); }));

  router.put("/profile", wrap(async (req, res) => {
    const profile = cleanProfile(req.body?.profile || {});
    await getAdminDb().collection(PROFILE_DOC.collection).doc(PROFILE_DOC.id).set({ profile, updatedAt: new Date().toISOString(), updatedBy: req.user!.email || "" });
    res.json({ profile });
  }));

  // Plan a campaign without saving it (a preview), or save it.
  router.post("/campaigns/preview", wrap(async (req, res) => {
    const kit = await currentBrandKit();
    const brief = briefFrom(req.body?.brief);
    const problem = checkBrief(brief, kit);
    if (problem) throw new MarketingError(400, problem);
    res.json({ campaign: buildCampaign(kit, brief) });
  }));

  router.post("/campaigns", wrap(async (req, res) => {
    const kit = await currentBrandKit();
    const brief = briefFrom(req.body?.brief);
    const problem = checkBrief(brief, kit);
    if (problem) throw new MarketingError(400, problem);
    const campaign = buildCampaign(kit, brief);
    const ref = getAdminDb().collection(CAMPAIGNS).doc(campaign.slug);
    if ((await ref.get()).exists) throw new MarketingError(409, "A campaign with this name already starts on that date. Change the name or the date.");
    await ref.set({ slug: campaign.slug, brief, createdAt: new Date().toISOString(), createdBy: req.user!.email || "" });
    res.status(201).json({ campaign });
  }));

  router.get("/campaigns", wrap(async (_req, res) => {
    const snap = await getAdminDb().collection(CAMPAIGNS).orderBy("createdAt", "desc").limit(100).get();
    const rows = snap.docs.map(d => d.data() as { slug: string; brief: CampaignBrief; createdAt: string; createdBy: string });
    const results = await Promise.all(rows.map(r => signupsFor(r.slug, r.brief.channels || [])));
    res.json({ campaigns: rows.map((r, i) => ({ ...r, signups: results[i] })) });
  }));

  // A saved campaign rebuilt from its brief with today's kit (so prompts reflect the latest features).
  router.get("/campaigns/:slug", wrap(async (req, res) => {
    const snap = await getAdminDb().collection(CAMPAIGNS).doc(String(req.params.slug).slice(0, 80)).get();
    if (!snap.exists) throw new MarketingError(404, "Campaign not found.");
    const row = snap.data() as { brief: CampaignBrief };
    const kit = await currentBrandKit();
    const problem = checkBrief(row.brief, kit);
    if (problem) throw new MarketingError(409, `This campaign no longer fits the brand kit: ${problem}`);
    const campaign = buildCampaign(kit, row.brief);
    res.json({ campaign, signups: await signupsFor(campaign.slug, row.brief.channels) });
  }));

  router.delete("/campaigns/:slug", wrap(async (req, res) => {
    await getAdminDb().collection(CAMPAIGNS).doc(String(req.params.slug).slice(0, 80)).delete();
    res.json({ ok: true });
  }));

  return router;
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
    ...(s(raw?.notes, 1000) ? { notes: s(raw.notes, 1000) } : {})
  };
}

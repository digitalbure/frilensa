import crypto from "crypto";
import type { Router, Response } from "express";
import { getAdminDb, type AuthedRequest } from "./security";
import { SCHEDULE } from "./marketingPosting";
import { buildCampaign, campaignSlug, checkBrief, type BrandKit, type CampaignBrief } from "@marketing-core/marketingBrain";
import {
  MAX_BULK, cleanFolderName, cleanStatus, cleanTags, duplicateBrief, folderAndChildren, folderProblem, MAX_TAGS, STATUSES,
  type BulkAction, type Folder
} from "@marketing-core/marketingOrganise";

// Organising saved campaigns (Admin → Marketing → Campaigns): folders (`marketing_folders`), a working status, tags,
// archiving and duplicating. Admin-only like the rest of the module. Nothing here changes a campaign's plan, copy or
// schedule; archiving is refused while a post is still waiting to go out, and it is always reversible.

export const FOLDERS = "marketing_folders";
const CAMPAIGNS = "marketing_campaigns";

type Deps = {
  wrap: (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => any;
  fail: (status: number, message: string) => Error;
  loadKit: () => Promise<BrandKit>;
};

export async function readFolders(): Promise<Folder[]> {
  const snap = await getAdminDb().collection(FOLDERS).limit(200).get();
  return snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Folder, "id">) }));
}

/** Whether anything from this campaign is still waiting to go out (so it can't be archived yet). */
async function waitingPosts(slug: string) {
  const snap = await getAdminDb().collection(SCHEDULE).where("slug", "==", slug).get();
  return snap.docs.filter(d => ["scheduled", "paused", "held"].includes(d.data().status)).length;
}

export function organiseRoutes(router: Router, { wrap, fail, loadKit }: Deps) {
  const db = () => getAdminDb();
  const campaignRef = async (slug: string) => {
    const ref = db().collection(CAMPAIGNS).doc(String(slug).slice(0, 80));
    const snap = await ref.get();
    if (!snap.exists) throw fail(404, "Campaign not found.");
    return { ref, row: snap.data() as any };
  };
  const knownFolder = async (id: unknown) => {
    if (id === null || id === "" || id === undefined) return null;
    const folders = await readFolders();
    if (typeof id !== "string" || !folders.some(f => f.id === id)) throw fail(400, "That folder doesn't exist.");
    return id;
  };

  router.get("/folders", wrap(async (_req, res) => { res.json({ folders: await readFolders() }); }));

  router.post("/folders", wrap(async (req, res) => {
    const folders = await readFolders();
    const name = cleanFolderName(req.body?.name);
    const parentId = typeof req.body?.parentId === "string" && req.body.parentId ? req.body.parentId : undefined;
    const problem = folderProblem(folders, { name, parentId });
    if (problem) throw fail(400, problem);
    const id = crypto.randomBytes(6).toString("hex");
    const folder = { name, ...(parentId ? { parentId } : {}), createdAt: new Date().toISOString() };
    await db().collection(FOLDERS).doc(id).set(folder);
    res.status(201).json({ folder: { id, ...folder } });
  }));

  router.patch("/folders/:id", wrap(async (req, res) => {
    const id = String(req.params.id).slice(0, 40);
    const folders = await readFolders();
    const cur = folders.find(f => f.id === id);
    if (!cur) throw fail(404, "Folder not found.");
    const name = req.body?.name !== undefined ? cleanFolderName(req.body.name) : cur.name;
    const parentId = req.body?.parentId !== undefined ? (typeof req.body.parentId === "string" && req.body.parentId ? req.body.parentId : undefined) : cur.parentId;
    const problem = folderProblem(folders, { id, name, parentId });
    if (problem) throw fail(400, problem);
    await db().collection(FOLDERS).doc(id).set({ name, ...(parentId ? { parentId } : {}), createdAt: cur.createdAt });
    res.json({ folder: { id, name, ...(parentId ? { parentId } : {}), createdAt: cur.createdAt } });
  }));

  // A folder with folders inside is kept; an empty-of-folders one is removed and its campaigns become unfiled.
  router.delete("/folders/:id", wrap(async (req, res) => {
    const id = String(req.params.id).slice(0, 40);
    const folders = await readFolders();
    if (!folders.some(f => f.id === id)) throw fail(404, "Folder not found.");
    if (folders.some(f => f.parentId === id)) throw fail(409, "Delete or move the folders inside it first.");
    const held = await db().collection(CAMPAIGNS).where("folderId", "==", id).get();
    const batch = db().batch();
    held.docs.forEach(d => batch.update(d.ref, { folderId: null }));
    batch.delete(db().collection(FOLDERS).doc(id));
    await batch.commit();
    res.json({ ok: true, unfiled: held.size });
  }));

  // Folder, working status and tags (each optional; send only what changes).
  router.patch("/campaigns/:slug/organise", wrap(async (req, res) => {
    const { ref } = await campaignRef(req.params.slug);
    const b = req.body || {};
    const update: Record<string, unknown> = {};
    if (b.folderId !== undefined) update.folderId = await knownFolder(b.folderId);
    if (b.status !== undefined) { const s = cleanStatus(b.status); if (!s) throw fail(400, `Status is one of: ${STATUSES.join(", ")}.`); update.status = s; }
    if (b.tags !== undefined) update.tags = cleanTags(b.tags);
    if (!Object.keys(update).length) throw fail(400, "Nothing to change.");
    await ref.update(update);
    res.json({ ok: true, ...update });
  }));

  router.post("/campaigns/:slug/archive", wrap(async (req, res) => {
    const { ref, row } = await campaignRef(req.params.slug);
    if (row.archivedAt) return res.json({ ok: true, archivedAt: row.archivedAt });
    const waiting = await waitingPosts(ref.id);
    if (waiting) throw fail(409, `${waiting} post${waiting === 1 ? " is" : "s are"} still scheduled. Cancel ${waiting === 1 ? "it" : "them"} or let ${waiting === 1 ? "it" : "them"} go out first.`);
    const archivedAt = new Date().toISOString();
    await ref.update({ archivedAt, archivedBy: req.user!.email || "" });
    res.json({ ok: true, archivedAt });
  }));

  router.post("/campaigns/:slug/unarchive", wrap(async (req, res) => {
    const { ref } = await campaignRef(req.params.slug);
    await ref.update({ archivedAt: null, archivedBy: null });
    res.json({ ok: true });
  }));

  // A new campaign from an existing plan: same audience, channels, length, features and notes. Copy, edits and schedule start fresh.
  router.post("/campaigns/:slug/duplicate", wrap(async (req, res) => {
    const { row } = await campaignRef(req.params.slug);
    const startDate = typeof req.body?.startDate === "string" ? req.body.startDate : undefined;
    const brief: CampaignBrief = duplicateBrief(row.brief as CampaignBrief, { name: req.body?.name, startDate });
    const kit = await loadKit();
    const problem = checkBrief(brief, kit);
    if (problem) throw fail(400, problem);
    const slug = buildCampaign(kit, brief).slug || campaignSlug(brief.name, brief.startDate);
    const ref = db().collection(CAMPAIGNS).doc(slug);
    if ((await ref.get()).exists) throw fail(409, "A campaign with this name already starts on that date. Change the name or the date.");
    await ref.set({
      slug, brief, createdAt: new Date().toISOString(), createdBy: req.user!.email || "", duplicatedFrom: String(req.params.slug).slice(0, 80),
      status: "planned", ...(row.folderId ? { folderId: row.folderId } : {}), ...(row.tags?.length ? { tags: row.tags } : {})
    });
    res.status(201).json({ slug });
  }));

  // Several campaigns at once. Each is reported, so one that can't change doesn't stop the rest.
  router.post("/campaigns/bulk", wrap(async (req, res) => {
    const slugs: string[] = [...new Set<string>((Array.isArray(req.body?.slugs) ? req.body.slugs : []).filter((s: unknown): s is string => typeof s === "string").map((s: string) => s.slice(0, 80)))];
    if (!slugs.length) throw fail(400, "Choose at least one campaign.");
    if (slugs.length > MAX_BULK) throw fail(400, `Choose up to ${MAX_BULK} at a time.`);
    const action = req.body?.action as BulkAction;
    if (!["move", "archive", "unarchive", "status", "tag"].includes(action)) throw fail(400, "Unknown action.");
    let folderId: string | null = null, status: string | undefined, tag = "";
    if (action === "move") folderId = await knownFolder(req.body?.folderId);
    if (action === "status") { status = cleanStatus(req.body?.status); if (!status) throw fail(400, `Status is one of: ${STATUSES.join(", ")}.`); }
    if (action === "tag") { tag = cleanTags([req.body?.tag])[0] || ""; if (!tag) throw fail(400, "Give a tag."); }
    const done: string[] = [], skipped: { slug: string; reason: string }[] = [];
    for (const slug of slugs) {
      try {
        const { ref, row } = await campaignRef(slug);
        if (action === "move") await ref.update({ folderId });
        else if (action === "status") await ref.update({ status });
        else if (action === "tag") {
          const tags = cleanTags([...(row.tags || []), tag]);
          if (!(row.tags || []).includes(tag) && (row.tags || []).length >= MAX_TAGS) throw fail(409, `Already has ${MAX_TAGS} tags.`);
          await ref.update({ tags });
        } else if (action === "unarchive") await ref.update({ archivedAt: null, archivedBy: null });
        else {
          if (!row.archivedAt) {
            const waiting = await waitingPosts(ref.id);
            if (waiting) throw fail(409, `${waiting} post${waiting === 1 ? " is" : "s are"} still scheduled.`);
            await ref.update({ archivedAt: new Date().toISOString(), archivedBy: req.user!.email || "" });
          }
        }
        done.push(slug);
      } catch (err: any) {
        skipped.push({ slug, reason: err?.status ? err.message : "Couldn't change this one." });
      }
    }
    res.json({ done, skipped });
  }));

  // Used by the delete route: a deleted folder's campaigns are unfiled above; a campaign's folder may also have been removed elsewhere.
  return { folderAndChildren };
}

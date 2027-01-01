import express, { type NextFunction, type Response } from "express";
import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { requireAdmin } from "./admin";
import { fileBucket, filesConfigured } from "./files";
import { appUrl } from "./notify";
import {
  ASSET_ROLES, FORMAT_MIME, MAX_OTHER_ASSETS, SvgRefused, assetId, checkSlot, kitAssets, pngSize, sanitizeSvg, sniffAsset, validAssetId,
  type AssetFormat, type AssetMeta, type KitAsset
} from "@marketing-core/marketingAssets";
import {
  MAX_IMPORT_CHARS, MAX_IMPORT_FILES, MAX_ZIP_BYTES, cleanPlaybook, isUtf8Text, mapSkillFiles, playbookTokens, type Playbook
} from "@marketing-core/marketingPlaybook";
import type { BrandKit } from "@marketing-core/marketingBrain";
import { buildSkillFiles, skillSlug } from "@marketing-core/marketingSkill";

// Marketing brand assets and the playbook (Admin → Marketing → Brand kit). Admin-only, server-only storage:
// files in FILES_BUCKET under marketing/brand/, their records in `platform/marketing_assets`, and the playbook in
// `platform/marketing` (with its last few versions in `platform/marketing_playbook_history`). The browser never
// reads or writes any of it directly. Logo, icon, mark, wordmark and profile picture files are public brand assets
// (like /api/public/branding/logo), served with a version in the address so a replacement shows at once. Videos and
// "other" files stay admin-only unless the admin marks them public.

const ASSETS_DOC = { collection: "platform", id: "marketing_assets" };
const PLAYBOOK_DOC = { collection: "platform", id: "marketing" };
const HISTORY_DOC = { collection: "platform", id: "marketing_playbook_history" };
const KEEP_VERSIONS = 3;
const UPLOAD_LIMIT = 26 * 1024 * 1024;

export class AssetError extends Error { constructor(public status: number, message: string) { super(message); } }
const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) =>
  h(req, res).catch(err => err instanceof AssetError ? res.status(err.status).json({ error: err.message }) : next(err));

const assetsRef = () => getAdminDb().collection(ASSETS_DOC.collection).doc(ASSETS_DOC.id);

export async function readAssets(): Promise<AssetMeta[]> {
  const data = (await assetsRef().get()).data()?.assets || {};
  return Object.values<AssetMeta>(data).filter(a => a && validAssetId(a.id)).sort((a, b) => a.role.localeCompare(b.role) || a.variant.localeCompare(b.variant) || a.format.localeCompare(b.format));
}

export const assetAddress = (a: Pick<AssetMeta, "id" | "version">) => appUrl(`/api/public/marketing/assets/${a.id}?v=${a.version}`);

/** The kit's `assets` list: public files only, with absolute addresses. */
export async function kitAssetList(): Promise<KitAsset[]> {
  return kitAssets(await readAssets(), assetAddress);
}

const pathFor = (a: Pick<AssetMeta, "id" | "version" | "format">) => `marketing/brand/${a.id}/${a.version}.${a.format}`;

const needStorage = () => { if (!filesConfigured()) throw new AssetError(503, "File storage isn't set up yet (FILES_BUCKET), so brand files can't be kept here."); };

// ---------- Playbook ----------

export async function readPlaybook(): Promise<Playbook> {
  const raw = (await getAdminDb().collection(PLAYBOOK_DOC.collection).doc(PLAYBOOK_DOC.id).get()).data()?.playbook;
  const sections = Array.isArray(raw?.sections) ? raw.sections : [];
  return { sections: sections.filter((s: any) => s && typeof s.id === "string").map((s: any) => ({ id: String(s.id), title: String(s.title || ""), body: String(s.body || ""), updatedAt: String(s.updatedAt || ""), updatedBy: String(s.updatedBy || "") })) };
}

async function writePlaybook(playbook: Playbook, by: string, now: string) {
  const db = getAdminDb();
  const before = await readPlaybook();
  if (before.sections.length) {
    const ref = db.collection(HISTORY_DOC.collection).doc(HISTORY_DOC.id);
    const versions = ((await ref.get()).data()?.versions || []) as { savedAt: string; savedBy: string; sections: Playbook["sections"] }[];
    await ref.set({ versions: [{ savedAt: now, savedBy: by, sections: before.sections }, ...versions].slice(0, KEEP_VERSIONS) });
  }
  await db.collection(PLAYBOOK_DOC.collection).doc(PLAYBOOK_DOC.id).set({ playbook, playbookUpdatedAt: now, playbookUpdatedBy: by }, { merge: true });
}

async function readHistory() {
  const versions = ((await getAdminDb().collection(HISTORY_DOC.collection).doc(HISTORY_DOC.id).get()).data()?.versions || []) as { savedAt: string; savedBy: string; sections: Playbook["sections"] }[];
  return versions.map(v => ({ savedAt: v.savedAt, sections: v.sections.length, titles: v.sections.map(s => s.title) }));
}

/** Reads the text files of a skill zip that the import may look at. Nothing is run or written anywhere. */
export function readSkillZip(zip: Uint8Array) {
  if (zip.length > MAX_ZIP_BYTES) throw new AssetError(413, `Skill zips can be up to ${Math.round(MAX_ZIP_BYTES / 1024)} KB.`);
  let seen = 0, declared = 0;
  const skipped: { path: string; reason: string }[] = [];
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(zip, {
      filter: f => {
        if (++seen > MAX_IMPORT_FILES * 4) throw new AssetError(400, "This zip has too many files.");
        const wanted = /(^|\/)SKILL\.md$/i.test(f.name) || /(^|\/)references\/[^/]+\.(md|markdown|txt)$/i.test(f.name);
        if (!wanted) { if (!f.name.endsWith("/")) skipped.push({ path: f.name, reason: "Only SKILL.md and references/ are read." }); return false; }
        if (f.originalSize > 100 * 1024) { skipped.push({ path: f.name, reason: "Too large." }); return false; }
        declared += f.originalSize;
        if (declared > MAX_IMPORT_CHARS * 2) throw new AssetError(413, "The text in this zip is too large.");
        return true;
      }
    });
  } catch (e: any) {
    if (e instanceof AssetError) throw e;
    throw new AssetError(400, "This file isn't a zip that can be read.");
  }
  const texts: { path: string; text: string }[] = [];
  for (const [path, bytes] of Object.entries(files)) {
    const text = isUtf8Text(bytes);
    if (text === null) { skipped.push({ path, reason: "Not UTF-8 text." }); continue; }
    texts.push({ path, text });
  }
  const mapped = mapSkillFiles(texts);
  if (typeof mapped === "string") throw new AssetError(400, mapped);
  const total = mapped.sections.reduce((n, s) => n + s.body.length, 0);
  if (total > MAX_IMPORT_CHARS) throw new AssetError(413, `The text in this skill is longer than ${Math.round(MAX_IMPORT_CHARS / 1024)} KB.`);
  return { ...mapped, skipped: [...mapped.skipped, ...skipped] };
}

// ---------- Routes (admin) ----------

/** Mounted at /api/admin/marketing, before the JSON router: uploads need a bigger body than its 40 KB limit, so each
 *  route checks sign-in and the admin first and only then reads its body. */
export function createAdminMarketingAssetsRouter() {
  const router = express.Router();
  const guard = [requireUser, requireAdmin, rateLimit({ name: "admin-marketing-assets", max: 120, windowMs: 60_000 })];
  const upload = rateLimit({ name: "admin-marketing-upload", max: 60, windowMs: 60 * 60_000 });
  const raw = express.raw({ type: () => true, limit: UPLOAD_LIMIT });
  const json = express.json({ limit: "400kb" });

  router.get("/assets", ...guard, wrap(async (_req, res) => {
    const assets = await readAssets();
    res.json({ assets: assets.map(a => ({ ...a, url: a.public ? assetAddress(a) : "" })), storage: filesConfigured() });
  }));

  // One file per slot and format: role / version / format. For "other", the version is "new" and ?label= names it.
  router.put("/assets/:role/:variant/:format", ...guard, upload, raw, wrap(async (req, res) => {
    needStorage();
    const slot = checkSlot(req.params.role, req.params.variant, req.params.format, req.query.label);
    if (slot.ok === false) throw new AssetError(400, slot.error);
    const def = ASSET_ROLES[slot.role];
    let buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) throw new AssetError(400, "No file was sent.");
    if (buf.length > def.maxMb * 1024 * 1024) throw new AssetError(413, `${def.label} files can be up to ${def.maxMb} MB.`);
    const sniffed = sniffAsset(buf);
    if (sniffed !== slot.format) throw new AssetError(400, `This file isn't really a ${slot.format.toUpperCase()}${sniffed ? ` (it looks like a ${sniffed.toUpperCase()})` : ""}. Check the file and try again.`);
    if (slot.format === "svg") {
      try { buf = Buffer.from(sanitizeSvg(buf.toString("utf8")), "utf8"); }
      catch (e: any) { if (e instanceof SvgRefused) throw new AssetError(400, e.message); throw e; }
    }
    const size = slot.format === "png" ? pngSize(buf) : null;
    const id = assetId(slot.role, slot.variant, slot.format);
    const all = await readAssets();
    const existing = all.find(a => a.id === id);
    if (!existing && slot.role === "other" && all.filter(a => a.role === "other").length >= MAX_OTHER_ASSETS) throw new AssetError(400, `Up to ${MAX_OTHER_ASSETS} other files. Remove one first.`);
    const flag = String(req.query.public ?? "");
    const isPublic = flag === "1" || flag === "true" ? true : flag === "0" || flag === "false" ? false : existing ? existing.public : def.public;
    const meta: AssetMeta = {
      id, role: slot.role, variant: slot.variant, label: slot.label || existing?.label || "", format: slot.format, mime: FORMAT_MIME[slot.format], size: buf.length,
      version: Date.now().toString(36), public: isPublic, ...(size || {}), uploadedAt: new Date().toISOString(), uploadedBy: req.user!.email || ""
    };
    await fileBucket().file(pathFor(meta)).save(buf, { contentType: meta.mime, resumable: false, metadata: { cacheControl: "private, max-age=0" } });
    await assetsRef().set({ assets: { [id]: meta } }, { merge: true });
    if (existing) await fileBucket().file(pathFor(existing)).delete({ ignoreNotFound: true }).catch(() => undefined);
    res.status(201).json({ asset: { ...meta, url: meta.public ? assetAddress(meta) : "" } });
  }));

  router.patch("/assets/:id", ...guard, json, wrap(async (req, res) => {
    if (!validAssetId(req.params.id)) throw new AssetError(404, "File not found.");
    const a = (await readAssets()).find(x => x.id === req.params.id);
    if (!a) throw new AssetError(404, "File not found.");
    if (typeof req.body?.public !== "boolean") throw new AssetError(400, "Say whether the file is public.");
    const next = { ...a, public: req.body.public };
    await assetsRef().set({ assets: { [a.id]: next } }, { merge: true });
    res.json({ asset: { ...next, url: next.public ? assetAddress(next) : "" } });
  }));

  router.delete("/assets/:id", ...guard, wrap(async (req, res) => {
    if (!validAssetId(req.params.id)) throw new AssetError(404, "File not found.");
    const a = (await readAssets()).find(x => x.id === req.params.id);
    if (!a) return res.json({ ok: true });
    await assetsRef().update(new FieldPath("assets", a.id), FieldValue.delete());
    if (filesConfigured()) await fileBucket().file(pathFor(a)).delete({ ignoreNotFound: true }).catch(() => undefined);
    res.json({ ok: true });
  }));

  // Any file, for the admin (including ones that aren't public).
  router.get("/assets/:id/file", ...guard, wrap(async (req, res) => {
    if (!validAssetId(req.params.id)) throw new AssetError(404, "File not found.");
    const a = (await readAssets()).find(x => x.id === req.params.id);
    if (!a) throw new AssetError(404, "File not found.");
    await sendAsset(a, res, { download: req.query.download === "1", long: false });
  }));

  // ----- Playbook -----
  router.get("/playbook", ...guard, wrap(async (_req, res) => {
    const playbook = await readPlaybook();
    res.json({ playbook, history: await readHistory(), tokens: playbookTokens(playbook) });
  }));

  router.put("/playbook", ...guard, json, wrap(async (req, res) => {
    const now = new Date().toISOString();
    const by = req.user!.email || "";
    const next = cleanPlaybook(req.body, by, now, await readPlaybook());
    if (typeof next === "string") throw new AssetError(400, next);
    await writePlaybook(next, by, now);
    res.json({ playbook: next, history: await readHistory(), tokens: playbookTokens(next) });
  }));

  // Reads a skill zip and shows what it would become. Saves nothing: the admin confirms with PUT /playbook.
  router.post("/playbook/import", ...guard, upload, raw, wrap(async (req, res) => {
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) throw new AssetError(400, "No file was sent.");
    res.json({ preview: readSkillZip(new Uint8Array(buf.buffer, buf.byteOffset, buf.length)) });
  }));

  router.post("/playbook/restore", ...guard, json, wrap(async (req, res) => {
    const i = Math.round(Number(req.body?.index));
    const versions = ((await getAdminDb().collection(HISTORY_DOC.collection).doc(HISTORY_DOC.id).get()).data()?.versions || []) as { sections: Playbook["sections"] }[];
    if (!Number.isInteger(i) || i < 0 || i >= versions.length) throw new AssetError(404, "That version isn't there any more.");
    const now = new Date().toISOString();
    const by = req.user!.email || "";
    const next = cleanPlaybook({ sections: versions[i].sections }, by, now, await readPlaybook());
    if (typeof next === "string") throw new AssetError(400, next);
    await writePlaybook(next, by, now);
    res.json({ playbook: next, history: await readHistory(), tokens: playbookTokens(next) });
  }));

  return router;
}

/** GET /api/admin/marketing/skill.zip, added to the marketing router with the live kit. */
export function skillZip(kit: BrandKit, playbook: Playbook) {
  const files: Record<string, Uint8Array> = {};
  for (const f of buildSkillFiles(kit, playbook)) files[f.path] = strToU8(f.text);
  return { name: `${skillSlug(kit)}.zip`, data: Buffer.from(zipSync(files, { level: 6 })), files: Object.keys(files).map(p => ({ path: p, text: strFromU8(files[p]) })) };
}

// ---------- Public brand assets ----------

async function sendAsset(a: AssetMeta, res: Response, opts: { download?: boolean; long: boolean }) {
  needStorage();
  const file = fileBucket().file(pathFor(a));
  const [exists] = await file.exists();
  if (!exists) throw new AssetError(404, "File not found.");
  res.setHeader("Content-Type", a.mime);
  res.setHeader("Content-Length", String(a.size));
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", opts.long ? "public, max-age=31536000, immutable" : "private, max-age=60");
  // Files are shown as they are, never run as a page (an SVG can't run anything here).
  res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'");
  res.setHeader("Content-Disposition", `${opts.download ? "attachment" : "inline"}; filename="${a.id.replace(/__/g, "-")}.${a.format}"`);
  await new Promise<void>((resolve, reject) => file.createReadStream().on("error", reject).on("end", resolve).pipe(res));
}

/** GET /api/public/marketing/assets/:id: public brand assets only, IP rate limited. Anything else is "not found". */
export function createPublicMarketingAssetsRouter() {
  const router = express.Router();
  router.use(rateLimit({ name: "public-marketing-assets", max: 300, windowMs: 60_000, key: req => req.ip || "anon" }));
  router.get("/assets/:id", wrap(async (req, res) => {
    if (!validAssetId(req.params.id)) throw new AssetError(404, "File not found.");
    const a = (await readAssets()).find(x => x.id === req.params.id);
    if (!a || !a.public) throw new AssetError(404, "File not found.");
    await sendAsset(a, res, { long: req.query.v === a.version });
  }));
  return router;
}

export type { AssetFormat };

import crypto from "crypto";
import express, { type Response } from "express";
import { getStorage } from "firebase-admin/storage";
import { getAdminApp, getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";

// Receipts and other files, kept in a Cloud Storage bucket (FILES_BUCKET) rather than inside the
// workspace document, which has a 1 MB limit. Records live in the server-only `files` collection.
// Owners read their files here; clients see a receipt only through a document it's attached to
// (public document link or client portal), via sendDocumentFile.

const FILES = "files";
const MAX_BYTES = 8 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf"
};

interface FileRecord {
  uid: string;
  name: string;
  type: string;
  size: number;
  path: string;
  createdAt: string;
  sha256?: string;
  /** Files an assistant uploaded start "unattached" and are removed after UNATTACHED_DAYS unless attached. Files from the app have no status. */
  status?: "unattached" | "attached";
  via?: string;
  attachedTo?: { kind: string; id: string }[];
}

export class FileError extends Error { constructor(public status: number, message: string) { super(message); } }
export const UNATTACHED_DAYS = 14;
const MAX_UNATTACHED = 50;

export const filesConfigured = () => Boolean(process.env.FILES_BUCKET);
const bucket = () => getStorage(getAdminApp()).bucket(process.env.FILES_BUCKET!);
/** The same bucket, for server features that keep their own files under their own folder (e.g. marketing/brand/). */
export const fileBucket = bucket;

function cleanName(name: unknown, ext: string) {
  const base = String(name || "").replace(/[\\/\0\r\n"]/g, "").trim().slice(0, 120);
  return base || `receipt.${ext}`;
}

async function streamFile(file: FileRecord, res: Response, download = false) {
  const [buf] = await bucket().file(file.path).download();
  res.setHeader("Content-Type", file.type);
  res.setHeader("Content-Length", String(buf.length));
  res.setHeader("Content-Disposition", `${download ? "attachment" : "inline"}; filename="${encodeURIComponent(file.name)}"`);
  res.setHeader("Cache-Control", "private, max-age=300");
  // Files are shown as-is, never run as a page.
  res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
  res.end(buf);
}

/**
 * Sends a file attached to one of a consultant's documents (a receipt on a reimbursable line).
 * `flatDoc` is the document's flat copy, already checked by the caller to be visible to the requester.
 */
export async function sendDocumentFile(flatDoc: any, fileId: string, res: Response) {
  const attached = (flatDoc?.items || []).some((it: any) => it?.receiptFileId === fileId);
  if (!attached || !/^[A-Za-z0-9_-]{10,64}$/.test(fileId)) return res.status(404).json({ error: "File not found." });
  if (!filesConfigured()) return res.status(503).json({ error: "File storage isn't set up yet." });
  const snap = await getAdminDb().collection(FILES).doc(fileId).get();
  const file = snap.data() as FileRecord | undefined;
  if (!file || file.uid !== flatDoc.consultantId) return res.status(404).json({ error: "File not found." });
  await streamFile(file, res);
}

/** What an upload may be: same types and size for the app and for assistants. */
export function parseUpload(name: unknown, type: unknown, base64: unknown): { ext: string; buf: Buffer; name: string; type: string } {
  const ext = TYPES[String(type)];
  const b64 = typeof base64 === "string" ? base64 : "";
  if (!ext || !/^[A-Za-z0-9+/=]+$/.test(b64)) throw new FileError(400, "Upload a photo (JPG, PNG, WebP, HEIC) or a PDF.");
  const buf = Buffer.from(b64, "base64");
  if (buf.length === 0 || buf.length > MAX_BYTES) throw new FileError(413, "Files can be up to 8 MB.");
  return { ext, buf, name: cleanName(name, ext), type: String(type) };
}

const sha256 = (buf: Buffer) => crypto.createHash("sha256").update(buf).digest("hex");

/** Saves a file for a person. Assistants' files start "unattached" and are removed after UNATTACHED_DAYS unless attached to a record. */
export async function storeFile(uid: string, up: { ext: string; buf: Buffer; name: string; type: string }, opts: { via?: string } = {}) {
  if (!filesConfigured()) throw new FileError(503, "File storage isn't set up yet, so the receipt stays saved on this device only.");
  const db = getAdminDb();
  const hash = sha256(up.buf);
  if (opts.via) {
    // The same file again returns the one already stored (equality-only query: no index needed).
    const same = await db.collection(FILES).where("uid", "==", uid).where("sha256", "==", hash).limit(1).get();
    if (!same.empty) { const r = same.docs[0].data() as FileRecord; return { id: same.docs[0].id, name: r.name, type: r.type, size: r.size, status: r.status || "attached", duplicate: true }; }
    const waiting = await db.collection(FILES).where("uid", "==", uid).where("status", "==", "unattached").count().get();
    if (waiting.data().count >= MAX_UNATTACHED) throw new FileError(429, `There are already ${MAX_UNATTACHED} files waiting to be attached. Attach or wait for them to clear (they are removed after ${UNATTACHED_DAYS} days).`);
  }
  const id = crypto.randomBytes(16).toString("base64url");
  const record: FileRecord = {
    uid, name: up.name, type: up.type, size: up.buf.length, path: `receipts/${uid}/${id}.${up.ext}`, createdAt: new Date().toISOString(), sha256: hash,
    ...(opts.via ? { status: "unattached" as const, via: opts.via } : {})
  };
  await bucket().file(record.path).save(up.buf, { contentType: up.type, resumable: false, metadata: { cacheControl: "private, max-age=0" } });
  await db.collection(FILES).doc(id).set(record);
  return { id, name: record.name, type: record.type, size: record.size, status: record.status || "attached", duplicate: false };
}

/** One of this person's own files, or null. */
export async function ownFile(uid: string, id: unknown): Promise<(FileRecord & { id: string }) | null> {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{10,64}$/.test(id)) return null;
  const snap = await getAdminDb().collection(FILES).doc(id).get();
  const f = snap.data() as FileRecord | undefined;
  return f && f.uid === uid ? { ...f, id } : null;
}

/** Records that a file is now on a record (so it is kept). Safe to repeat. */
export async function markAttached(uid: string, id: string, to: { kind: string; id: string }) {
  const f = await ownFile(uid, id);
  if (!f) return;
  const attachedTo = [...(f.attachedTo || []).filter(x => !(x.kind === to.kind && x.id === to.id)), to].slice(-20);
  await getAdminDb().collection(FILES).doc(id).update({ status: "attached", attachedTo });
}

/** Daily: removes files an assistant uploaded that were never attached. */
export async function purgeUnattachedFiles(now = Date.now()): Promise<{ unattachedFilesRemoved: number }> {
  if (!filesConfigured()) return { unattachedFilesRemoved: 0 };
  const cutoff = new Date(now - UNATTACHED_DAYS * 86_400_000).toISOString();
  const snap = await getAdminDb().collection(FILES).where("status", "==", "unattached").limit(500).get();
  let removed = 0;
  for (const d of snap.docs) {
    const f = d.data() as FileRecord;
    if (f.createdAt >= cutoff) continue;
    await bucket().file(f.path).delete({ ignoreNotFound: true }).catch(() => {});
    await d.ref.delete();
    removed++;
  }
  return { unattachedFilesRemoved: removed };
}

/** POST /api/files (upload), GET /api/files/:id (owner download). */
export function createFilesRouter() {
  const router = express.Router();
  router.use(requireUser);

  router.post("/", rateLimit({ name: "files-upload", max: 120, windowMs: 60 * 60_000 }), async (req: AuthedRequest, res, next) => {
    try {
      const { name, type, dataUrl } = req.body || {};
      const match = typeof dataUrl === "string" ? dataUrl.match(/^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)$/i) : null;
      if (!match || match[1].toLowerCase() !== type) throw new FileError(400, "Upload a photo (JPG, PNG, WebP, HEIC) or a PDF.");
      const saved = await storeFile(req.user!.uid, parseUpload(name, type, match[2]));
      res.json({ id: saved.id, name: saved.name, type: saved.type, size: saved.size });
    } catch (err) {
      if (err instanceof FileError) return res.status(err.status).json({ error: err.message });
      next(err);
    }
  });

  router.get("/:id", rateLimit({ name: "files-read", max: 600, windowMs: 60 * 60_000 }), async (req: AuthedRequest, res, next) => {
    try {
      if (!/^[A-Za-z0-9_-]{10,64}$/.test(req.params.id)) return res.status(404).json({ error: "File not found." });
      const snap = await getAdminDb().collection(FILES).doc(req.params.id).get();
      const file = snap.data() as FileRecord | undefined;
      if (!file || file.uid !== req.user!.uid) return res.status(404).json({ error: "File not found." });
      if (!filesConfigured()) return res.status(503).json({ error: "File storage isn't set up yet." });
      await streamFile(file, res, req.query.download === "1");
    } catch (err) {
      next(err);
    }
  });

  return router;
}

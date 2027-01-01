import { stampCreatedVia } from "../src/lib/createdVia";
import type { CreatedVia } from "../src/types";
import express from "express";
import { getAdminDb, requireUser, rateLimit, sha256, type AuthedRequest } from "./security";
import { readWorkspace, updateWorkspace, WorkspaceMissing } from "./workspace";
import { planChange, briefDiffs, CHANGE_KINDS, KIND_LABEL, type ChangeKind, type Plan } from "../src/lib/pendingChanges";
import { cleanLocks } from "../src/lib/periodLocks";
import { ownFile, markAttached } from "./files";

// Pending changes and the audit log (docs/MCP_BOOKKEEPING.md). Server-only collections:
//   pending_changes/{uid}_{hash of the idempotency key}  what an assistant asked for, with before/after
//   audit_log/{auto id}                                   who changed what, when, before and after
// An assistant only ever creates a pending change. It is written to the books when a person approves it in the
// app, or when a personal key with bookkeeping access confirms it. Both go through approveChange below.

const PENDING = "pending_changes";
const AUDIT = "audit_log";
const EXPIRES_DAYS = 14;

export type Actor = { kind: "user" | "key" | "oauth"; id: string; name: string };

export class ChangeError extends Error {
  constructor(public status: number, message: string, public problems: string[] = []) { super(message); }
}

export const actorOf = (key: { id: string; name: string }): Actor => ({ kind: key.id.startsWith("grant:") ? "oauth" : "key", id: key.id.slice(0, 20), name: key.name });

export interface PendingChange {
  uid: string; kind: ChangeKind; args: Record<string, unknown>; summary: string; reason: string;
  diffs: ReturnType<typeof briefDiffs>; effects: Plan["effects"]; warnings?: string[]; duplicateOf?: string; dupKey?: string;
  status: "pending" | "approving" | "approved" | "rejected" | "expired" | "failed";
  createdBy: Actor; createdAt: string; expiresAt: string; idempotencyKey: string;
  decidedAt?: string; decidedBy?: Actor; failure?: string;
}

const view = (id: string, c: PendingChange) => ({
  id, kind: c.kind, label: KIND_LABEL[c.kind], summary: c.summary, reason: c.reason, status: c.status, createdBy: c.createdBy, createdAt: c.createdAt,
  expiresAt: c.expiresAt, decidedAt: c.decidedAt || null, decidedBy: c.decidedBy || null, failure: c.failure || null, effects: c.effects, changes: c.diffs, warnings: c.warnings || [], duplicateOf: c.duplicateOf || null,
  file: (c.args as any)?.file ? { id: String((c.args as any).file.id), name: String((c.args as any).file.name), type: String((c.args as any).file.type), size: Number((c.args as any).file.size) || 0 } : null,
  ...(c.kind === "service_add" ? { services: (Array.isArray((c.args as any).services) ? (c.args as any).services : []).slice(0, 50) } : {})
});

export async function audit(uid: string, actor: Actor, entry: { action: string; pendingChangeId?: string; summary: string; diffs?: ReturnType<typeof briefDiffs>; via?: Actor }) {
  await getAdminDb().collection(AUDIT).add({
    uid, at: new Date().toISOString(), actor, ...entry, diffs: (entry.diffs || []).slice(0, 50)
  });
}

/** Works the change out on a copy of the books and keeps it as pending. A retry with the same idempotencyKey returns the same change. */
/** For changes that carry a file: looks the file up (it must be this person's own) and passes its details to the plan. A `file` sent by the caller is never trusted. */
async function withFile(uid: string, kind: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { file: _ignored, ...rest } = args || {};
  const fileId = kind === "attach_file" ? rest.fileId : kind === "payment_record" || kind === "expense_add" ? rest.receiptFileId : undefined;
  if (!fileId) {
    if (kind === "attach_file") throw new ChangeError(400, "fileId is required (the id returned by upload_file).");
    return rest;
  }
  const f = await ownFile(uid, fileId);
  if (!f) throw new ChangeError(404, "That file was not found. Make it with upload_file first.");
  return { ...rest, file: { id: f.id, name: f.name, type: f.type, size: f.size } };
}

/** Once approved, the file is kept (not removed with the unattached ones). */
async function keepFile(uid: string, kind: string, args: Record<string, unknown>, changeId = "") {
  const f = args.file as { id?: string } | undefined;
  if (!f?.id) return;
  const to = kind === "attach_file" ? { kind: String(args.targetKind), id: String(args.targetId) } : kind === "expense_add" ? { kind: "expense", id: `exp-${changeId.slice(0, 12)}` } : { kind: "payment", id: String(args.documentId) };
  await markAttached(uid, f.id, to).catch(() => {});
}

export async function proposeChange(uid: string, actor: Actor, input: { kind: string; args: Record<string, unknown>; idempotencyKey: string; reason?: string }) {
  if (!CHANGE_KINDS.includes(input.kind as ChangeKind)) throw new ChangeError(400, "That kind of change is not supported.");
  const key = String(input.idempotencyKey || "").trim();
  if (key.length < 8 || key.length > 100) throw new ChangeError(400, "idempotencyKey is required (8 to 100 characters). Use the same key if you retry.");
  const id = `${uid}_${sha256(key).slice(0, 24)}`;
  const ref = getAdminDb().collection(PENDING).doc(id);
  const prev = await ref.get();
  if (prev.exists) {
    const c = prev.data() as PendingChange;
    if (c.uid !== uid) throw new ChangeError(409, "That idempotencyKey is already used.");
    return { ...view(id, c), duplicate: true };
  }
  const ws = await readWorkspace(uid);
  if (!ws) throw new WorkspaceMissing();
  const kind = input.kind as ChangeKind;
  const args = await withFile(uid, kind, input.args);
  const plan = planChange(ws.data, kind, { ...args, changeId: sha256(key).slice(0, 12) }, cleanLocks(ws.data.periodLocks));
  if (!plan.ok) throw new ChangeError(400, plan.error || "That change can't be made.", plan.problems);
  // The same money tool twice in the waiting list: refused unless the owner has said it is not a duplicate.
  const dupKey = ["payment_record", "bill_payment", "transfer", "owner_entry"].includes(kind) ? `${kind}|${String(input.args.documentId ?? input.args.billId ?? (input.args.fromAccountId ? `${input.args.fromAccountId}>${input.args.toAccountId}` : kind === "owner_entry" ? `${input.args.type ?? input.args.kind}@${input.args.accountId ?? ""}` : ""))}|${Math.round(Number(input.args.amount) * 100)}` : undefined;
  if (dupKey && input.args.confirmDuplicate !== true) {
    const waiting = await getAdminDb().collection(PENDING).where("uid", "==", uid).where("dupKey", "==", dupKey).get();
    const other = waiting.docs.find(d => d.id !== id && (d.data() as PendingChange).status === "pending");
    if (other) throw new ChangeError(409, `This looks like a duplicate of a change already waiting for approval: ${(other.data() as PendingChange).summary}. If the owner says it is not, send it again with confirmDuplicate: true.`);
  }
  const now = new Date();
  const record: PendingChange = {
    uid, kind, args: JSON.parse(JSON.stringify(args)), summary: plan.summary, reason: String(input.reason || "").slice(0, 500),
    diffs: briefDiffs(plan.diffs), effects: plan.effects, warnings: plan.warnings || [], ...(plan.duplicateOf ? { duplicateOf: plan.duplicateOf } : {}), ...(dupKey ? { dupKey } : {}), status: "pending", createdBy: actor, createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + EXPIRES_DAYS * 86400000).toISOString(), idempotencyKey: key
  };
  await ref.create(record).catch(async err => {
    // Two retries at once: the second one returns the first.
    const again = await ref.get();
    if (again.exists) return;
    throw err;
  });
  const saved = (await ref.get()).data() as PendingChange;
  await audit(uid, actor, { action: "proposed", pendingChangeId: id, summary: `Asked to: ${saved.summary}` });
  return { ...view(id, saved), duplicate: false };
}

async function loadOwn(uid: string, id: string) {
  const ref = getAdminDb().collection(PENDING).doc(id);
  const snap = await ref.get();
  const c = snap.data() as PendingChange | undefined;
  if (!c || c.uid !== uid) throw new ChangeError(404, "That change was not found.");
  return { ref, c };
}

/** Works the change out again on the live books and writes it. Refuses if the books moved or the period is locked. */
/** Only for an item list: which rows the owner kept and any price, name, unit or note they changed in the approve table. */
function cleanSelection(raw: unknown) {
  if (!Array.isArray(raw)) return undefined;
  const t = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : undefined;
  return raw.slice(0, 50).map((x: any) => ({
    index: Number(x?.index) | 0, name: t(x?.name, 120), category: t(x?.category, 80), unit: t(x?.unit, 40), description: t(x?.description, 1000),
    rate: typeof x?.rate === "number" && Number.isFinite(x.rate) ? x.rate : undefined
  }));
}

export async function approveChange(uid: string, id: string, by: Actor, selection?: unknown, acknowledge2025?: boolean) {
  const { ref, c } = await loadOwn(uid, id);
  if (c.status === "approved") return { ...view(id, c), alreadyDone: true };
  if (c.status !== "pending") throw new ChangeError(409, `This change is ${c.status} and can't be approved.`);
  if (c.warnings?.includes("before_2026") && acknowledge2025 !== true) throw new ChangeError(400, "This date is in 2025, which you've filed with FRCS. Tick the box to approve it anyway.");
  if (new Date(c.expiresAt).getTime() < Date.now()) { await ref.update({ status: "expired" }); throw new ChangeError(409, "This change has expired. Ask for it again."); }
  // Claim it so a double press can't write it twice.
  const claimed = await getAdminDb().runTransaction(async tx => {
    const s = (await tx.get(ref)).data() as PendingChange;
    if (s.status !== "pending") return false;
    tx.update(ref, { status: "approving" });
    return true;
  });
  if (!claimed) throw new ChangeError(409, "This change is already being approved.");
  try {
    const picked = c.kind === "service_add" ? cleanSelection(selection) : undefined;
    const live = await withFile(uid, c.kind, c.args);
    const applied = await updateWorkspace<Plan>(uid, (_raw, data) => {
      const plan = planChange(data, c.kind, { ...live, ...(picked ? { selection: picked } : {}), changeId: sha256(c.idempotencyKey).slice(0, 12) }, cleanLocks(data.periodLocks));
      if (!plan.ok || !plan.data) throw new ChangeError(409, plan.error || "The books have changed since this was asked for.", plan.problems);
      // Every record this change creates carries who asked for it and who approved it.
      const via: CreatedVia = { kind: c.createdBy.kind, name: c.createdBy.name, pendingChangeId: id, approvedBy: by.kind === "user" ? "you" : by.name, approvedAt: new Date().toISOString() };
      const stamped = stampCreatedVia(data, plan.data, via);
      const set: Record<string, unknown> = {};
      const changedLists = new Set(plan.diffs.map(d => d.list));
      for (const list of changedLists) set[list] = (stamped as any)[list];
      const newIds = new Set(plan.diffs.filter(d => d.list === "documents" && d.after).map(d => (d.after as any)?.id));
      const newDocuments = ((stamped as any).documents || []).filter((d: any) => newIds.has(d.id));
      return { set, newDocuments, result: plan };
    });
    await keepFile(uid, c.kind, live, sha256(c.idempotencyKey).slice(0, 12));
    const now = new Date().toISOString();
    await ref.update({ status: "approved", decidedAt: now, decidedBy: by });
    await audit(uid, by, { action: "approved", pendingChangeId: id, summary: c.summary, diffs: briefDiffs(applied.diffs), via: c.createdBy });
    return view(id, { ...c, status: "approved", decidedAt: now, decidedBy: by });
  } catch (err: any) {
    const failure = err instanceof ChangeError ? err.message : "It could not be saved.";
    await ref.update({ status: "failed", failure, decidedAt: new Date().toISOString(), decidedBy: by }).catch(() => {});
    if (err instanceof ChangeError) throw err;
    throw err;
  }
}

export async function rejectChange(uid: string, id: string, by: Actor) {
  const { ref, c } = await loadOwn(uid, id);
  if (c.status === "rejected") return view(id, c);
  if (c.status !== "pending") throw new ChangeError(409, `This change is ${c.status} and can't be rejected.`);
  const now = new Date().toISOString();
  await ref.update({ status: "rejected", decidedAt: now, decidedBy: by });
  await audit(uid, by, { action: "rejected", pendingChangeId: id, summary: c.summary, via: c.createdBy });
  return view(id, { ...c, status: "rejected", decidedAt: now, decidedBy: by });
}

export async function listChanges(uid: string, status?: string) {
  const snap = await getAdminDb().collection(PENDING).where("uid", "==", uid).get();
  const now = Date.now();
  return snap.docs
    .map(d => ({ id: d.id, c: d.data() as PendingChange }))
    .map(({ id, c }) => ({ id, c: c.status === "pending" && new Date(c.expiresAt).getTime() < now ? { ...c, status: "expired" as const } : c }))
    .filter(({ c }) => !status || c.status === status)
    .sort((a, b) => b.c.createdAt.localeCompare(a.c.createdAt)).slice(0, 100)
    .map(({ id, c }) => view(id, c));
}

export async function getChange(uid: string, id: string) {
  const { c } = await loadOwn(uid, id);
  return view(id, c);
}

/** The history of who changed what, newest first. Read-only. */
export async function listAudit(uid: string, limit = 50) {
  const snap = await getAdminDb().collection(AUDIT).where("uid", "==", uid).get();
  return snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, Math.min(Math.max(limit, 1), 200))
    .map(e => ({ id: e.id, at: e.at, action: e.action, summary: e.summary, actor: e.actor, via: e.via || null, pendingChangeId: e.pendingChangeId || null, changes: (e.diffs || []).map((d: any) => ({ list: d.list, label: d.label, before: d.before, after: d.after })) }));
}

export async function recordLockChange(uid: string, by: Actor, locks: Record<string, string>) {
  await audit(uid, by, { action: "locks", summary: Object.keys(locks).length ? `Periods locked: ${Object.entries(locks).map(([k, v]) => `${k === "*" ? "all businesses" : k} through ${v}`).join(", ")}` : "All period locks removed" });
}

/** Lists the browser rules protect once a period is locked, and the ones only the app and server hold to it. */
export const LOCK_ENFORCED_BY_RULES = ["transactions", "expenses", "documents"];
export const LOCK_APP_AND_SERVER_ONLY = [
  "payRuns", "payrollPayments (head)", "ptRemittances (head)", "vatFilings (head)", "contractors (head)", "employees (head)", "bankAccounts (head)",
  "recurringInvoices (head)", "suppliers", "activityLogs"
];

/**
 * Before a lock goes live, the three protected lists must be one document per record. Workspaces saved by older builds
 * may still hold them as arrays in the head, which the rules can't check. Saving them once moves them.
 */
export async function prepareForLocks(uid: string) {
  const moved = await updateWorkspace<string[]>(uid, (raw, data) => {
    const legacy = LOCK_ENFORCED_BY_RULES.filter(l => Array.isArray(raw[l]));
    return { set: Object.fromEntries(legacy.map(l => [l, (data as any)[l]])), result: legacy };
  });
  return { moved, enforcedByRules: LOCK_ENFORCED_BY_RULES, appAndServerOnly: LOCK_APP_AND_SERVER_ONLY };
}

export function createPendingChangesRouter() {
  const router = express.Router();
  router.use(requireUser, rateLimit({ name: "pending-changes", max: 120, windowMs: 60_000 }));
  const fail = (res: express.Response, err: any, next: express.NextFunction) => {
    if (err instanceof ChangeError) return res.status(err.status).json({ error: err.message, problems: err.problems });
    if (err instanceof WorkspaceMissing) return res.status(404).json({ error: err.message });
    next(err);
  };
  const me = (req: AuthedRequest): Actor => ({ kind: "user", id: req.user!.uid.slice(0, 8), name: "You" });
  router.get("/", async (req: AuthedRequest, res, next) => { try { res.json({ changes: await listChanges(req.user!.uid, typeof req.query.status === "string" ? req.query.status : undefined) }); } catch (e) { fail(res, e, next); } });
  router.get("/audit", async (req: AuthedRequest, res, next) => { try { res.json({ entries: await listAudit(req.user!.uid, Number(req.query.limit) || 50) }); } catch (e) { fail(res, e, next); } });
  router.post("/:id/approve", async (req: AuthedRequest, res, next) => { try { res.json(await approveChange(req.user!.uid, String(req.params.id), me(req), req.body?.selection, req.body?.acknowledge2025 === true)); } catch (e) { fail(res, e, next); } });
  router.post("/:id/reject", async (req: AuthedRequest, res, next) => { try { res.json(await rejectChange(req.user!.uid, String(req.params.id), me(req))); } catch (e) { fail(res, e, next); } });
  router.post("/locks/prepare", async (req: AuthedRequest, res, next) => { try { res.json(await prepareForLocks(req.user!.uid)); } catch (e) { fail(res, e, next); } });
  router.post("/locks/note", async (req: AuthedRequest, res, next) => { try { await recordLockChange(req.user!.uid, me(req), cleanLocks(req.body?.locks)); res.json({ ok: true }); } catch (e) { fail(res, e, next); } });
  return router;
}

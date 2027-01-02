import crypto from "crypto";
import { getAdminDb } from "./security";

// Embed keys: the identifier a paid account puts in its website snippet (data-key). One active key per business,
// server-only collection `embed_keys` (the key is the document id; uid and businessId say whose it is). A key is
// public by nature (it sits in the website's HTML), so it proves which account an embed belongs to; it is never a
// secret. What protects the account is the plan check on every request, the list of websites, and rotating or
// revoking the key. Revoking deletes the document.

export const KEYS = "embed_keys";
export const KEY_RE = /^emb_[A-Za-z0-9_-]{24}$/;

export const cleanKey = (key: unknown) => typeof key === "string" && KEY_RE.test(key) ? key : "";

/** The business's active key, if it has one. */
export async function keyOf(uid: string, businessId: string): Promise<string | null> {
  const snap = await getAdminDb().collection(KEYS).where("uid", "==", uid).where("businessId", "==", businessId).limit(1).get();
  return snap.docs[0]?.id ?? null;
}

/** Whether a key exists and belongs to exactly this owner and business. */
export async function keyBelongsTo(key: string, uid: string, businessId: string): Promise<boolean> {
  if (!cleanKey(key)) return false;
  const d = (await getAdminDb().collection(KEYS).doc(key).get()).data();
  return !!d && d.uid === uid && d.businessId === businessId;
}

/** A new key for the business; any earlier one stops working in the same step. */
export async function rotateKey(uid: string, businessId: string): Promise<string> {
  const db = getAdminDb();
  const old = await db.collection(KEYS).where("uid", "==", uid).where("businessId", "==", businessId).limit(10).get();
  const key = `emb_${crypto.randomBytes(18).toString("base64url")}`;
  const batch = db.batch();
  old.docs.forEach(d => batch.delete(d.ref));
  batch.set(db.collection(KEYS).doc(key), { uid, businessId, createdAt: new Date().toISOString() });
  await batch.commit();
  return key;
}

export async function revokeKey(uid: string, businessId: string) {
  const db = getAdminDb();
  const old = await db.collection(KEYS).where("uid", "==", uid).where("businessId", "==", businessId).limit(10).get();
  const batch = db.batch();
  old.docs.forEach(d => batch.delete(d.ref));
  await batch.commit();
  return old.size;
}

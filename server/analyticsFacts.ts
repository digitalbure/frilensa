import { FieldPath, FieldValue, type Query } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getAdminApp, getAdminDb } from "./security";
import { ORDER_FIELD } from "../src/lib/workspaceRecords";
import {
  ACTIVE_DAYS_KEPT, addDays, blankFacts, fijiDate, mergeRollups, rollupDay, withActiveDays, withMilestones,
  type DayRollup, type UserFacts
} from "../src/lib/analyticsEngine";

// What Admin → Analytics reads instead of scanning every record each time:
// - analytics_users/{uid}: one small row per person (see UserFacts): when they signed up and through which
//   campaign, when they were last seen, the days they were active, and the first time they reached each
//   milestone. Usage events keep last seen current; the daily job fills in the rest. Removed with the account.
// - analytics_daily/{date}: one row per day with people active and screens, actions, devices and versions added up.
// Both are server-only (no rule lets the browser read them) and hold names and counts, never typed content.

export const ACTIVITY = "app_activity";
export const FACTS = "analytics_users";
export const DAILY = "analytics_daily";
const ACCESS = "account_access";
const PAGE = 500;
const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Pages through a query by document id, so a day with many people never loads at once. */
async function* pages(q: Query, rangeField?: string): AsyncGenerator<FirebaseFirestore.QueryDocumentSnapshot[]> {
  let last: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    // A query with a range on one field has to be ordered by that field first.
    let page = (rangeField ? q.orderBy(rangeField).orderBy(FieldPath.documentId()) : q.orderBy(FieldPath.documentId())).limit(PAGE);
    if (last) page = page.startAfter(last);
    const snap = await page.get();
    if (snap.empty) return;
    yield snap.docs;
    last = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE) return;
  }
}

export interface Account { uid: string; email: string; created: string; lastSignIn: string; verified: boolean; provider: string; disabled: boolean }

export async function allAccounts(max = 20000): Promise<Account[]> {
  const out: Account[] = [];
  let token: string | undefined;
  do {
    const page = await getAuth(getAdminApp()).listUsers(1000, token);
    for (const u of page.users) out.push({
      uid: u.uid, email: u.email || "",
      created: u.metadata.creationTime ? new Date(u.metadata.creationTime).toISOString() : "",
      lastSignIn: u.metadata.lastSignInTime ? new Date(u.metadata.lastSignInTime).toISOString() : "",
      verified: !!u.emailVerified, provider: u.providerData[0]?.providerId || "password", disabled: !!u.disabled
    });
    token = page.pageToken;
  } while (token && out.length < max);
  return out;
}

/** A stored row, with anything missing filled in. */
export function factsFrom(uid: string, data: Record<string, any> | undefined): UserFacts {
  const f = { ...blankFacts(uid), ...(data || {}), uid } as UserFacts;
  f.activeDates = Array.isArray(f.activeDates) ? [...new Set(f.activeDates.map(String))].sort().slice(-ACTIVE_DAYS_KEPT) : [];
  f.firstSeen = f.firstSeen || f.activeDates[0] || "";
  f.lastSeen = f.lastSeen || f.activeDates[f.activeDates.length - 1] || "";
  return f;
}

async function readFacts(uids: string[]): Promise<Map<string, UserFacts>> {
  const db = getAdminDb();
  const out = new Map<string, UserFacts>();
  for (const part of chunks([...new Set(uids)], 300)) {
    const snaps = await db.getAll(...part.map(u => db.collection(FACTS).doc(u)));
    snaps.forEach(s => out.set(s.id, factsFrom(s.id, s.exists ? s.data() : undefined)));
  }
  return out;
}

async function writeFacts(rows: UserFacts[]) {
  const db = getAdminDb();
  for (const part of chunks(rows, 400)) {
    const batch = db.batch();
    part.forEach(r => batch.set(db.collection(FACTS).doc(r.uid), { ...r, updatedAt: new Date().toISOString() }));
    await batch.commit();
  }
}

/** Clients and documents in each workspace (from the head, without loading any records). */
async function workspaceCounts(uids: string[]) {
  const db = getAdminDb();
  const out = new Map<string, { clients: number; documents: number }>();
  for (const part of chunks([...new Set(uids)], 300)) {
    if (!part.length) continue;
    const snaps = await db.getAll(...part.map(u => db.collection("consultants").doc(u)), { fieldMask: [ORDER_FIELD, "clients", "documents"] });
    for (const s of snaps) {
      if (!s.exists) continue;
      const h = s.data() as any;
      const count = (list: string) => Math.max(h[ORDER_FIELD]?.[list]?.length || 0, Array.isArray(h[list]) ? h[list].length : 0);
      out.set(s.id, { clients: count("clients"), documents: count("documents") });
    }
  }
  return out;
}

/** People who pay for Frilensa now (not early-access or free plans). */
async function payingNow(uids: string[]) {
  const db = getAdminDb();
  const paying = new Set<string>();
  for (const part of chunks([...new Set(uids)], 300)) {
    if (!part.length) continue;
    const snaps = await db.getAll(...part.map(u => db.collection("subscriptions").doc(u)));
    for (const s of snaps) { const d = s.data() as any; if (d && d.status === "active" && ["pro", "premium"].includes(d.plan) && d.method !== "early_access") paying.add(s.id); }
  }
  return paying;
}

/** The first date each person issued an invoice (not a draft or cancelled one), for the people given. */
async function firstInvoices(uids: string[]) {
  const db = getAdminDb();
  const out = new Map<string, string>();
  await Promise.all(chunks([...new Set(uids)], 25).map(async part => {
    await Promise.all(part.map(async uid => {
      const snap = await db.collection("documents").where("consultantId", "==", uid).where("type", "==", "invoice").select("status", "issueDate").limit(50).get();
      const dates = snap.docs.filter(d => !["draft", "cancelled"].includes(d.get("status"))).map(d => String(d.get("issueDate") || "").slice(0, 10)).filter(Boolean).sort();
      if (dates.length) out.set(uid, dates[0]);
    }));
  }));
  return out;
}

async function verifiedStatus(uids: string[]) {
  const out = new Map<string, boolean>();
  for (const part of chunks([...new Set(uids)], 100)) {
    if (!part.length) continue;
    const res = await getAuth(getAdminApp()).getUsers(part.map(uid => ({ uid })));
    res.users.forEach(u => out.set(u.uid, !!u.emailVerified));
  }
  return out;
}

/** Adds up one day's usage records into a rollup and stores it. */
export async function buildRollup(date: string, store = true): Promise<DayRollup> {
  let day: DayRollup = rollupDay(date, []);
  for await (const docs of pages(getAdminDb().collection(ACTIVITY).where("date", "==", date))) {
    day = mergeRollups(day, rollupDay(date, docs.map(d => d.data() as any)));
  }
  if (store) await getAdminDb().collection(DAILY).doc(date).set({ ...day, builtAt: new Date().toISOString() });
  return day;
}

/** Brings the rows for these people up to date: when they signed up and from where, milestones, plan. */
async function refreshPeople(uids: string[], today: string, existing?: Map<string, UserFacts>) {
  if (!uids.length) return 0;
  const db = getAdminDb();
  const facts = existing || await readFacts(uids);
  const [counts, paying, verified] = await Promise.all([workspaceCounts(uids), payingNow(uids), verifiedStatus(uids)]);
  const needInvoice = uids.filter(u => !facts.get(u)?.invoiceAt && (counts.get(u)?.documents || 0) > 0);
  const [invoices, access] = await Promise.all([
    firstInvoices(needInvoice),
    (async () => {
      const m = new Map<string, any>();
      for (const part of chunks(uids, 300)) { const snaps = await db.getAll(...part.map(u => db.collection(ACCESS).doc(u))); snaps.forEach(s => s.exists && m.set(s.id, s.data())); }
      return m;
    })()
  ]);
  const rows = uids.map(uid => {
    let f = facts.get(uid) || blankFacts(uid);
    const a = access.get(uid);
    const c = counts.get(uid);
    f = {
      ...f,
      created: f.created || (a?.approvedAt ? fijiDate(new Date(a.approvedAt)) : f.created),
      campaign: f.campaign || a?.campaign || "",
      source: f.source || a?.campaignSource || "",
      verified: verified.get(uid) ?? f.verified,
      plan: paying.has(uid) ? "paid" : "free"
    };
    f = withMilestones(f, { client: (c?.clients || 0) > 0, document: (c?.documents || 0) > 0, paid: paying.has(uid) }, today);
    if (invoices.get(uid) && !f.invoiceAt) f = { ...f, invoiceAt: invoices.get(uid)! };
    return withActiveDays(f, []);
  });
  await writeFacts(rows);
  return rows.length;
}

/** Everyone with usage records on these days. */
async function activeOn(dates: string[]) {
  const seen = new Map<string, string[]>();
  for (const date of dates) {
    for await (const docs of pages(getAdminDb().collection(ACTIVITY).where("date", "==", date))) {
      docs.forEach(d => { const uid = String(d.get("uid") || ""); if (uid) seen.set(uid, [...(seen.get(uid) || []), date]); });
    }
  }
  return seen;
}

/**
 * The daily job: rolls up yesterday and today, then refreshes the rows of people who signed up or were active in
 * those two days (so each day's work is about the day's activity, not the number of accounts).
 */
export async function runAnalyticsDaily() {
  const db = getAdminDb();
  const today = fijiDate();
  const days = [addDays(today, -1), today];
  for (const d of days) await buildRollup(d);
  const active = await activeOn(days);
  const signups = await db.collection(ACCESS).where("approvedAt", ">=", `${addDays(today, -2)}T00:00:00Z`).limit(5000).get();
  const uids = [...new Set([...active.keys(), ...signups.docs.map(d => d.id)])];
  let refreshed = 0;
  for (const part of chunks(uids, 300)) {
    const facts = await readFacts(part);
    for (const [uid, f] of facts) facts.set(uid, withActiveDays(f, active.get(uid) || []));
    refreshed += await refreshPeople(part, today, facts);
  }
  return { analyticsDays: days.length, analyticsPeople: refreshed };
}

/** Rebuilds every day's rollup and every person's row from what is stored (admin button; for the first run and repairs). */
export async function rebuildAnalytics(days = 120) {
  const today = fijiDate();
  const range = Array.from({ length: Math.min(366, Math.max(1, days)) }, (_, i) => addDays(today, -i));
  const activeDates = new Map<string, string[]>();
  for (const d of range) {
    await buildRollup(d);
    for await (const docs of pages(getAdminDb().collection(ACTIVITY).where("date", "==", d))) {
      docs.forEach(x => { const uid = String(x.get("uid") || ""); if (uid) (activeDates.get(uid) || activeDates.set(uid, []).get(uid)!).push(d); });
    }
  }
  const accounts = (await allAccounts()).filter(a => !a.disabled);
  const uids = accounts.map(a => a.uid);
  const created = new Map(accounts.map(a => [a.uid, a.created ? fijiDate(new Date(a.created)) : ""]));
  let people = 0;
  for (const part of chunks(uids, 300)) {
    const facts = await readFacts(part);
    for (const [uid, f] of facts) {
      const merged = withActiveDays({ ...f, created: f.created || created.get(uid) || "" }, activeDates.get(uid) || []);
      facts.set(uid, merged);
    }
    people += await refreshPeople(part, today, facts);
  }
  return { days: range.length, people };
}

/** Usage events keep "last seen" current without waiting for the daily job. */
export async function noteSeen(uid: string, date: string) {
  await getAdminDb().collection(FACTS).doc(uid).set({ uid, lastSeen: date, activeDates: FieldValue.arrayUnion(date) }, { merge: true });
}

/** Keeps each person's list of active days to the most recent ones (daily job). */
export async function trimActiveDays() {
  const cutoff = addDays(fijiDate(), -ACTIVE_DAYS_KEPT);
  const db = getAdminDb();
  let trimmed = 0;
  for await (const docs of pages(db.collection(FACTS).where("lastSeen", ">=", cutoff), "lastSeen")) {
    const batch = db.batch();
    let n = 0;
    for (const d of docs) {
      const dates: string[] = d.get("activeDates") || [];
      if (dates.length > ACTIVE_DAYS_KEPT + 10) { batch.update(d.ref, { activeDates: [...new Set(dates)].sort().slice(-ACTIVE_DAYS_KEPT) }); n++; }
    }
    if (n) { await batch.commit(); trimmed += n; }
  }
  return trimmed;
}

/** Removes rollups older than `keepDays`. */
export async function purgeOldRollups(keepDays: number) {
  const cutoff = addDays(fijiDate(), -keepDays);
  const snap = await getAdminDb().collection(DAILY).where("date", "<", cutoff).limit(500).get();
  await Promise.all(snap.docs.map(d => d.ref.delete()));
  return snap.size;
}

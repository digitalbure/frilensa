// The maths behind Admin → Analytics, kept free of the database so it can be tested: what each person has
// done (a "fact" row), turned into a sign-up funnel, weekly cohorts and campaign attribution; and a day's
// usage records added up into one rollup. Names and counts only: nothing here holds what anyone typed.

import { USE_CASES, GOALS, FEATURES, HEARD_FROM } from "./focusProfile";
import { PACK_TIME_ZONE } from './countryPack';

/** What the platform knows about one person. Dates are YYYY-MM-DD (Fiji time); "" means not yet. */
export interface UserFacts {
  uid: string;
  created: string;
  verified: boolean;
  campaign: string;
  source: string;
  plan: string;
  firstSeen: string;
  lastSeen: string;
  /** Days they used the app, most recent 90. */
  activeDates: string[];
  clientAt: string;
  documentAt: string;
  invoiceAt: string;
  paidAt: string;
  /** What they chose in the first-login walkthrough (names only, from the lists in focusProfile). */
  setup?: SetupFacts;
}

export interface SetupFacts { status: "done" | "skipped"; mode: "focused" | "full"; role: string; goals: string[]; features: string[]; heardFrom: string; at: string }

export const ACTIVE_DAYS_KEPT = 90;

/** A date as YYYY-MM-DD in Fiji, where the platform's days are counted. */
export const fijiDate = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: PACK_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export const addDays = (date: string, n: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const pct = (n: number, of: number) => of > 0 ? Math.round(n / of * 100) : null;

/** An empty row, for someone we only know by their sign-up. */
export function blankFacts(uid: string, created = ""): UserFacts {
  return { uid, created, verified: false, campaign: "", source: "", plan: "free", firstSeen: "", lastSeen: "", activeDates: [], clientAt: "", documentAt: "", invoiceAt: "", paidAt: "" };
}

/** Adds the days a person was active (keeps the latest ACTIVE_DAYS) and moves first and last seen. */
export function withActiveDays(f: UserFacts, dates: string[]): UserFacts {
  const all = [...new Set([...f.activeDates, ...dates.filter(Boolean)])].sort();
  if (!all.length) return f;
  return { ...f, activeDates: all.slice(-ACTIVE_DAYS_KEPT), firstSeen: f.firstSeen && f.firstSeen < all[0] ? f.firstSeen : all[0], lastSeen: all[all.length - 1] > f.lastSeen ? all[all.length - 1] : f.lastSeen };
}

/** Records the first time each milestone was reached, never moving one that is already set. */
export function withMilestones(f: UserFacts, reached: { client?: boolean; document?: boolean; invoice?: boolean; paid?: boolean }, on: string): UserFacts {
  return {
    ...f,
    clientAt: f.clientAt || (reached.client ? on : ""),
    documentAt: f.documentAt || (reached.document ? on : ""),
    invoiceAt: f.invoiceAt || (reached.invoice ? on : ""),
    paidAt: f.paidAt || (reached.paid ? on : "")
  };
}

// ---------- Funnel ----------

export interface FunnelStep { id: string; name: string; count: number; ofSignups: number | null; ofPrevious: number | null }
export interface Funnel { steps: FunnelStep[]; signups: number; medianDaysToDocument: number | null; medianDaysToPaid: number | null }

const STEPS: { id: string; name: string; reached: (f: UserFacts) => boolean }[] = [
  { id: "signed_up", name: "Signed up", reached: () => true },
  { id: "verified", name: "Verified their email", reached: f => f.verified },
  { id: "opened", name: "Opened the app", reached: f => !!f.firstSeen },
  { id: "client", name: "Added a client", reached: f => !!f.clientAt },
  { id: "document", name: "Made a document", reached: f => !!f.documentAt },
  { id: "invoice", name: "Issued an invoice", reached: f => !!f.invoiceAt },
  { id: "paid", name: "Moved to a paid plan", reached: f => !!f.paidAt }
];

const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

/**
 * The sign-up funnel for the people who signed up in the period. Each step counts the people who reached it,
 * whether or not they did the steps before (people can skip one), so a step can't be larger than the sign-ups.
 */
export function buildFunnel(users: UserFacts[]): Funnel {
  let previous = users.length;
  const steps = STEPS.map((s, i) => {
    const count = i === 0 ? users.length : users.filter(s.reached).length;
    const step = { id: s.id, name: s.name, count, ofSignups: pct(count, users.length), ofPrevious: i === 0 ? null : pct(count, previous) };
    previous = count;
    return step;
  });
  const gap = (field: "documentAt" | "paidAt") => median(users.filter(u => u.created && u[field]).map(u => Math.max(0, daysBetween(u.created, u[field]))));
  return { steps, signups: users.length, medianDaysToDocument: gap("documentAt"), medianDaysToPaid: gap("paidAt") };
}

// ---------- Cohorts ----------

export interface Cohort { week: string; size: number; weeks: (number | null)[] }

/** Monday of the week a date falls in. */
export function weekStart(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  return addDays(date, -back);
}

/**
 * People grouped by the week they signed up, and the share who used the app in each of the next
 * `span` weeks. A week that hasn't finished yet is left empty (null).
 */
export function buildCohorts(users: UserFacts[], today: string, count = 8, span = 4): Cohort[] {
  const thisWeek = weekStart(today);
  return Array.from({ length: count }, (_, i) => {
    const start = addDays(thisWeek, -7 * (count - 1 - i));
    const end = addDays(start, 6);
    const members = users.filter(u => u.created >= start && u.created <= end);
    const weeks = Array.from({ length: span }, (_, w) => {
      const ws = addDays(start, 7 * (w + 1));
      const we = addDays(ws, 6);
      if (we > today) return null;
      if (!members.length) return 0;
      const back = members.filter(m => m.activeDates.some(d => d >= ws && d <= we)).length;
      return Math.round(back / members.length * 100);
    });
    return { week: start, size: members.length, weeks };
  });
}

// ---------- Attribution ----------

export interface AttributionRow { campaign: string; source: string; signups: number; activated: number; paid: number; activationRate: number | null; paidRate: number | null }

/** Sign-ups by the campaign link that brought them ("Direct" when none), with how many went on to make a document and to pay. */
export function buildAttribution(users: UserFacts[]): AttributionRow[] {
  const rows = new Map<string, AttributionRow>();
  for (const u of users) {
    const campaign = u.campaign || "direct";
    const source = u.campaign ? (u.source || "other") : "";
    const key = `${campaign}|${source}`;
    const row = rows.get(key) || { campaign, source, signups: 0, activated: 0, paid: 0, activationRate: null, paidRate: null };
    row.signups++;
    if (u.documentAt) row.activated++;
    if (u.paidAt) row.paid++;
    rows.set(key, row);
  }
  return [...rows.values()]
    .map(r => ({ ...r, activationRate: pct(r.activated, r.signups), paidRate: pct(r.paid, r.signups) }))
    .sort((a, b) => b.signups - a.signups || b.activated - a.activated || a.campaign.localeCompare(b.campaign));
}

// ---------- Daily rollup ----------

export interface DayRollup {
  date: string;
  /** People active that day. */
  active: number;
  events: number;
  screens: Record<string, number>;
  actions: Record<string, number>;
  devices: Record<string, number>;
  versions: Record<string, number>;
}

const addInto = (target: Record<string, number>, from: Record<string, unknown> | undefined) => {
  for (const [k, v] of Object.entries(from || {})) { const n = Number(v); if (Number.isFinite(n) && n > 0) target[k] = (target[k] || 0) + n; }
};

/** Two partial rollups of the same day added together (a day is read in pages). */
export function mergeRollups(a: DayRollup, b: DayRollup): DayRollup {
  const sum = sumRollups([a, b]);
  return { date: a.date, active: a.active + b.active, events: sum.events, screens: sum.screens, actions: sum.actions, devices: sum.devices, versions: sum.versions };
}

/** One day's per-person usage records added up. */
export function rollupDay(date: string, records: { uid: string; screens?: Record<string, unknown>; actions?: Record<string, unknown>; device?: string; version?: string; events?: number }[]): DayRollup {
  const out: DayRollup = { date, active: 0, events: 0, screens: {}, actions: {}, devices: {}, versions: {} };
  const people = new Set<string>();
  for (const r of records) {
    people.add(r.uid);
    out.events += Number(r.events) || 0;
    addInto(out.screens, r.screens);
    addInto(out.actions, r.actions);
    out.devices[r.device || "unknown"] = (out.devices[r.device || "unknown"] || 0) + 1;
    if (r.version) out.versions[r.version] = (out.versions[r.version] || 0) + 1;
  }
  out.active = people.size;
  return out;
}

/** Several days' rollups added together (for the period shown). */
export function sumRollups(days: DayRollup[]) {
  const total = { events: 0, screens: {} as Record<string, number>, actions: {} as Record<string, number>, devices: {} as Record<string, number>, versions: {} as Record<string, number> };
  for (const d of days) {
    total.events += d.events || 0;
    addInto(total.screens, d.screens); addInto(total.actions, d.actions); addInto(total.devices, d.devices); addInto(total.versions, d.versions);
  }
  return total;
}

// ---------- Setup choices (first-login walkthrough) ----------

export interface SetupRow { id: string; label: string; count: number; share: number | null }
export interface SetupModeRow { mode: "focused" | "full"; people: number; madeDocument: number | null; invoiced: number | null; paid: number | null }
export interface SetupReport {
  people: number; done: number; skipped: number; notYet: number;
  byRole: SetupRow[]; byGoal: SetupRow[]; byFeature: SetupRow[]; byHeard: SetupRow[];
  modes: SetupModeRow[];
  /** For each use case, the features its people chose most. */
  roleFeatures: { role: string; label: string; people: number; features: SetupRow[] }[];
}

const tally = (items: string[], labels: Record<string, string>, of: number): SetupRow[] => {
  const counts: Record<string, number> = {};
  items.forEach(i => { counts[i] = (counts[i] || 0) + 1; });
  return Object.entries(counts).map(([id, count]) => ({ id, label: labels[id] || id, count, share: pct(count, of) })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

/** What people said they do, want and need, and how the two views compare on getting started. Skipped walkthroughs are counted but hold no choices. */
export function buildSetupReport(users: UserFacts[]): SetupReport {
  const done = users.filter(u => u.setup?.status === "done");
  const skipped = users.filter(u => u.setup?.status === "skipped").length;
  const label = (list: { id: string; label: string }[]) => Object.fromEntries(list.map(o => [o.id, o.label]));
  const n = done.length;
  const modeRow = (mode: "focused" | "full"): SetupModeRow => {
    const g = done.filter(u => u.setup!.mode === mode);
    const rate = (f: (u: UserFacts) => boolean) => pct(g.filter(f).length, g.length);
    return { mode, people: g.length, madeDocument: rate(u => !!u.documentAt), invoiced: rate(u => !!u.invoiceAt), paid: rate(u => !!u.paidAt) };
  };
  const roles = tally(done.map(u => u.setup!.role).filter(Boolean), label(USE_CASES), n);
  return {
    people: users.length, done: n, skipped, notYet: users.length - n - skipped,
    byRole: roles,
    byGoal: tally(done.flatMap(u => u.setup!.goals), label(GOALS), n),
    byFeature: tally(done.flatMap(u => u.setup!.features), label(FEATURES), n),
    byHeard: tally(done.map(u => u.setup!.heardFrom).filter(Boolean), label(HEARD_FROM), n),
    modes: [modeRow("focused"), modeRow("full")],
    roleFeatures: roles.map(r => {
      const g = done.filter(u => u.setup!.role === r.id);
      return { role: r.id, label: r.label, people: g.length, features: tally(g.flatMap(u => u.setup!.features), label(FEATURES), g.length).slice(0, 5) };
    })
  };
}

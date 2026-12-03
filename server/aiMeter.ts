import express, { type Response, type NextFunction } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getAdminApp, getAdminDb, requireUser, rateLimit, type AuthedRequest } from "./security";
import { requireAdmin } from "./admin";
import { notifyEmail, later } from "./notify";
import {
  DEFAULT_AI_SETTINGS, DEFAULT_PRICES, buildMeterReport, cleanAiSettings, dollars, effectivePrices, metricKey, newAlertLevels, priceFor, tallyOf,
  type AiEvent, type AiSettings, type DayMeter, type Tally
} from "../src/lib/aiCost";
import { fijiDate } from "../src/lib/analyticsEngine";

// Admin → AI usage: what the platform's AI calls use and cost. Every Claude and Gemini call is recorded here as
// names and counts only (feature, model, tokens, searches, time): never what anyone typed or what came back.
//   ai_meter/{YYYY-MM-DD}   daily totals, with the same totals by model and by feature (server-only)
//   ai_usage/{uid}_{month}  each person's calls, tokens and cost this month (already removed with the account)
// Costs are estimates from a price table the admin can edit. An optional monthly budget emails the admins at 80% and
// 100%, and can pause AI features once it is spent.

export const METER = "ai_meter";
const SETTINGS = { collection: "platform", id: "ai_settings" };

let cached: { at: number; value: AiSettings } | null = null;
export async function aiSettings(): Promise<AiSettings> {
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  const snap = await getAdminDb().collection(SETTINGS.collection).doc(SETTINGS.id).get();
  const value = snap.exists ? cleanAiSettings(snap.data()) : { ...DEFAULT_AI_SETTINGS };
  cached = { at: Date.now(), value };
  return value;
}
async function saveSettings(next: AiSettings, by: string) {
  await getAdminDb().collection(SETTINGS.collection).doc(SETTINGS.id).set({ ...next, updatedAt: new Date().toISOString(), updatedBy: by });
  cached = { at: Date.now(), value: next };
}

const inc = (t: Tally) => ({
  calls: FieldValue.increment(t.calls), errors: FieldValue.increment(t.errors), inTokens: FieldValue.increment(t.inTokens), outTokens: FieldValue.increment(t.outTokens),
  cacheRead: FieldValue.increment(t.cacheRead), cacheWrite: FieldValue.increment(t.cacheWrite), searches: FieldValue.increment(t.searches), ms: FieldValue.increment(t.ms), costMicro: FieldValue.increment(t.costMicro)
});

/** Adds one AI call to the day's totals (and the person's, when there is one). Never throws and never slows the call. */
export function recordAi(e: AiEvent, uid?: string) {
  (async () => {
    const t = tallyOf(e, effectivePrices(await aiSettings()));
    const db = getAdminDb();
    const date = fijiDate();
    await db.collection(METER).doc(date).set({ date, ...inc(t), models: { [metricKey(e.model)]: inc(t) }, features: { [metricKey(e.feature)]: inc(t) } }, { merge: true });
    if (uid) {
      const month = new Date().toISOString().slice(0, 7);
      await db.collection("ai_usage").doc(`${uid}_${month}`).set({ uid, month, aiCalls: FieldValue.increment(1), aiIn: FieldValue.increment(t.inTokens + t.cacheRead + t.cacheWrite), aiOut: FieldValue.increment(t.outTokens), aiCostMicro: FieldValue.increment(t.costMicro) }, { merge: true });
    }
  })().catch(err => console.warn("[ai-meter] Couldn't record an AI call:", err?.message || err));
}

/** Runs an AI call, records what it used (or that it failed) and passes the result on. */
export async function metered<T>(meta: { provider: AiEvent["provider"]; model: string; feature: string; uid?: string }, call: () => Promise<T>, usageOf: (r: T) => Partial<AiEvent> & { model?: string }): Promise<T> {
  const started = Date.now();
  try {
    const r = await call();
    const u = usageOf(r);
    recordAi({ provider: meta.provider, model: u.model || meta.model, feature: meta.feature, inTokens: 0, outTokens: 0, cacheRead: 0, cacheWrite: 0, searches: 0, ...u, ok: true, ms: Date.now() - started }, meta.uid);
    return r;
  } catch (err) {
    recordAi({ provider: meta.provider, model: meta.model, feature: meta.feature, inTokens: 0, outTokens: 0, cacheRead: 0, cacheWrite: 0, searches: 0, ok: false, ms: Date.now() - started }, meta.uid);
    throw err;
  }
}

// ---------- Spend and the budget ----------

const monthRange = (month: string) => ({ from: `${month}-01`, to: `${month}-31` });

async function readDays(from: string, to: string): Promise<DayMeter[]> {
  const snap = await getAdminDb().collection(METER).where("date", ">=", from).where("date", "<=", to).get();
  return snap.docs.map(d => d.data() as DayMeter);
}

let spendCache: { month: string; at: number; micro: number } | null = null;
async function monthSpend(month: string): Promise<number> {
  if (spendCache && spendCache.month === month && Date.now() - spendCache.at < 60_000) return spendCache.micro;
  const { from, to } = monthRange(month);
  const micro = (await readDays(from, to)).reduce((s, d) => s + (Number(d.costMicro) || 0), 0);
  spendCache = { month, at: Date.now(), micro };
  return micro;
}

export class AiPausedError extends Error { status = 429; name = "AiPausedError"; constructor() { super("AI features are paused: this month's AI budget has been used. An admin can raise it in Admin → AI usage."); } }

/** Call before an AI request: refuses it when the admin chose to pause AI once the monthly budget is spent. */
export async function assertAiBudget() {
  const s = await aiSettings();
  if (!s.pauseWhenOver || s.monthlyBudgetUsd <= 0) return;
  if (dollars(await monthSpend(fijiDate().slice(0, 7))) >= s.monthlyBudgetUsd) throw new AiPausedError();
}

const adminEmails = () => String(process.env.ADMIN_EMAILS || "").split(",").map(e => e.trim().toLowerCase()).filter(Boolean);

/** Emails the admins once when the month's spend first passes 80% and 100% of the budget. */
export async function aiBudgetSweep() {
  const s = await aiSettings();
  if (s.monthlyBudgetUsd <= 0) return { aiBudgetAlerts: 0 };
  const month = fijiDate().slice(0, 7);
  spendCache = null;
  const spent = await monthSpend(month);
  const levels = newAlertLevels(spent, s.monthlyBudgetUsd, s.alerted, month);
  if (!levels.length) return { aiBudgetAlerts: 0 };
  await saveSettings({ ...s, alerted: { month, levels: [...(s.alerted.month === month ? s.alerted.levels : []), ...levels] } }, "budget alert");
  const top = Math.max(...levels);
  for (const to of adminEmails()) later(notifyEmail(to, {
    subject: top >= 100 ? "Frilensa AI budget used up" : "Frilensa AI spend at 80% of budget",
    heading: top >= 100 ? "This month's AI budget is used" : "AI spend has reached 80% of this month's budget",
    lines: [`AI spend so far this month is about US$${dollars(spent).toFixed(2)} of your US$${s.monthlyBudgetUsd.toFixed(2)} budget (an estimate from the price table).`, s.pauseWhenOver && top >= 100 ? "AI features are paused until the budget is raised or the month ends." : "Nothing has been paused."],
    actionLabel: "Open AI usage", actionPath: "/?admin=ai"
  }));
  return { aiBudgetAlerts: levels.length };
}

// ---------- The admin dashboard ----------

async function topUsers(month: string) {
  const snap = await getAdminDb().collection("ai_usage").where("month", "==", month).limit(5000).get();
  const rows = snap.docs.map(d => d.data()).filter(r => Number(r.aiCalls) > 0).sort((a, b) => (Number(b.aiCostMicro) || 0) - (Number(a.aiCostMicro) || 0)).slice(0, 10);
  let emails = new Map<string, string>();
  try { emails = new Map((await getAuth(getAdminApp()).getUsers(rows.map(r => ({ uid: String(r.uid) })))).users.map(u => [u.uid, u.email || ""])); } catch { /* names are a convenience */ }
  return rows.map(r => ({ uid: String(r.uid), email: emails.get(String(r.uid)) || "", calls: Number(r.aiCalls) || 0, tokens: (Number(r.aiIn) || 0) + (Number(r.aiOut) || 0), costMicro: Number(r.aiCostMicro) || 0 }));
}

export function createAdminAiUsageRouter() {
  const router = express.Router();
  router.use(requireUser, requireAdmin, rateLimit({ name: "admin-ai-usage", max: 120, windowMs: 60_000 }));
  const wrap = (h: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response, next: NextFunction) => h(req, res).catch(next);

  router.get("/", wrap(async (req, res) => {
    const days = Math.min(90, Math.max(1, Math.round(Number(req.query.days)) || 30));
    const today = fijiDate();
    const from = fijiDate(new Date(Date.now() - (days - 1) * 86_400_000));
    const month = today.slice(0, 7);
    const [docs, settings, users] = await Promise.all([readDays(from < `${month}-01` ? from : `${month}-01`, today), aiSettings(), topUsers(month)]);
    const report = buildMeterReport(docs.filter(d => d.date >= from), from, today, docs.filter(d => d.date.startsWith(month)), today);
    const prices = effectivePrices(settings);
    res.json({
      report, users, settings: { monthlyBudgetUsd: settings.monthlyBudgetUsd, pauseWhenOver: settings.pauseWhenOver, prices: settings.prices },
      defaults: DEFAULT_PRICES,
      unpriced: report.byModel.filter(m => !priceFor(m.name, prices)).map(m => m.name),
      configured: { claude: Boolean(process.env.ANTHROPIC_API_KEY?.trim()), gemini: Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim()) }
    });
  }));

  router.put("/settings", wrap(async (req, res) => {
    const b = req.body || {};
    const current = await aiSettings();
    const next = cleanAiSettings({ ...current, ...(b.monthlyBudgetUsd !== undefined ? { monthlyBudgetUsd: b.monthlyBudgetUsd } : {}), ...(b.pauseWhenOver !== undefined ? { pauseWhenOver: b.pauseWhenOver } : {}), ...(b.prices !== undefined ? { prices: b.prices } : {}) });
    await saveSettings(next, req.user!.email || "");
    spendCache = null;
    res.json({ settings: { monthlyBudgetUsd: next.monthlyBudgetUsd, pauseWhenOver: next.pauseWhenOver, prices: next.prices } });
  }));

  return router;
}

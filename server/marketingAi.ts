import { getAdminDb } from "./security";
import {
  DEFAULT_CAPS, cleanCaps, cleanProviderSettings, planJob, providerOverview, type AuditEntry, type Caps, type Kind, type ProviderSetting, type ProviderSpec
} from "@marketing-core/marketingOrchestrator";
import { metricKey } from "../src/lib/aiCost";

// Frilensa's side of the Marketing Brain's AI orchestrator (packages/marketing-core/src/marketingOrchestrator.ts).
// Today one provider can actually be called (Claude, for writing, through `metered()` in server/marketing.ts); the
// others are listed so an admin can see what is planned, and cannot be switched on until their call exists.
//   platform/marketing_ai        { providers: {id: {enabled}}, caps: {perJobMicro, monthMicro} }
//   marketing_ai_audit/{id}      one line per job: kind, provider, model, estimate, outcome. Names and numbers only.

export const AI_DOC = { collection: "platform", id: "marketing_ai" };
export const AUDIT = "marketing_ai_audit";
/** Marketing features that are metered (ai_meter/{date}.features), counted against the monthly limit. */
const FEATURES = ["marketing_drafts", "marketing_concepts", "marketing_ideas", "marketing_images"];

/** What is planned. Only providers with a `callable` entry can be switched on. */
export const IMAGE_MODEL = () => process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
export const MODEL = () => process.env.ANTHROPIC_MARKETING_MODEL || "claude-opus-5-5";
export const specs = (): ProviderSpec[] => [
  // One text job is one Claude call (a batch of drafts, a concept, an idea list). The estimate is deliberately generous.
  { id: "claude", name: "Claude (Anthropic)", kinds: ["text"], models: { text: MODEL() }, unitCostMicro: { text: 250_000 }, priority: 10 },
  { id: "openai", name: "ChatGPT (OpenAI)", kinds: ["text", "image"], models: {}, unitCostMicro: {}, priority: 20 },
  // One picture costs about US$0.04; the estimate is a little over so the limits err on the safe side. Text from Gemini isn't used by the marketing tools.
  { id: "google", name: "Gemini (Google)", kinds: ["text", "image"], models: { image: IMAGE_MODEL() }, unitCostMicro: { image: 45_000 }, priority: 30 },
  { id: "elevenlabs", name: "ElevenLabs", kinds: ["voice"], models: {}, unitCostMicro: {} },
  { id: "higgsfield", name: "Higgsfield", kinds: ["image", "video"], models: {}, unitCostMicro: {} },
  { id: "seedance", name: "Seedance", kinds: ["video"], models: {}, unitCostMicro: {} }
];
const CALLABLE = new Set(["claude", "google"]);
/** Whether the server has what a provider needs to be called (its key). A provider without it is treated as unhealthy. */
const CONFIGURED: Record<string, () => boolean> = {
  claude: () => Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
  google: () => Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim())
};
export const configured = (id: string) => (CONFIGURED[id] ? CONFIGURED[id]() : false);

export async function readMarketingAi(): Promise<{ settings: Record<string, ProviderSetting>; caps: Caps }> {
  const d = (await getAdminDb().collection(AI_DOC.collection).doc(AI_DOC.id).get()).data() || {};
  const settings = cleanProviderSettings(d.providers, specs());
  // Claude is on unless an admin switched it off, so drafting keeps working as before.
  if (!d.providers || d.providers.claude === undefined) settings.claude = { enabled: true };
  for (const id of Object.keys(settings)) settings[id] = CALLABLE.has(id) ? { ...settings[id], healthy: id === "claude" ? true : configured(id) } : { enabled: false };
  return { settings, caps: cleanCaps(d.caps, DEFAULT_CAPS) };
}

export async function saveMarketingAi(input: { providers?: unknown; caps?: unknown }, by: string) {
  const providers = cleanProviderSettings(input.providers, specs());
  for (const id of Object.keys(providers)) if (!CALLABLE.has(id)) providers[id] = { enabled: false };
  await getAdminDb().collection(AI_DOC.collection).doc(AI_DOC.id).set({ providers, caps: cleanCaps(input.caps, DEFAULT_CAPS), updatedAt: new Date().toISOString(), updatedBy: by });
}

/** Estimated spend on the marketing features so far this month, in micro-dollars (from the AI meter's daily totals). */
export async function monthSpendMicro(): Promise<number> {
  const first = `${new Date().toISOString().slice(0, 7)}-01`;
  const snap = await getAdminDb().collection("ai_meter").where("date", ">=", first).get();
  let total = 0;
  for (const d of snap.docs) for (const f of FEATURES) total += Number(d.get(`features.${metricKey(f)}.costMicro`)) || 0;
  return Math.round(total);
}

export class AiRefused extends Error { constructor(public status: number, message: string) { super(message); } }

/**
 * Checked before every marketing AI call: is a provider for this kind switched on, and is the job within the limits?
 * Throws AiRefused (with the reason in plain words) when not; otherwise returns what to call. The audit line is
 * written by `audit()` once the outcome is known.
 */
export async function gate(kind: Kind, units = 1) {
  const [{ settings, caps }, spent] = await Promise.all([readMarketingAi(), monthSpendMicro()]);
  const plan = planJob({ kind, units }, specs(), settings, caps, spent);
  if (plan.ok === false) throw new AiRefused(plan.reason === "no_provider" ? 503 : 429, plan.message.replace(/^No (\w+) provider is switched on\.$/, "No $1 provider is switched on. Turn one on in Marketing → AI."));
  return plan;
}

export function audit(entry: Omit<AuditEntry, "at">) {
  getAdminDb().collection(AUDIT).add({ ...entry, at: new Date().toISOString() }).catch(err => console.warn("[marketing ai] Couldn't write the audit line:", err?.message || err));
}

export async function recentAudit(limit = 30) {
  const snap = await getAdminDb().collection(AUDIT).orderBy("at", "desc").limit(limit).get();
  return snap.docs.map(d => d.data());
}

export async function overview() {
  const [{ settings, caps }, spent, log] = await Promise.all([readMarketingAi(), monthSpendMicro(), recentAudit()]);
  return { providers: providerOverview(specs(), settings).map(p => ({ ...p, callable: CALLABLE.has(p.id), configured: configured(p.id) })), caps, spentMicro: spent, audit: log };
}

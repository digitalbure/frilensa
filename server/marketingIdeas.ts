import Anthropic from "@anthropic-ai/sdk";
import { getAdminDb } from "./security";
import { assertAiBudget, metered } from "./aiMeter";
import { AiRefused, audit, gate } from "./marketingAi";
import { fromAnthropicUsage } from "../src/lib/aiCost";
import { fijiDay } from "../src/lib/marketingSchedule";
import { readPlaybook } from "./marketingAssets";
import { DEFAULT_IDEA_SETTINGS, IDEA_COUNT, IDEA_SCHEMA, batchId, cleanIdea, cleanIdeaSettings, ideaId, ideaSystemPrompt, ideaUserPrompt, upcomingOccasions, type Idea, type IdeaSettings } from "@marketing-core/marketingIdeas";
import type { BrandKit } from "@marketing-core/marketingBrain";
import { PACK_TIME_ZONE } from "../src/lib/countryPack";

// Marketing Brain ideas (Admin → Marketing → Ideas). Claude suggests campaign ideas from the calendar, the app's
// features, its audiences, and (optionally) current news found by a web search. "AI recommend" is the admin asking
// for a round; "Auto-suggest" has the daily job ask once a week. Either way the ideas only wait in a list: nothing
// is posted and no campaign is made until an admin chooses "Plan campaign". No one's data is sent to Claude.

export const IDEAS = "marketing_ideas";
const SETTINGS = { collection: "platform", id: "marketing_ideas" };
const MODEL = () => process.env.ANTHROPIC_MARKETING_MODEL || "claude-opus-5-5";

export class IdeaError extends Error { constructor(public status: number, message: string) { super(message); } }

let client: Anthropic | null = null;
const anthropic = () => (client ||= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }));

export async function readIdeaSettings(): Promise<IdeaSettings> {
  const snap = await getAdminDb().collection(SETTINGS.collection).doc(SETTINGS.id).get();
  return snap.exists ? cleanIdeaSettings(snap.data()) : { ...DEFAULT_IDEA_SETTINGS };
}
export async function saveIdeaSettings(patch: Partial<IdeaSettings>, by: string) {
  const next = cleanIdeaSettings({ ...(await readIdeaSettings()), ...patch });
  await getAdminDb().collection(SETTINGS.collection).doc(SETTINGS.id).set({ ...next, updatedAt: new Date().toISOString(), updatedBy: by });
  return next;
}

const urlsIn = (content: any[]) => {
  const found = new Set<string>();
  for (const b of content || []) {
    if (b?.type === "web_search_tool_result" && Array.isArray(b.content)) for (const r of b.content) if (typeof r?.url === "string") found.add(r.url);
    if (b?.type === "text" && Array.isArray(b.citations)) for (const c of b.citations) if (typeof c?.url === "string") found.add(c.url);
  }
  return found;
};

function parseIdeas(content: any[]): any[] {
  const texts = (content || []).filter(b => b?.type === "text").map(b => String(b.text || ""));
  const tries = [texts.join(""), texts[texts.length - 1] || ""];
  const whole = texts.join("");
  const a = whole.indexOf("{"), z = whole.lastIndexOf("}");
  if (a >= 0 && z > a) tries.push(whole.slice(a, z + 1));
  for (const t of tries) { try { const j = JSON.parse(t); if (Array.isArray(j?.ideas)) return j.ideas; } catch { /* try the next */ } }
  throw new IdeaError(502, "Claude's reply couldn't be read. Try again.");
}

async function ask(kit: BrandKit, user: string, search: boolean, feature: string) {
  const messages: any[] = [{ role: "user", content: user }];
  const found = new Set<string>();
  const playbook = await readPlaybook();
  for (let turn = 0; turn < 4; turn++) {
    const response: any = await metered({ provider: "anthropic", model: MODEL(), feature }, () => anthropic().beta.messages.create({
      model: MODEL(),
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: IDEA_SCHEMA as any } },
      system: [{ type: "text", text: ideaSystemPrompt(kit, search, playbook), cache_control: { type: "ephemeral" } }],
      ...(search ? { tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 6, user_location: { type: "approximate", country: "FJ", timezone: PACK_TIME_ZONE } }] } : {}),
      messages
    } as any), r => ({ model: (r as any).model, ...fromAnthropicUsage((r as any).usage) }));
    for (const u of urlsIn(response.content)) found.add(u);
    if (response.stop_reason === "refusal") throw new IdeaError(422, "Claude declined to suggest ideas for this request. Change the note and try again.");
    if (response.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: response.content }); continue; }
    if (response.stop_reason === "max_tokens") throw new IdeaError(502, "The ideas were cut off. Try again.");
    return { raw: parseIdeas(response.content), found, model: String(response.model || "") };
  }
  throw new IdeaError(502, "Claude took too long searching. Try again, or turn off the news search.");
}

/** Asks Claude for a round of ideas, checks them, saves them as new, and returns them. */
export async function generateIdeas(kit: BrandKit, opts: { note?: string; focus?: string; useNews: boolean; count?: number; now?: Date; feature?: string }): Promise<{ ideas: Idea[]; searched: boolean }> {
  if (!process.env.ANTHROPIC_API_KEY?.trim()) throw new IdeaError(503, "Ideas need the Claude API key on the server (the same key the assistant uses).");
  await assertAiBudget();
  const plan = await gate("text", 1, { only: "claude" }).catch(err => { throw err instanceof AiRefused ? new IdeaError(err.status, err.message) : err; });
  const feature = opts.feature || "marketing_ideas";
  const now = opts.now || new Date();
  const today = fijiDay(now);
  const db = getAdminDb();
  const recent = await db.collection(IDEAS).orderBy("createdAt", "desc").limit(40).get();
  const prompt = ideaUserPrompt({ today, occasions: upcomingOccasions(today), recentTitles: recent.docs.map(d => String(d.data().title)), focus: opts.focus, note: opts.note, count: opts.count ?? IDEA_COUNT });

  const wrap = (err: unknown): never => {
    if (err instanceof IdeaError) throw err;
    if (err instanceof Anthropic.AuthenticationError) throw new IdeaError(503, "The Claude API key on the server was refused.");
    if (err instanceof Anthropic.RateLimitError) throw new IdeaError(429, "Claude is busy right now. Wait a minute and try again.");
    if (err instanceof Anthropic.APIError) {
      // Admin-only screen: say what Anthropic answered so the cause (model access, billing, network) can be found.
      console.error("[marketing ideas] Anthropic error", err.status, err.message);
      throw new IdeaError(502, `Claude couldn't be reached (${err.status ? `error ${err.status}` : "no answer"}: ${String(err.message || "").replace(/\s+/g, " ").slice(0, 240)}). Try again in a minute.`);
    }
    throw err;
  };
  let result, searched = opts.useNews;
  try { result = await ask(kit, prompt, opts.useNews, feature); }
  catch (err) {
    // The web search tool may not be switched on for the account: fall back to ideas without news, and say so.
    if (opts.useNews && (err instanceof Anthropic.BadRequestError || err instanceof Anthropic.PermissionDeniedError)) {
      searched = false;
      try { result = await ask(kit, prompt, false, feature); } catch (e2) { wrap(e2); }
    } else wrap(err);
  }
  const batch = batchId(now);
  const ideas = result!.raw.map((r, i) => cleanIdea(r, kit, result!.found, { id: ideaId(batch, i), now: now.toISOString(), batch, searched })).filter((i): i is Idea => !!i);
  if (!ideas.length) throw new IdeaError(502, "Claude didn't return any usable ideas. Try again.");
  const writer = db.batch();
  for (const i of ideas) writer.set(db.collection(IDEAS).doc(i.id), i);
  await writer.commit();
  audit({ actor: "ideas", kind: "text", provider: plan.provider, model: plan.model, units: 1, estimateMicro: plan.estimateMicro, outcome: "done", note: opts.feature || "ideas" });
  return { ideas, searched };
}

/** The daily job: when Auto-suggest is on, ask for a round once a week. Never throws on a failed round. */
export async function runAutoSuggest(kit: () => Promise<BrandKit>, now = new Date()) {
  const settings = await readIdeaSettings();
  if (!settings.autoSuggest || !process.env.ANTHROPIC_API_KEY?.trim()) return { ideasSuggested: 0 };
  const today = fijiDay(now);
  if (settings.lastAutoRun && (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${settings.lastAutoRun}T00:00:00Z`)) / 86_400_000 < 7) return { ideasSuggested: 0 };
  try {
    const { ideas } = await generateIdeas(await kit(), { focus: settings.focus, useNews: settings.useNews, now, feature: "marketing_auto_suggest" });
    await saveIdeaSettings({ lastAutoRun: today }, "auto-suggest");
    return { ideasSuggested: ideas.length };
  } catch (err: any) {
    console.error("[jobs] Auto-suggest failed:", err?.message || err);
    return { ideasSuggested: 0, autoSuggestError: true };
  }
}

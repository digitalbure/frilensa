import Anthropic from "@anthropic-ai/sdk";
import { metered } from "./aiMeter";
import { AiRefused, audit, gate } from "./marketingAi";
import { fromAnthropicUsage } from "../src/lib/aiCost";

// Writing for the Marketing Brain (drafts and concept suggestions) through the AI orchestrator: `gate("text")` picks
// the provider (Claude, or a ChatGPT-style provider an admin has set up), and a provider that fails hands the job to the
// next switched-on one that still fits the limits. Every call is metered by feature and written to the audit trail by
// name and number only. Idea suggestions stay with Claude (they use its web search) and call `gate` themselves.
// Whatever comes back is only text: the caller parses it and the checks in code still run on it.

export class TextError extends AiRefused {}

export interface TextRequest {
  feature: "marketing_drafts" | "marketing_concepts";
  /** The audit note, e.g. "drafts". */
  note: string;
  system: string;
  user: string;
  /** A JSON schema for the reply. Claude enforces it; other providers are told it and the reply is checked in code. */
  schema: object;
  maxTokens: number;
}
export interface TextResult { text: string; stop: "end" | "refusal" | "cut"; provider: string; model: string }

let claude: Anthropic | null = null;
const anthropic = () => (claude ||= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }));

async function viaClaude(req: TextRequest, model: string): Promise<Omit<TextResult, "provider">> {
  const response: any = await metered({ provider: "anthropic", model, feature: req.feature }, () => anthropic().beta.messages.create({
    model,
    max_tokens: req.maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: req.schema as any } },
    system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: req.user }]
  }), r => ({ model: (r as any).model, ...fromAnthropicUsage((r as any).usage) })).catch((err: unknown) => {
    if (err instanceof Anthropic.AuthenticationError) throw new TextError(503, "The Claude API key on the server was refused.");
    if (err instanceof Anthropic.RateLimitError) throw new TextError(429, "Claude is busy right now. Wait a minute and try again.");
    if (err instanceof Anthropic.BadRequestError) throw new TextError(502, `Claude couldn't take this request: ${err.message}`);
    if (err instanceof Anthropic.APIError) {
      console.error("[marketing text] Anthropic error", err.status, err.message);
      throw new TextError(502, `Claude couldn't be reached (${err.status ? `error ${err.status}` : "no answer"}: ${String(err.message || "").replace(/\s+/g, " ").slice(0, 240)}). Try again in a minute.`);
    }
    throw err;
  });
  return {
    text: (response.content || []).map((c: any) => c.type === "text" ? c.text : "").join(""),
    stop: response.stop_reason === "refusal" ? "refusal" : response.stop_reason === "max_tokens" ? "cut" : "end",
    model: response.model || model
  };
}

/** An OpenAI-compatible chat call (api.openai.com, or any server that speaks the same API via OPENAI_BASE_URL). The model
 *  id is whatever the admin entered, so nothing here names a model. */
async function viaOpenAi(req: TextRequest, model: string): Promise<Omit<TextResult, "provider">> {
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const body = {
    model,
    max_completion_tokens: req.maxTokens,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: `${req.system}\n\nReply with one JSON object only, matching this JSON schema exactly (no other text):\n${JSON.stringify(req.schema)}` },
      { role: "user", content: req.user }
    ]
  };
  const data: any = await metered({ provider: "openai", model, feature: req.feature }, async () => {
    const r = await fetch(`${base}/chat/completions`, {
      method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000)
    }).catch(() => { throw new TextError(502, "The writing service couldn't be reached. Try again in a minute."); });
    const json: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.warn("[marketing text] OpenAI error", r.status, String(json?.error?.message || "").slice(0, 160));
      if (r.status === 401 || r.status === 403) throw new TextError(503, "The ChatGPT key on the server was refused.");
      if (r.status === 429) throw new TextError(429, "ChatGPT is busy right now. Wait a minute and try again.");
      if (r.status === 404 || r.status === 400) throw new TextError(502, `ChatGPT couldn't take this request${json?.error?.message ? `: ${String(json.error.message).replace(/\s+/g, " ").slice(0, 200)}` : ""}. Check the model name under Marketing → AI.`);
      throw new TextError(502, `The writing service couldn't be reached (error ${r.status}). Try again in a minute.`);
    }
    return json;
  }, d => ({ model: d?.model || model, inTokens: Math.max(0, Number(d?.usage?.prompt_tokens || 0) - Number(d?.usage?.prompt_tokens_details?.cached_tokens || 0)), outTokens: Number(d?.usage?.completion_tokens || 0), cacheRead: Number(d?.usage?.prompt_tokens_details?.cached_tokens || 0) }));
  const choice = data?.choices?.[0];
  const refused = Boolean(choice?.message?.refusal) || choice?.finish_reason === "content_filter";
  return { text: String(choice?.message?.content || ""), stop: refused ? "refusal" : choice?.finish_reason === "length" ? "cut" : "end", model: data?.model || model };
}

/**
 * Writes with the first switched-on provider that fits the limits, and falls back to the next when one fails. A reply
 * that is a refusal or cut off is a result, not a failure: the caller explains it, and nothing else is tried.
 */
export async function generateText(req: TextRequest): Promise<TextResult> {
  const plan = await gate("text");
  let last: unknown = null;
  for (const a of plan.attempts) {
    try {
      const out = a.id === "openai" ? await viaOpenAi(req, a.model) : await viaClaude(req, a.model);
      audit({ actor: "admin", kind: "text", provider: a.id, model: out.model, units: 1, estimateMicro: a.estimateMicro, outcome: "done", note: req.note });
      return { ...out, provider: a.id };
    } catch (err) {
      audit({ actor: "admin", kind: "text", provider: a.id, model: a.model, units: 1, estimateMicro: a.estimateMicro, outcome: "failed", note: req.note });
      last = err;
    }
  }
  throw last;
}

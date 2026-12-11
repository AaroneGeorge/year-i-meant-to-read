// One way to call a model: through Netlify AI Gateway with the official SDKs (no keys in code), a token ceiling,
// a deadline that keeps the whole call inside the ~30 s synchronous function limit (11 s an attempt; a retry only
// if 12 s remain), strict JSON, and a ledger row for every attempt.

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { creditsFor } from "../../src/shared/credits.ts";
import type { LedgerRow } from "./gate-core.ts";

export type Provider = "anthropic" | "openai" | "google";

export interface ModelCall<T> {
  task: string;
  lane: string;
  provider: Provider;
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  libraryId?: string | null;
  /** Throws if the parsed JSON is not usable. */
  validate: (raw: unknown) => T;
  /** Longest single attempt. Default 11 s. */
  timeoutMs?: number;
  /** Absolute time (epoch ms) by which the call must be over, attempts and retry included. Default: 24 s from now.
   * Handlers that still have database work to do after the call pass an earlier one. */
  deadline?: number;
}

export const ATTEMPT_MS = 11_000;
const RETRY_NEEDS_MS = 12_000;
const DEFAULT_BUDGET_MS = 24_000;

export interface ModelResult<T> {
  data: T;
  ledger: LedgerRow[];
  model: string;
  tokensIn: number;
  tokensOut: number;
  credits: number;
  ms: number;
}

export class ModelError extends Error {
  constructor(
    message: string,
    public ledger: LedgerRow[],
  ) {
    super(message);
  }
}

let anthropic: Anthropic | null = null;
let openai: OpenAI | null = null;
let google: any = null;

export function gatewayReady(): boolean {
  return Boolean(process.env.ANTHROPIC_BASE_URL || process.env.NETLIFY_AI_GATEWAY_URL);
}

/** Pull the first JSON object out of a model reply (tolerates code fences and a stray sentence). */
export function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
    throw new Error("no JSON in reply");
  }
}

async function once(call: ModelCall<unknown>, signal: AbortSignal) {
  if (call.provider === "anthropic") {
    anthropic ??= new Anthropic();
    const m = await anthropic.messages.create(
      {
        model: call.model,
        max_tokens: call.maxTokens,
        // Short structured tasks: no extended thinking, so the whole token ceiling goes to the answer.
        // (Sonnet 5.5 spells "off" as between_tools; Haiku 5.5 as disabled.)
        thinking: call.model.startsWith("claude-sonnet") ? { type: "between_tools" } : { type: "disabled" },
        system: call.system,
        messages: [{ role: "user", content: call.user }],
      },
      { signal, maxRetries: 0 },
    );
    const text = m.content.map((c) => (c.type === "text" ? c.text : "")).join("");
    return { text, model: m.model, tokensIn: m.usage.input_tokens, tokensOut: m.usage.output_tokens };
  }
  if (call.provider === "google") {
    // Loaded on first use: only the sample's third voice calls Gemini.
    const { GoogleGenAI } = await import("@google/genai");
    google ??= new GoogleGenAI({});
    const r: any = await google.models.generateContent({
      model: call.model,
      contents: call.user,
      config: { systemInstruction: call.system, maxOutputTokens: call.maxTokens, responseMimeType: "application/json", abortSignal: signal },
    });
    const u = r.usageMetadata ?? {};
    // Thinking tokens are billed as output.
    return { text: String(r.text ?? ""), model: call.model, tokensIn: u.promptTokenCount ?? 0, tokensOut: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
  }
  openai ??= new OpenAI();
  const r = await openai.chat.completions.create(
    {
      model: call.model,
      max_completion_tokens: call.maxTokens,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: call.system },
        { role: "user", content: call.user },
      ],
    },
    { signal, maxRetries: 0 },
  );
  return {
    text: r.choices[0]?.message?.content ?? "",
    model: r.model,
    tokensIn: r.usage?.prompt_tokens ?? 0,
    tokensOut: r.usage?.completion_tokens ?? 0,
  };
}

export async function callModel<T>(call: ModelCall<T>): Promise<ModelResult<T>> {
  const ledger: LedgerRow[] = [];
  let lastErr: unknown = null;
  const deadline = call.deadline ?? Date.now() + DEFAULT_BUDGET_MS;
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = deadline - Date.now();
    if (attempt > 0 && left < RETRY_NEEDS_MS) break;
    const budget = Math.min(call.timeoutMs ?? ATTEMPT_MS, left - 300);
    if (budget < 2_000) {
      lastErr ??= new Error("no time left before the deadline");
      break;
    }
    const t0 = Date.now();
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), budget);
    let tokensIn = 0;
    let tokensOut = 0;
    let model = call.model;
    try {
      const r = await once(call as ModelCall<unknown>, ac.signal);
      tokensIn = r.tokensIn;
      tokensOut = r.tokensOut;
      model = r.model || call.model;
      let parsed: unknown;
      try {
        parsed = extractJson(r.text);
      } catch {
        throw new Error(`no JSON in reply (${tokensOut} tokens): ${r.text.slice(0, 160)}`);
      }
      const data = call.validate(parsed);
      const ms = Date.now() - t0;
      const credits = creditsFor(model, tokensIn, tokensOut);
      ledger.push(row(call, model, tokensIn, tokensOut, credits, ms, true));
      return { data, ledger, model, tokensIn, tokensOut, credits, ms };
    } catch (e) {
      lastErr = e;
      const ms = Date.now() - t0;
      // A failed attempt still costs whatever tokens came back. An attempt we cut off returned no usage, so it is
      // charged pessimistically: the prompt's rough token count in, the full ceiling out.
      const aborted = ac.signal.aborted && tokensIn === 0;
      const estIn = aborted ? Math.ceil((call.system.length + call.user.length) / 4) : tokensIn;
      const estOut = aborted ? call.maxTokens : tokensOut;
      ledger.push(row(call, model, estIn, estOut, safeCredits(model, estIn, estOut), ms, false));
    } finally {
      clearTimeout(timer);
    }
  }
  throw new ModelError(`${call.task} failed: ${String((lastErr as Error)?.message ?? lastErr).slice(0, 200)}`, ledger);
}

function safeCredits(model: string, i: number, o: number) {
  try {
    return creditsFor(model, i, o);
  } catch {
    return 0;
  }
}

function row(call: ModelCall<unknown>, model: string, tin: number, tout: number, credits: number, ms: number, ok: boolean): LedgerRow {
  return {
    task: call.task,
    lane: call.lane,
    provider: call.provider,
    model: model.replace(/-\d{4}-\d{2}-\d{2}$/, ""),
    tokens_in: tin,
    tokens_out: tout,
    credits,
    ms,
    ok,
    library_id: call.libraryId ?? null,
    created_at: new Date().toISOString(),
  };
}

// One way to call a model: through Netlify AI Gateway with the official SDKs (no keys in code), a token ceiling,
// a 20-second timeout, one retry, strict JSON, and a ledger row for every attempt.

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { creditsFor } from "../../src/shared/credits.ts";
import type { LedgerRow } from "./gate-core.ts";

export type Provider = "anthropic" | "openai";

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
  timeoutMs?: number;
}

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
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), call.timeoutMs ?? 20_000);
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
      // A failed attempt still costs whatever tokens came back.
      ledger.push(row(call, model, tokensIn, tokensOut, safeCredits(model, tokensIn, tokensOut), ms, false));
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

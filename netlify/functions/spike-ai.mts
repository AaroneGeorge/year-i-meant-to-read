import type { Config } from "@netlify/functions";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { GoogleGenAI } from "@google/genai";
import { denied } from "../lib/spike-auth.mts";

const PROMPT = 'Sort these titles into 2 topics. Reply with JSON only: {"topics":[{"name":"...","ids":[1]}]}\n1. Rust ownership explained\n2. Postgres lock monitoring\n3. Learning Rust lifetimes\n4. Advisory locks in Postgres';

async function timed(fn: () => Promise<any>) {
  const t = Date.now();
  try { const r = await fn(); return { ok: true, ms: Date.now() - t, ...r }; }
  catch (e: any) { return { ok: false, ms: Date.now() - t, error: String(e?.status ?? "") + " " + String(e?.message ?? e).slice(0, 400) }; }
}

export default async (req: Request) => {
  const d = denied(req); if (d) return d;
  const only = new URL(req.url).searchParams.get("only");
  const env = {
    anthropic: !!process.env.ANTHROPIC_BASE_URL, openai: !!process.env.OPENAI_BASE_URL,
    gemini: !!process.env.GOOGLE_GEMINI_BASE_URL, gateway: !!process.env.NETLIFY_AI_GATEWAY_URL,
  };
  const out: Record<string, unknown> = { env };
  const jobs: Record<string, () => Promise<any>> = {
    haiku: async () => {
      const m = await new Anthropic().messages.create({ model: "claude-haiku-5-5", max_tokens: 200, messages: [{ role: "user", content: PROMPT }] });
      return { model: m.model, usage: m.usage, text: m.content.map((c: any) => c.text ?? "").join("").slice(0, 300) };
    },
    nano: async () => {
      const r = await new OpenAI().chat.completions.create({ model: "gpt-5.4-nano", max_completion_tokens: 400, messages: [{ role: "user", content: PROMPT }] } as any);
      return { model: r.model, usage: r.usage, text: r.choices[0]?.message?.content?.slice(0, 300) };
    },
    gemini: async () => {
      const r: any = await new GoogleGenAI({}).models.generateContent({ model: "gemini-3.1-flash-lite", contents: PROMPT });
      return { model: r.modelVersion, usage: r.usageMetadata, text: String(r.text ?? "").slice(0, 300) };
    },
    sonnet: async () => {
      const m = await new Anthropic().messages.create({ model: "claude-sonnet-5-5", max_tokens: 120, messages: [{ role: "user", content: "Reply with the single word: ok" }] });
      return { model: m.model, usage: m.usage, text: m.content.map((c: any) => c.text ?? "").join("") };
    },
  };
  const names = only ? only.split(",") : ["haiku", "nano", "gemini"];
  await Promise.all(names.map(async (n) => { out[n] = await timed(jobs[n]); }));
  return Response.json(out);
};

export const config: Config = { path: "/api/spike/ai", rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] } };

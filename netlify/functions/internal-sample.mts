// Generates the sample's model outputs once, on a deploy preview, through the same task code visitors use.
// scripts/make-sample.ts calls it step by step and writes seed/sample.json. Never available in production.
import type { Config, Context } from "@netlify/functions";
import { parsePaste } from "../../src/shared/parse.ts";
import { json, NOT_FOUND, readJson } from "../lib/http.ts";
import { runPasteModels } from "../lib/paste.ts";
import { assignTopics, extractLearned, pickWithProvider, proposeTopics, rewriteLetter, sortIntoColumns, writeLetter, writeMonthLines } from "../lib/tasks.ts";
import { ModelError } from "../lib/ai.ts";
import { runQueries } from "../lib/db.ts";
import { SAMPLE_QUERIES } from "../../src/queries.ts";

export default async (req: Request, context: Context) => {
  const key = process.env.SAMPLE_KEY;
  if (!key || req.headers.get("x-sample-key") !== key || context.deploy?.context === "production") return NOT_FOUND();
  if (req.method !== "POST") return NOT_FOUND();
  const { step, payload: p } = await readJson(req, 400_000);
  const lane = "sample";
  try {
    switch (step) {
      case "topic_names":
        return json(await proposeTopics(p.items, { lane, min: p.min ?? 8, max: p.max ?? 12 }));
      case "assign":
        return json(await assignTopics(p.items, p.topics, { lane, task: "sample_assign" }));
      case "picks":
        return json(await pickWithProvider(p.provider, p.items, p.want ?? 12, p.context, { lane, task: `sample_picks_${p.provider}` }));
      case "months":
        return json(await writeMonthLines(p.months, { lane }));
      case "learned":
        return json(await extractLearned(p.highlights, p.unread, { lane }));
      case "letter":
        return json(await writeLetter(p.facts, { lane }));
      case "voice":
        return json(await rewriteLetter(p.letter, p.voice, { lane }));
      case "proof":
        return json(await sortIntoColumns(p.items, p.columns, lane));
      case "snapshot":
        return json(await runQueries(SAMPLE_QUERIES, "sample"));
      case "paste": {
        const parsed = parsePaste(p.text);
        if (parsed.errors.length) return json({ error: parsed.errors }, 400);
        return json(await runPasteModels(parsed.items, lane));
      }
    }
  } catch (e) {
    return json({ error: String((e as Error).message), ledger: e instanceof ModelError ? e.ledger : [] }, 502);
  }
  return NOT_FOUND();
};

export const config: Config = { path: "/api/internal/sample" };

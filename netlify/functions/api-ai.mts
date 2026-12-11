// /api/ai/*: every route that calls a model. One function, so one rate-limit rule covers all of them.
import type { Config, Context } from "@netlify/functions";
import { parsePaste } from "../../src/shared/parse.ts";
import { PASTE_QUERIES } from "../../src/queries.ts";
import { ModelError, gatewayReady } from "../lib/ai.ts";
import { dbPool, deleteExpired, inTransaction, runQueries, writeLedger } from "../lib/db.ts";
import { openGate } from "../lib/gate.ts";
import { json, NOT_FOUND, readJson } from "../lib/http.ts";
import { newId } from "../lib/ids.ts";
import { PASTE_ESTIMATE, runPasteModels } from "../lib/paste.ts";
import { insertPile, statelessResults } from "../lib/pile.ts";
import { PROOF } from "../lib/proof-data.ts";
import { sortIntoColumns } from "../lib/tasks.ts";

const PROOF_ESTIMATE = 0.03;

export default async (req: Request, context: Context) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const route = new URL(req.url).pathname.replace(/^\/api\/ai\//, "");
  if (route === "proof") return proof(context);
  if (route === "paste") return paste(req, context);
  return NOT_FOUND();
};

/** "Run it again, live": the twelve sample titles through Claude, no database, its own small daily budget. */
async function proof(context: Context) {
  const gate = await openGate(context);
  const v = gate.core.checkAi("proof", gate.ip, "proof", PROOF_ESTIMATE);
  if (!v.ok || !gatewayReady()) {
    return json({ mode: "recorded", reason: v.reason ?? "gateway", message: v.message ?? "The live run is not available right now." });
  }
  gate.core.countIp(gate.ip, "proof");
  try {
    const r = await sortIntoColumns(PROOF.items, PROOF.columns, "proof");
    gate.core.chargeAi("proof", r.credits);
    gate.core.queueLedger(r.ledger);
    await gate.save();
    const moved = PROOF.items.filter((i) => r.data.assign[i.id] !== PROOF.recorded.assign[i.id]).map((i) => i.id);
    return json({ mode: "live", assign: r.data.assign, moved, model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, credits: r.credits, ms: r.ms, at: new Date().toISOString() });
  } catch (e) {
    console.error("proof", e instanceof Error ? e.message : e);
    if (e instanceof ModelError) {
      gate.core.chargeAi("proof", e.ledger.reduce((s, x) => s + x.credits, 0));
      gate.core.queueLedger(e.ledger);
    }
    await gate.save().catch(() => {});
    return json({ mode: "recorded", reason: "model", message: "The live run did not come back clean, so this is the recorded one." });
  }
}

/** A pasted pile: both providers in parallel, stored in Netlify Database when a wake window is available. */
async function paste(req: Request, context: Context) {
  let body: any;
  try {
    body = await readJson(req);
  } catch {
    return json({ error: "Could not read that paste." }, 400);
  }
  const parsed = parsePaste(String(body?.text ?? ""));
  if (parsed.errors.length) return json({ error: parsed.errors[0], notes: parsed.notes }, 400);

  const gate = await openGate(context);
  const ai = gate.core.checkAi("public", gate.ip, "paste", PASTE_ESTIMATE);
  if (!ai.ok || !gatewayReady()) {
    return json({ mode: "recorded", reason: ai.reason ?? "gateway", message: ai.message ?? "Live runs are not available right now." }, 200);
  }
  const db = gate.core.checkDb(null, null);
  gate.core.countIp(gate.ip, "paste");

  // Wake the database while the models think, so the wake hides behind model latency.
  // getDatabase() throws synchronously when no database is configured, so call it inside the chain.
  const warm = db.ok
    ? Promise.resolve()
        .then(() => dbPool().query("SELECT 1"))
        .then(() => true, (e) => (console.error("db warm", e instanceof Error ? e.message : e), false))
    : Promise.resolve(false);

  let models;
  try {
    models = await runPasteModels(parsed.items, "public");
  } catch (e) {
    console.error("paste models", e instanceof Error ? e.message : e);
    if (e instanceof ModelError) {
      gate.core.chargeAi("public", e.ledger.reduce((s, x) => s + x.credits, 0));
      gate.core.queueLedger(e.ledger);
    }
    await gate.save().catch(() => {});
    return json({ error: "The sort did not come back clean. Nothing was saved. Try again." }, 502);
  }
  gate.core.chargeAi("public", models.credits);

  const pileInput = { items: models.items, sort: models.sort, picks: models.picks, ledger: models.ledger };
  let mode: "stored" | "stateless" = "stateless";
  let libraryId: string | null = null;
  let results: any = null;
  let note: string | null = null;

  if (db.ok && (await warm)) {
    try {
      libraryId = newId("y");
      const id = libraryId;
      await inTransaction(async (c) => {
        await deleteExpired(c);
        await insertPile(c, { libraryId: id, ...pileInput });
        await writeLedger(gate.core.takePending(), c);
      });
      results = await runQueries(PASTE_QUERIES, libraryId);
      gate.core.touchDb(Boolean(db.newWindow));
      mode = "stored";
    } catch (e) {
      console.error("paste store failed", e);
      libraryId = null;
      note = "The database did not answer, so this recap lives only on this page.";
    }
  } else {
    note = db.message ?? "The database is resting, so this recap lives only on this page.";
  }
  if (mode === "stateless") {
    gate.core.queueLedger(models.ledger);
    results = statelessResults(pileInput);
  }
  await gate.save();

  return json({
    mode,
    libraryId,
    note,
    notes: parsed.notes,
    secondOpinion: Boolean(models.picks.openai),
    topics: models.sort.topics,
    items: models.items.map((i) => ({ ...i, topic: models.sort.assign[i.id] ?? null })),
    results,
  });
}

export const config: Config = {
  path: "/api/ai/*",
  rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

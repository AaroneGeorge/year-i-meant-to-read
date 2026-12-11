// /api/ai/*: every route that calls a model. One function, so one rate-limit rule covers all of them.
import type { Config, Context } from "@netlify/functions";
import { parsePaste } from "../../src/shared/parse.ts";
import { PASTE_QUERIES } from "../../src/queries.ts";
import { ModelError, gatewayReady } from "../lib/ai.ts";
import { dbPool, deleteExpired, inTransaction, runQueries, writeLedger } from "../lib/db.ts";
import { openGate, type Gate } from "../lib/gate.ts";
import type { GateCore, LedgerRow } from "../lib/gate-core.ts";
import { json, NOT_FOUND, readJson } from "../lib/http.ts";
import { newId } from "../lib/ids.ts";
import { PASTE_ESTIMATE, runPasteModels } from "../lib/paste.ts";
import { insertPile, statelessResults } from "../lib/pile.ts";
import { PROOF } from "../lib/proof-data.ts";
import { PROOF_RUN_CREDITS } from "../lib/schedule.ts";
import { sortIntoColumns } from "../lib/tasks.ts";

const PROOF_ESTIMATE = PROOF_RUN_CREDITS;

export default async (req: Request, context: Context) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const route = new URL(req.url).pathname.replace(/^\/api\/ai\//, "");
  if (route === "proof") return proof(context);
  if (route === "paste") return paste(req, context);
  return NOT_FOUND();
};

/** Sum of credits in a set of ledger rows. */
const spent = (rows: LedgerRow[]) => rows.reduce((t, r) => t + r.credits, 0);

/** Reconcile after a model call: replace the reserved estimate with the real cost and queue the ledger rows.
 * Never fails the response: a lost reconcile only leaves the (pessimistic) estimate in place. */
async function settle(gate: Gate, lane: "proof" | "public", estimate: number, rows: LedgerRow[], extra?: (c: GateCore) => void) {
  await gate
    .commit((c) => {
      c.chargeAi(lane, spent(rows) - estimate);
      c.queueLedger(rows);
      extra?.(c);
    })
    .catch((e) => console.error("gate settle", e instanceof Error ? e.message : e));
}

/** "Run it again, live": the twelve sample titles through Claude, no database, its own small daily budget that
 * opens by the hour. When it is refused the page shows the recording, labelled as such. */
async function proof(context: Context) {
  const t0 = Date.now();
  const gate = await openGate(context);
  if (!gatewayReady()) return json({ mode: "recorded", reason: "gateway" });
  // Reserve before calling: count the visitor and charge the estimate in one saved write.
  const v = await gate.commit((c) => {
    const v = c.checkAi("proof", gate.ip, "proof", PROOF_ESTIMATE);
    if (v.ok) {
      c.countIp(gate.ip, "proof");
      c.chargeAi("proof", PROOF_ESTIMATE);
    }
    return v;
  });
  if (!v.ok) return json({ mode: "recorded", reason: v.reason });
  try {
    const r = await sortIntoColumns(PROOF.items, PROOF.columns, "proof", t0 + 22_000);
    await settle(gate, "proof", PROOF_ESTIMATE, r.ledger);
    const moved = PROOF.items.filter((i) => r.data.assign[i.id] !== PROOF.recorded.assign[i.id]).map((i) => i.id);
    return json({ mode: "live", assign: r.data.assign, moved, model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, credits: r.credits, ms: r.ms, at: new Date().toISOString() });
  } catch (e) {
    console.error("proof", e instanceof Error ? e.message : e);
    await settle(gate, "proof", PROOF_ESTIMATE, e instanceof ModelError ? e.ledger : []);
    return json({ mode: "recorded", reason: "model" });
  }
}

/** A pasted pile: both providers in parallel, stored in Netlify Database when a wake window is available. */
async function paste(req: Request, context: Context) {
  const t0 = Date.now();
  let body: any;
  try {
    body = await readJson(req);
  } catch {
    return json({ error: "Could not read that paste." }, 400);
  }
  const parsed = parsePaste(String(body?.text ?? ""));
  if (parsed.errors.length) return json({ error: parsed.errors[0], notes: parsed.notes }, 400);

  const gate = await openGate(context);
  if (!gatewayReady()) return json({ mode: "recorded", reason: "gateway", message: "Live runs are not available right now." });
  // Reserve in one write: the visitor's paste, the estimated credits, and (if one is needed) a wake window.
  const r0 = await gate.commit((c) => {
    const ai = c.checkAi("public", gate.ip, "paste", PASTE_ESTIMATE);
    if (!ai.ok) return { ai, db: null };
    c.countIp(gate.ip, "paste");
    c.chargeAi("public", PASTE_ESTIMATE);
    const db = c.checkDb(gate.ip, null);
    if (db.ok) c.touchDb(Boolean(db.newWindow), gate.ip);
    return { ai, db, pending: db.ok ? c.takePending() : [] };
  });
  if (!r0.ai.ok) return json({ mode: "recorded", reason: r0.ai.reason, message: r0.ai.message ?? "Live runs are not available right now." });
  const db = r0.db!;
  const pending = r0.pending ?? [];

  // Wake the database while the models think, so the wake hides behind model latency.
  // getDatabase() throws synchronously when no database is configured, so call it inside the chain.
  const warm = db.ok
    ? Promise.resolve()
        .then(() => dbPool().query("SELECT 1"))
        .then(() => true, (e) => (console.error("db warm", e instanceof Error ? e.message : e), false))
    : Promise.resolve(false);

  let models;
  try {
    // Leave about 6 s of the ~30 s function limit for storing and querying the pile.
    models = await runPasteModels(parsed.items, "public", t0 + 22_000);
  } catch (e) {
    console.error("paste models", e instanceof Error ? e.message : e);
    await settle(gate, "public", PASTE_ESTIMATE, e instanceof ModelError ? e.ledger : [], (c) => c.queueLedger(pending));
    return json({ error: "The sort did not come back clean. Nothing was saved. Try again." }, 502);
  }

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
        await writeLedger(pending, c);
      });
      results = await runQueries(PASTE_QUERIES, libraryId);
      mode = "stored";
    } catch (e) {
      console.error("paste store failed", e);
      libraryId = null;
      note = "The database did not answer, so this recap lives only on this page.";
    }
  } else {
    note = db.message ?? "The database is resting, so this recap lives only on this page.";
  }
  if (mode === "stateless") results = statelessResults(pileInput);
  // Real cost replaces the estimate. Stored piles already wrote their ledger rows; otherwise queue them (and any
  // older rows this request took) for the next request that reaches the database.
  await gate
    .commit((c) => {
      c.chargeAi("public", models.credits - PASTE_ESTIMATE);
      if (mode === "stateless") c.queueLedger([...pending, ...models.ledger]);
    })
    .catch((e) => console.error("gate settle", e instanceof Error ? e.message : e));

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

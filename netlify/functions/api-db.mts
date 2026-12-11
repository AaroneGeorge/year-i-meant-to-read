// /api/db/*: every route that touches Netlify Database. One function, so one rate-limit rule covers all of them.
import type { Config, Context } from "@netlify/functions";
import { purgeCache } from "@netlify/functions";
import { LET_GO_SQL, PASTE_QUERIES, QUERIES, type QueryName } from "../../src/queries.ts";
import type { KeepsakeSnapshot, KeptItem } from "../../src/shared/types.ts";
import { ModelError } from "../lib/ai.ts";
import { dbPool, inTransaction, runQueries, runQuery, writeLedger } from "../lib/db.ts";
import { openGate, type Gate } from "../lib/gate.ts";
import type { LedgerRow } from "../lib/gate-core.ts";
import { json, NOT_FOUND, readJson } from "../lib/http.ts";
import { hashToken, newId, newToken, validId } from "../lib/ids.ts";
import { writeLetter, type LetterFacts } from "../lib/tasks.ts";

export default async (req: Request, context: Context) => {
  const parts = new URL(req.url).pathname.replace(/^\/api\/db\//, "").split("/").filter(Boolean);
  try {
    if (req.method === "GET" && parts[0] === "query" && parts.length === 3) return await liveQuery(parts[1], parts[2], context);
    if (req.method === "GET" && parts[0] === "pile" && parts.length === 2) return await readPile(parts[1], context);
    if (req.method === "POST" && parts[0] === "letgo" && parts.length === 2) return await letGo(parts[1], req, context);
    if (req.method === "POST" && parts[0] === "keepsake" && parts[2] === "delete") return await deleteKeepsake(parts[1], req, context);
  } catch (e) {
    console.error("api-db", parts.join("/"), e);
    return json({ mode: "resting", message: "The database did not answer. Nothing changed. Try again in a minute." }, 503);
  }
  return NOT_FOUND();
};

/** Open the gate for a database call; on refusal, the caller keeps showing stored results. */
async function dbGate(context: Context, action: "live" | "letgo" | null) {
  const gate = await openGate(context);
  const v = gate.core.checkDb(action ? gate.ip : null, action);
  return { gate, v };
}

async function touched(gate: Gate, newWindow: boolean | undefined) {
  gate.core.touchDb(Boolean(newWindow));
  const pending = gate.core.takePending();
  if (pending.length) await writeLedger(pending).catch(() => gate.core.queueLedger(pending));
  await gate.save();
}

/** "Run it live" in the query drawer. Cached at the edge for 30 seconds. */
async function liveQuery(lib: string, name: string, context: Context) {
  if (lib !== "sample" && !validId("y", lib)) return NOT_FOUND();
  const def = QUERIES[name as QueryName];
  if (!def || !def.live) return NOT_FOUND();
  const { gate, v } = await dbGate(context, "live");
  if (!v.ok) return json({ mode: "resting", message: v.message });
  gate.core.countIp(gate.ip, "live");
  const r = await runQuery(def.name, lib);
  await touched(gate, v.newWindow);
  return json({ mode: "live", wokeDb: Boolean(v.newWindow), ...r }, 200, {
    "Netlify-CDN-Cache-Control": "public, durable, max-age=30",
    "Netlify-Cache-Tag": `q-${lib}`,
  });
}

/** A pasted pile, read back from the database. */
async function readPile(id: string, context: Context) {
  if (!validId("y", id)) return NOT_FOUND();
  const { gate, v } = await dbGate(context, null);
  if (!v.ok) return json({ mode: "resting", message: v.message });
  const lib = await dbPool().query(`SELECT let_go_at, expires_at FROM libraries WHERE id = $1 AND kind = 'paste'`, [id]);
  if (!lib.rows.length) {
    await touched(gate, v.newWindow);
    return json({ mode: "gone", message: "This pile is not here. Pasted piles are deleted after 7 days, or when you let them go." }, 404);
  }
  const results = await runQueries([...PASTE_QUERIES, "pile"], id);
  const k = await dbPool().query(`SELECT id, serial FROM keepsakes WHERE library_id = $1 AND deleted_at IS NULL ORDER BY serial DESC LIMIT 1`, [id]);
  await touched(gate, v.newWindow);
  return json({ mode: "stored", libraryId: id, letGoAt: lib.rows[0].let_go_at, keepsake: k.rows[0] ?? null, results });
}

function templateLetter(f: LetterFacts): string {
  const top = f.topTopics[0];
  return [
    "Dear January,",
    `You saved ${f.saved} things for later.${top ? ` ${top.name} took the most room, ${top.saved} of them.` : ""} Later turned out to be a busy month, every month.`,
    `Today I kept ${f.kept.length} and let the other ${f.letGo} go. They were good intentions, not debts. The ones I kept are the ones I still want to read.`,
    "December",
  ].join("\n\n");
}

/** The ritual on a pasted pile: one transaction deletes what was let go and numbers the keepsake. */
async function letGo(id: string, req: Request, context: Context) {
  if (!validId("y", id)) return NOT_FOUND();
  const body = await readJson(req).catch(() => ({}));
  const { gate, v } = await dbGate(context, "letgo");
  if (!v.ok) return json({ mode: "resting", message: v.message });
  gate.core.countIp(gate.ip, "letgo");

  const lib = await dbPool().query(`SELECT let_go_at FROM libraries WHERE id = $1 AND kind = 'paste'`, [id]);
  if (!lib.rows.length) return json({ mode: "gone", message: "This pile is not here any more." }, 404);
  if (lib.rows[0].let_go_at) {
    const k = await dbPool().query(`SELECT id FROM keepsakes WHERE library_id = $1 ORDER BY serial DESC LIMIT 1`, [id]);
    await touched(gate, v.newWindow);
    return json({ mode: "done", message: "You already let this pile go.", keepsakeId: k.rows[0]?.id ?? null }, 409);
  }
  const r = await runQueries(["hero", "topics", "jury_agreement", "ledger", "pile"], id);
  const all = r.pile.rows as Array<{ id: string; title: string; url: string | null; domain: string | null }>;
  const ids = new Set(all.map((x) => x.id));
  const jury = r.jury_agreement.rows as any[];
  const wanted: string[] = Array.isArray(body?.keep) ? body.keep.map(String).filter((x: string) => ids.has(x)) : [];
  const keepIds = [...new Set(wanted.length ? wanted : jury.map((j) => j.item_id))].slice(0, 3);
  const byId = new Map(all.map((x) => [x.id, x]));
  const juryById = new Map(jury.map((j) => [j.item_id, j]));
  const kept: KeptItem[] = keepIds.map((k) => {
    const it = byId.get(k)!;
    const j = juryById.get(k);
    return { id: k, title: it.title, url: it.url, domain: it.domain, reason: j ? j.claude_reason ?? j.gpt_reason : null, verdict: j?.verdict ?? "claude" };
  });
  const hero = r.hero.rows[0] as any;
  const topics = (r.topics.rows as any[]).map((t) => ({ name: t.name, saved: t.saved, opened: t.opened }));
  const facts: LetterFacts = { saved: hero.saved, opened: hero.opened, topTopics: topics.slice(0, 4), kept: kept.map((k) => k.title), letGo: hero.saved - kept.length };

  let letter = templateLetter(facts);
  let letterSource: "model" | "template" = "template";
  let letterLedger: LedgerRow[] = [];
  const ai = gate.core.checkAi("public", gate.ip, "letgo", 0.02);
  if (ai.ok) {
    try {
      const l = await writeLetter(facts, { lane: "public", libraryId: id });
      letter = l.data.letter;
      letterSource = "model";
      letterLedger = l.ledger;
      gate.core.chargeAi("public", l.credits);
    } catch (e) {
      if (e instanceof ModelError) letterLedger = e.ledger;
    }
  }

  const keepsakeId = newId("k");
  const token = newToken();
  const snapshot: KeepsakeSnapshot = {
    kind: "paste",
    saved: hero.saved,
    opened: hero.opened,
    deleted: 0,
    topics,
    kept,
    ledger: [...(r.ledger.rows as any[]), ...letterLedger],
    letterSource,
    createdAt: new Date().toISOString(),
  };
  const out = await inTransaction(async (c) => {
    await c.query(LET_GO_SQL.mark, [id, keepIds]);
    const del = await c.query(LET_GO_SQL.del, [id]);
    snapshot.deleted = del.rows.length;
    const k = await c.query(LET_GO_SQL.keepsake, [keepsakeId, id, JSON.stringify(snapshot), letter, hashToken(token)]);
    await c.query(`UPDATE libraries SET let_go_at = now() WHERE id = $1`, [id]);
    await writeLedger(letterLedger, c);
    return { deleted: del.rows.length, serial: k.rows[0].serial as number };
  });
  await touched(gate, v.newWindow);
  return json({
    mode: "done",
    deleted: out.deleted,
    serial: out.serial,
    keepsakeId,
    deleteToken: token,
    kept,
    letterSource,
    sql: [LET_GO_SQL.mark, LET_GO_SQL.del, LET_GO_SQL.keepsake],
  });
}

async function deleteKeepsake(id: string, req: Request, context: Context) {
  if (!validId("k", id)) return NOT_FOUND();
  const body = await readJson(req).catch(() => ({}));
  const token = String(body?.token ?? "");
  if (!token) return json({ error: "The delete link is incomplete." }, 400);
  // Taking your own page down always runs: it is token-checked, rare, and a privacy promise. The gate only records
  // the database wake; the function's rate-limit rule still applies.
  const gate = await openGate(context);
  const woke = !gate.core.isAwake();
  const r = await dbPool().query(
    `UPDATE keepsakes SET deleted_at = now(), snapshot = '{}'::jsonb, letter = ''
     WHERE id = $1 AND delete_token_hash = $2 AND deleted_at IS NULL RETURNING serial`,
    [id, hashToken(token)],
  );
  await touched(gate, woke);
  if (!r.rows.length) return json({ error: "That link does not match this page, or the page is already gone." }, 403);
  await purgeCache({ tags: [`k-${id}`] }).catch((e) => console.error("purge", e));
  return json({ mode: "deleted", serial: r.rows[0].serial });
}

export const config: Config = {
  path: "/api/db/*",
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

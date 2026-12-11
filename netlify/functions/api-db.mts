// /api/db/*: every route that touches Netlify Database. One function, so one rate-limit rule covers all of them.
import type { Config, Context } from "@netlify/functions";
import { purgeCache } from "@netlify/functions";
import { LET_GO_SQL, PASTE_QUERIES, QUERIES, type QueryName } from "../../src/queries.ts";
import type { KeepsakeSnapshot, KeptItem } from "../../src/shared/types.ts";
import { ModelError } from "../lib/ai.ts";
import { dbPool, inTransaction, runQueries, runQuery, writeLedger } from "../lib/db.ts";
import { openGate, type Gate } from "../lib/gate.ts";
import type { GateCore, LedgerRow } from "../lib/gate-core.ts";
import { json, NOT_FOUND, readJson } from "../lib/http.ts";
import { deleteToken, hashToken, newId, validDeleteToken, validId } from "../lib/ids.ts";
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

const NOT_EXPIRED = `(expires_at IS NULL OR expires_at > now())`;

/**
 * Reserve a database call in one saved gate write: check the visitor and the day, count the visitor's action, open
 * a wake window if one is needed (charged to the day and to the visitor), and take any ledger rows queued while the
 * database slept. On refusal the caller keeps showing stored results.
 */
async function dbGate(context: Context, action: "live" | "letgo" | null, extra?: (c: GateCore, gate: Gate) => unknown) {
  const gate = await openGate(context);
  const r = await gate.commit((c) => {
    const v = c.checkDb(gate.ip, action);
    if (!v.ok) return { v, pending: [] as LedgerRow[], extra: undefined as unknown };
    const more = extra?.(c, gate);
    if (action) c.countIp(gate.ip, action);
    c.touchDb(Boolean(v.newWindow), gate.ip);
    return { v, pending: c.takePending(), extra: more };
  });
  return { gate, ...r };
}

/** Write the ledger rows a request took from the queue; if the write fails, put them back. */
async function flush(gate: Gate, pending: LedgerRow[]) {
  if (!pending.length) return;
  await writeLedger(pending).catch(() =>
    gate.commit((c) => c.queueLedger(pending)).catch((e) => console.error("gate requeue", e instanceof Error ? e.message : e)),
  );
}

/** "Run it live" in the query drawer. Cached at the edge for 30 seconds. */
async function liveQuery(lib: string, name: string, context: Context) {
  if (lib !== "sample" && !validId("y", lib)) return NOT_FOUND();
  const def = QUERIES[name as QueryName];
  if (!def || !def.live) return NOT_FOUND();
  const { gate, v, pending } = await dbGate(context, "live");
  if (!v.ok) return json({ mode: "resting", message: v.message });
  const r = await runQuery(def.name, lib);
  await flush(gate, pending);
  return json({ mode: "live", wokeDb: Boolean(v.newWindow), ...r }, 200, {
    "Netlify-CDN-Cache-Control": "public, durable, max-age=30",
    "Netlify-Cache-Tag": `q-${lib}`,
  });
}

/** A pasted pile, read back from the database. Cached at the edge for a minute (purged when the pile is let go),
 * so a page left open and reloading does not wake the database again and again. */
async function readPile(id: string, context: Context) {
  if (!validId("y", id)) return NOT_FOUND();
  const { gate, v, pending } = await dbGate(context, null);
  if (!v.ok) return json({ mode: "resting", message: v.message });
  const lib = await dbPool().query(`SELECT let_go_at FROM libraries WHERE id = $1 AND kind = 'paste' AND ${NOT_EXPIRED}`, [id]);
  if (!lib.rows.length) {
    await flush(gate, pending);
    return json({ mode: "gone", message: "This pile is not here. Pasted piles are deleted after 7 days, or when you let them go." }, 404);
  }
  const results = await runQueries([...PASTE_QUERIES, "pile"], id);
  const k = await dbPool().query(`SELECT id, serial FROM keepsakes WHERE library_id = $1 AND deleted_at IS NULL ORDER BY serial DESC LIMIT 1`, [id]);
  await flush(gate, pending);
  return json({ mode: "stored", libraryId: id, letGoAt: lib.rows[0].let_go_at, keepsake: k.rows[0] ?? null, results }, 200, {
    "Netlify-CDN-Cache-Control": "public, durable, max-age=60",
    "Netlify-Cache-Tag": `p-${id}`,
  });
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
  const t0 = Date.now();
  // One reservation: the let-go itself, and (asked before the let-go is counted) whether the letter may use a model.
  const { gate, v, pending, extra } = await dbGate(context, "letgo", (c, g) => {
    const ai = c.checkAi("public", g.ip, "letgo", LETTER_ESTIMATE);
    if (ai.ok) c.chargeAi("public", LETTER_ESTIMATE);
    return ai.ok;
  });
  if (!v.ok) return json({ mode: "resting", message: v.message });
  const letterReserved = Boolean(extra);
  const release = () => (letterReserved ? settleLetter(gate, []) : Promise.resolve());

  const lib = await dbPool().query(`SELECT let_go_at FROM libraries WHERE id = $1 AND kind = 'paste' AND ${NOT_EXPIRED}`, [id]);
  if (!lib.rows.length) {
    await Promise.all([flush(gate, pending), release()]);
    return json({ mode: "gone", message: "This pile is not here any more." }, 404);
  }
  if (lib.rows[0].let_go_at) {
    const k = await dbPool().query(`SELECT id FROM keepsakes WHERE library_id = $1 ORDER BY serial DESC LIMIT 1`, [id]);
    await Promise.all([flush(gate, pending), release()]);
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
  if (letterReserved) {
    try {
      // Leave time for the transaction below inside the ~30 s function limit.
      const l = await writeLetter(facts, { lane: "public", libraryId: id, deadline: t0 + 20_000 });
      letter = l.data.letter;
      letterSource = "model";
      letterLedger = l.ledger;
    } catch (e) {
      // Failed attempts still cost tokens: they are charged below and kept in the ledger.
      if (e instanceof ModelError) letterLedger = e.ledger;
    }
    await settleLetter(gate, letterLedger);
  }

  const keepsakeId = newId("k");
  const token = deleteToken(keepsakeId);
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
    await writeLedger([...pending, ...letterLedger], c);
    return { deleted: del.rows.length, serial: k.rows[0].serial as number };
  }).catch(async (e) => {
    // Nothing was deleted; keep the ledger rows for the next request.
    await gate.commit((c) => c.queueLedger([...pending, ...letterLedger])).catch(() => {});
    throw e;
  });
  await purgeCache({ tags: [`p-${id}`, `q-${id}`] }).catch((e) => console.error("purge", e));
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

/** Take a keepsake down with its one-time token. Its page, its letter and the pile rows behind it are deleted; only
 * the serial number stays, marked deleted, so later editions keep their numbers. */
async function deleteKeepsake(id: string, req: Request, context: Context) {
  if (!validId("k", id)) return NOT_FOUND();
  const body = await readJson(req).catch(() => ({}));
  const token = String(body?.token ?? "");
  if (!token) return json({ error: "The delete link is incomplete." }, 400);
  // A made-up key is refused without waking anything. A real one goes through the same gate as every other
  // database call (day windows, the visitor's windows), so even a valid key replayed cannot keep the database up.
  if (!validDeleteToken(id, token)) return json({ error: "That link does not match this page, or the page is already gone." }, 403);
  const gate = await openGate(context);
  const r0 = await gate.commit((c) => {
    const v = c.checkDb(gate.ip, null);
    if (v.ok) c.touchDb(Boolean(v.newWindow), gate.ip);
    return { v, pending: v.ok ? c.takePending() : [] };
  });
  if (!r0.v.ok) {
    return json({ mode: "resting", error: `${r0.v.message} Your delete link keeps working; try it again later.` }, 503, { "retry-after": "3600" });
  }
  const pending = r0.pending;
  const out = await inTransaction(async (c) => {
    const r = await c.query(LET_GO_SQL.takeDown, [id, hashToken(token)]);
    if (!r.rows.length) return null;
    const lib = r.rows[0].lib as string | null;
    if (lib) {
      await c.query(LET_GO_SQL.forgetCalls, [lib]);
      await c.query(LET_GO_SQL.dropPile, [lib]);
    }
    await writeLedger(pending, c);
    return { serial: r.rows[0].serial as number, lib };
  });
  if (!out) {
    await flush(gate, pending);
    return json({ error: "That link does not match this page, or the page is already gone." }, 403);
  }
  await purgeCache({ tags: [`k-${id}`, ...(out.lib ? [`p-${out.lib}`, `q-${out.lib}`] : [])] }).catch((e) => console.error("purge", e));
  return json({ mode: "deleted", serial: out.serial });
}

const LETTER_ESTIMATE = 0.05;

/** Replace the letter's reserved estimate with what its attempts really cost. */
async function settleLetter(gate: Gate, rows: LedgerRow[]) {
  const cost = rows.reduce((t, r) => t + r.credits, 0);
  await gate.commit((c) => c.chargeAi("public", cost - LETTER_ESTIMATE)).catch((e) => console.error("gate settle", e instanceof Error ? e.message : e));
}

export const config: Config = {
  path: "/api/db/*",
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

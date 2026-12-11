import { getDatabase } from "@netlify/database";
import { QUERIES, type QueryName, type QueryResult } from "../../src/queries.ts";
import type { LedgerRow } from "./gate-core.ts";

/** The one query shape every helper needs: plain text plus positional parameters. */
export interface Q {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>;
}
export interface Pool extends Q {
  connect(): Promise<Q & { release(): void }>;
}

let pool: Pool | null = null;

export function dbPool(): Pool {
  pool ??= getDatabase().pool as unknown as Pool;
  return pool;
}

/** Run one registry query exactly as the drawer prints it. */
export async function runQuery<T = Record<string, unknown>>(name: QueryName, libraryId: string, p: Q = dbPool()): Promise<QueryResult<T>> {
  const def = QUERIES[name];
  const t0 = performance.now();
  const r = await p.query(def.sql, [libraryId]);
  return { name, sql: def.sql, rows: r.rows as T[], ms: Math.round((performance.now() - t0) * 10) / 10, ranAt: new Date().toISOString() };
}

export async function runQueries(names: QueryName[], libraryId: string, p: Q = dbPool()) {
  const out: Partial<Record<QueryName, QueryResult>> = {};
  for (const n of names) out[n] = await runQuery(n, libraryId, p);
  return out as Record<QueryName, QueryResult>;
}

/** Write ledger rows (including ones queued in Blobs while the database slept). */
export async function writeLedger(rows: LedgerRow[], p: Q = dbPool()) {
  if (!rows.length) return;
  const cols = ["task", "lane", "provider", "model", "tokens_in", "tokens_out", "credits", "ms", "ok", "library_id", "created_at"] as const;
  const params: unknown[] = [];
  const tuples = rows.map((r, i) => `(${cols.map((c, j) => { params.push(r[c]); return `$${i * cols.length + j + 1}`; }).join(", ")})`);
  await p.query(`INSERT INTO ai_calls (${cols.join(", ")}) VALUES ${tuples.join(", ")}`, params);
}

/** Expired pasted piles are deleted lazily by the request that creates a new one. */
export async function deleteExpired(p: Q = dbPool()) {
  await p.query(`DELETE FROM libraries WHERE kind = 'paste' AND expires_at < now()`);
}

/** Run `fn` inside one transaction on one client. */
export async function inTransaction<T>(fn: (c: Q) => Promise<T>, p: Pool = dbPool()): Promise<T> {
  const client = await p.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

import type { Config } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { denied } from "../lib/spike-auth.mts";

export default async (req: Request) => {
  const d = denied(req); if (d) return d;
  const t0 = Date.now();
  try {
    const db = getDatabase();
    const t1 = Date.now();
    const one = await db.sql`SELECT 1 AS one, now() AS now, version() AS v`;
    const t2 = Date.now();
    const again = await db.sql`SELECT count(*)::int AS n FROM spike_ping`;
    const t3 = Date.now();
    await db.sql`INSERT INTO spike_ping (note) VALUES (${"ping " + new Date().toISOString()})`;
    const client = await db.pool.connect();
    let tx = "?";
    try { await client.query("BEGIN"); const r = await client.query("SELECT count(*)::int AS n FROM spike_ping"); await client.query("COMMIT"); tx = "ok " + r.rows[0].n; }
    catch (e) { await client.query("ROLLBACK"); tx = String(e); } finally { client.release(); }
    return Response.json({ ok: true, getDatabase_ms: t1 - t0, first_query_ms: t2 - t1, second_query_ms: t3 - t2, one, again, tx, total_ms: Date.now() - t0 });
  } catch (e: any) {
    return Response.json({ ok: false, error: String(e?.message ?? e).slice(0, 500), total_ms: Date.now() - t0 }, { status: 500 });
  }
};

export const config: Config = { path: "/api/spike/db", rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] } };

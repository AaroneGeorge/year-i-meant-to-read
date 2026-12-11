// /k/<id>: a visitor's keepsake, rendered from its frozen snapshot and cached at the edge until it is deleted.
// Made-up ids are refused by their check characters before any database call.
import type { Config, Context } from "@netlify/functions";
import { doc } from "../../src/render/doc.ts";
import { renderDeletePage, renderKeepsake, renderKeepsakeGone, serialText } from "../../src/render/keepsake.ts";
import { masthead, shellParts } from "../../src/render/sample.ts";
import { dbPool } from "../lib/db.ts";
import { openGate } from "../lib/gate.ts";
import { validId } from "../lib/ids.ts";

const html = (body: string, status: number, headers: Record<string, string>) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex", ...headers } });

const page = (title: string, path: string, main: string, ledger: unknown[] = []) =>
  doc({ title, path, body: masthead() + main + shellParts(), scripts: ["/assets/keepsake.js"], data: { ledger }, noindex: true, description: "A keepsake from The Year I Meant to Read." });

const SHORT = { "cache-control": "no-store", "netlify-cdn-cache-control": "no-store" };

export default async (req: Request, context: Context) => {
  const { id } = context.params as { id: string };
  const isDelete = new URL(req.url).pathname.endsWith("/delete");
  if (!validId("k", id)) return html(page("Not found", `/k/${id}`, renderKeepsakeGone("missing")), 404, SHORT);
  if (isDelete) return html(page("Delete this edition", `/k/${id}/delete`, renderDeletePage(id)), 200, SHORT);

  // A cache miss reaches here (a first view, or after a purge). Reserve before touching the database: a new wake
  // window counts against the day and the visitor.
  const gate = await openGate(context);
  const v = await gate.commit((c) => {
    const v = c.checkDb(gate.ip, null);
    if (v.ok) c.touchDb(Boolean(v.newWindow), gate.ip);
    return v;
  });
  if (!v.ok) return html(page("Resting", `/k/${id}`, renderKeepsakeGone("resting")), 503, { ...SHORT, "retry-after": "600" });
  let row;
  try {
    const r = await dbPool().query(`SELECT serial, snapshot, letter, created_at, deleted_at FROM keepsakes WHERE id = $1`, [id]);
    row = r.rows[0];
  } catch (e) {
    console.error("keepsake", e);
    return html(page("Resting", `/k/${id}`, renderKeepsakeGone("resting")), 503, { ...SHORT, "retry-after": "300" });
  }
  if (!row) return html(page("Not found", `/k/${id}`, renderKeepsakeGone("missing")), 404, SHORT);
  if (row.deleted_at) return html(page("Taken down", `/k/${id}`, renderKeepsakeGone("deleted")), 410, SHORT);
  const body = renderKeepsake({ snapshot: row.snapshot, letter: row.letter, serial: row.serial, isSample: false, createdAt: new Date(row.created_at).toISOString() });
  return html(page(`${serialText(row.serial)} · The Year I Meant to Read`, `/k/${id}`, body, row.snapshot.ledger ?? []), 200, {
    "cache-control": "public, max-age=0, must-revalidate",
    "netlify-cdn-cache-control": "public, durable, max-age=31536000, stale-while-revalidate=604800",
    "netlify-cache-tag": `k-${id}`,
  });
};

export const config: Config = { path: ["/k/:id", "/k/:id/delete"], preferStatic: true };

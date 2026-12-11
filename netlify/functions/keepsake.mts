// /k/<id>: a keepsake edition, as HTML or as Markdown (/k/<id>.md, or /k/<id> with Accept: text/markdown).
// The sample (No. 0001) is rendered from the bundled seed, with no database. A visitor's keepsake is rendered from its
// frozen snapshot. Both are cached at the edge until the deploy changes or the keepsake is deleted.
// Made-up ids are refused by their check characters before any database call.
import type { Config, Context } from "@netlify/functions";
import sample from "../../seed/sample.json" with { type: "json" };
import { doc } from "../../src/render/doc.ts";
import { renderDeletePage, renderKeepsake, renderKeepsakeGone, serialText } from "../../src/render/keepsake.ts";
import { keepsakeMarkdown } from "../../src/render/keepsake-md.ts";
import { masthead, shellParts } from "../../src/render/sample.ts";
import { sampleSnapshot } from "../../src/render/sample-keepsake.ts";
import type { SampleData } from "../../src/shared/sample-types.ts";
import type { KeepsakeSnapshot } from "../../src/shared/types.ts";
import { dbPool } from "../lib/db.ts";
import { openGate } from "../lib/gate.ts";
import { validId } from "../lib/ids.ts";

const SAMPLE = sample as unknown as SampleData;
const SAMPLE_SNAPSHOT = sampleSnapshot(SAMPLE);

const SHORT = { "cache-control": "no-store", "netlify-cdn-cache-control": "no-store" };

const html = (body: string, status: number, headers: Record<string, string>) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } });

const page = (title: string, path: string, main: string, opts: { ledger?: unknown[]; noindex?: boolean; description?: string } = {}) =>
  doc({
    title,
    path,
    body: masthead() + main + shellParts(),
    scripts: ["/assets/keepsake.js"],
    data: { ledger: opts.ledger ?? [] },
    noindex: opts.noindex ?? true,
    description: opts.description ?? "A keepsake from The Year I Meant to Read.",
    alternateMd: opts.ledger ? `${path}.md` : undefined,
  });

const wantsMarkdown = (req: Request) => /\btext\/markdown\b/i.test(req.headers.get("accept") ?? "");

interface Edition {
  snapshot: KeepsakeSnapshot;
  letter: string;
  serial: number;
  createdAt: string;
  isSample: boolean;
}

function respond(e: Edition, id: string, asMd: boolean, viaSuffix: boolean): Response {
  const path = `/k/${id}`;
  const cache = {
    "cache-control": "public, max-age=0, must-revalidate",
    "netlify-cdn-cache-control": "public, durable, max-age=31536000, stale-while-revalidate=604800",
    "netlify-cache-tag": `k-${id}`,
    // /k/<id> answers HTML or Markdown by the Accept header, so the edge keeps one copy per Accept value.
    ...(viaSuffix ? {} : { vary: "Accept", "netlify-vary": "header=Accept" }),
    link: `<${path}.md>; rel="alternate"; type="text/markdown"`,
    ...(e.isSample ? {} : { "x-robots-tag": "noindex" }),
  };
  if (asMd) {
    const md = keepsakeMarkdown({ ...e, path, voices: e.isSample ? SAMPLE.voices : undefined });
    return new Response(md, { status: 200, headers: { "content-type": "text/markdown; charset=utf-8", ...cache } });
  }
  const body = renderKeepsake({ ...e, path, voices: e.isSample ? SAMPLE.voices : undefined });
  const title = e.isSample ? "No. 0001, the sample edition · The Year I Meant to Read" : `${serialText(e.serial)} · The Year I Meant to Read`;
  return html(
    page(title, path, body, {
      ledger: e.snapshot.ledger,
      noindex: !e.isSample,
      description: e.isSample ? "The sample keepsake: a made-up reader's year, as the front page of a small print edition." : undefined,
    }),
    200,
    cache,
  );
}

export default async (req: Request, context: Context) => {
  const m = new URL(req.url).pathname.match(/^\/k\/([^/]+?)(\/delete)?\/?$/);
  if (!m) return html(page("Not found", "/k/", renderKeepsakeGone("missing")), 404, SHORT);
  const raw = m[1];
  const isDelete = Boolean(m[2]);
  const viaSuffix = raw.endsWith(".md");
  const id = viaSuffix ? raw.slice(0, -3) : raw;
  const asMd = viaSuffix || (!isDelete && wantsMarkdown(req));

  if (id === "sample" && !isDelete) {
    return respond({ snapshot: SAMPLE_SNAPSHOT, letter: SAMPLE.letter, serial: SAMPLE.keepsakeSerial, createdAt: SAMPLE.generatedAt, isSample: true }, id, asMd, viaSuffix);
  }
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
  return respond({ snapshot: row.snapshot, letter: row.letter, serial: row.serial, createdAt: new Date(row.created_at).toISOString(), isSample: false }, id, asMd, viaSuffix);
};

export const config: Config = { path: ["/k/:id", "/k/:id/delete"] };

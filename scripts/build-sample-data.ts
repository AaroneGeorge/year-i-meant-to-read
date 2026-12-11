// Snapshot every registry query against the exact migrations that ship (schema + sample seed), run in a local
// Postgres (PGlite), then merge it with the sample's model outputs into seed/sample.json (the static page's data) and
// seed/proof.json (the live proof's fixed input). Netlify CLI draft deploys get no database branch, so the snapshot
// is computed here; the QA pass compares every query live against production.
//   node scripts/build-sample-data.ts
import { readFileSync, writeFileSync } from "node:fs";
import { NetlifyDB } from "@netlify/database-dev";
import pg from "pg";
import { runQueries } from "../netlify/lib/db.ts";
import { SAMPLE_QUERIES } from "../src/queries.ts";
import { assignColors } from "../src/render/common.ts";
import type { SampleData } from "../src/shared/sample-types.ts";

const ai = JSON.parse(readFileSync("seed/sample-ai.json", "utf8"));

const db = new NetlifyDB({ logger: () => {} });
const pool = new pg.Pool({ connectionString: await db.start(), max: 1 });
await db.applyMigrations("netlify/database/migrations");
const results: Record<string, any> = await runQueries(SAMPLE_QUERIES, "sample", pool);
await pool.end();
await db.stop();
// Mark as computed at build, so the page never presents a local timing as a Netlify Database timing.
for (const r of Object.values(results)) r.build = true;
writeFileSync("seed/snapshot.json", JSON.stringify(results, null, 1));

const hero = results.hero.rows[0];
if (hero.saved !== 250) throw new Error(`expected 250 rows, got ${hero.saved}`);

const proof = { items: ai.proof.items, columns: ai.proof.columns, recorded: ai.proof.recorded };
writeFileSync("seed/proof.json", JSON.stringify(proof, null, 1) + "\n");

const data: SampleData = {
  generatedAt: results.hero.ranAt,
  snapshotAt: results.hero.ranAt,
  topics: assignColors(results.topics.rows),
  monthLines: ai.months.data.months,
  proof,
  tenTitles: ai.paste.text,
  recordedPaste: { ...ai.paste.response, recordedAt: ai.paste.response.recordedAt },
  results,
  letter: ai.letter.data.letter,
  voices: ai.voices
    ? [
        { key: "straight", name: "Straight", model: ai.letter.model, credits: ai.letter.credits, letter: ai.letter.data.letter },
        ...(["deadpan", "bedtime"] as const)
          .filter((key) => ai.voices[key])
          .map((key) => ({ key, name: key === "deadpan" ? "Deadpan" : "Bedtime", model: ai.voices[key].model.replace(/-\d{4}-\d{2}-\d{2}$/, ""), credits: ai.voices[key].credits, letter: ai.voices[key].data.letter })),
      ]
    : undefined,
  keepsakeSerial: 1,
};
writeFileSync("seed/sample.json", JSON.stringify(data) + "\n");
const ms = Object.values(results).map((r: any) => `${r.name} ${r.rows.length} rows ${r.ms} ms`);
console.log(`snapshot: ${ms.join("; ")}`);
console.log(`hero: saved ${hero.saved}, opened ${hero.opened}, pct ${hero.pct}`);

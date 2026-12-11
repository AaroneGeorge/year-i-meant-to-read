// Every live registry query on the deployed site against the build-time snapshot the page shows.
//   BASE=https://year-i-meant-to-read.netlify.app node qa/compare.ts
import { readFileSync } from "node:fs";
import { QUERIES } from "../src/queries.ts";

const BASE = process.env.BASE ?? "https://year-i-meant-to-read.netlify.app";
const snap = JSON.parse(readFileSync("seed/snapshot.json", "utf8"));
const norm = (rows: unknown[]) => JSON.stringify(rows, (_k, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v));
let bad = 0;
for (const def of Object.values(QUERIES)) {
  if (!def.live) continue;
  const r = await fetch(`${BASE}/api/db/query/sample/${def.name}`);
  const j: any = await r.json();
  const same = j.mode === "live" && norm(j.rows) === norm(snap[def.name].rows);
  if (!same) bad++;
  console.log(`${same ? "SAME" : "DIFF"}  ${def.name.padEnd(18)} ${String(j.rows?.length ?? "-").padStart(3)} rows  ${j.ms ?? "-"} ms  (${j.mode})`);
}
console.log(bad ? `${bad} queries differ` : "every live query matches the snapshot");
process.exit(bad ? 1 : 0);

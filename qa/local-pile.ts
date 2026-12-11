// Local QA only: stores the recorded sample paste as a real pasted pile in the LOCAL dev database, so let-go and the
// keepsake can be exercised without model calls. Prints the /y/<id> path.
//   DB_URL=<local url> ID_SECRET=<site secret> node qa/local-pile.ts
import { readFileSync } from "node:fs";
import pg from "pg";
import { inTransaction } from "../netlify/lib/db.ts";
import { newId } from "../netlify/lib/ids.ts";
import { insertPile } from "../netlify/lib/pile.ts";

const r = JSON.parse(readFileSync("seed/sample-ai.json", "utf8")).paste.response;
const jury = r.results.jury_agreement.rows as any[];
const ranked = (key: "claude_rank" | "gpt_rank", why: "claude_reason" | "gpt_reason") =>
  jury.filter((j) => j[key] !== null).sort((a, b) => a[key] - b[key]).map((j) => ({ id: j.item_id, reason: j[why] }));

const pool = new pg.Pool({ connectionString: process.env.DB_URL, max: 1 });
const libraryId = newId("y");
await inTransaction(
  (c) =>
    insertPile(c, {
      libraryId,
      items: r.items.map((i: any) => ({ id: i.id, title: i.title, url: i.url, domain: i.domain })),
      sort: { topics: r.topics, assign: Object.fromEntries(r.items.map((i: any) => [i.id, i.topic])) },
      picks: { anthropic: { picks: ranked("claude_rank", "claude_reason") }, openai: { picks: ranked("gpt_rank", "gpt_reason") } },
      ledger: [],
    }),
  pool as any,
);
await pool.end();
console.log(`/y/${libraryId}`);

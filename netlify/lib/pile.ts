// Storing a pasted pile, and computing its recap numbers without a database (stateless mode). The stateless numbers
// must equal what the registry SQL returns; test/sql.test.ts checks that.

import type { PastedItem } from "../../src/shared/parse.ts";
import type { LedgerRow } from "./gate-core.ts";
import type { Picks, TopicSort } from "./tasks.ts";
import { writeLedger } from "./db.ts";

type Q = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }> };

export interface PileInput {
  libraryId: string;
  items: Array<PastedItem & { id: string }>;
  sort: TopicSort;
  picks: { anthropic: Picks | null; openai: Picks | null };
  ledger: LedgerRow[];
}

export const PASTE_TTL_DAYS = 7;

export async function insertPile(c: Q, p: PileInput) {
  await c.query(`INSERT INTO libraries (id, kind, expires_at) VALUES ($1, 'paste', now() + make_interval(days => $2))`, [p.libraryId, PASTE_TTL_DAYS]);
  const topicIds = new Map<string, number>();
  for (const t of p.sort.topics) {
    const r = await c.query(`INSERT INTO topics (library_id, slug, name) VALUES ($1, $2, $3) RETURNING id`, [p.libraryId, t.slug, t.name]);
    topicIds.set(t.slug, r.rows[0].id);
  }
  const cols = 6;
  const params: unknown[] = [];
  const tuples = p.items.map((it, i) => {
    params.push(p.libraryId, it.id, i, it.title, it.url, it.domain);
    const base = i * cols;
    return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, 'unread', NULL)`;
  });
  await c.query(`INSERT INTO items (library_id, id, position, title, url, domain, state, saved_at) VALUES ${tuples.join(", ")}`, params);
  for (const it of p.items) {
    const tid = topicIds.get(p.sort.assign[it.id]);
    if (tid) await c.query(`UPDATE items SET topic_id = $3 WHERE library_id = $1 AND id = $2`, [p.libraryId, it.id, tid]);
  }
  for (const provider of ["anthropic", "openai"] as const) {
    const list = p.picks[provider]?.picks ?? [];
    for (const [i, pk] of list.entries()) {
      await c.query(`INSERT INTO picks (library_id, item_id, provider, rank, reason) VALUES ($1, $2, $3, $4, $5)`, [p.libraryId, pk.id, provider, i + 1, pk.reason]);
    }
  }
  await writeLedger(p.ledger.map((r) => ({ ...r, library_id: p.libraryId })), c);
}

/* ------------------------------------------------------------------ the same numbers, without SQL ------------------------------------------------------------------ */

export function statelessResults(p: Omit<PileInput, "libraryId">) {
  const now = new Date().toISOString();
  const res = (name: string, rows: unknown[]) => ({ name, sql: "", rows, ms: 0, ranAt: now, stateless: true });
  const names = new Map(p.sort.topics.map((t) => [t.slug, t.name]));
  const counts = new Map<string, number>();
  for (const it of p.items) {
    const s = p.sort.assign[it.id];
    if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  const topics = [...counts.entries()]
    .map(([slug, saved]) => ({ slug, name: names.get(slug) ?? slug, saved, opened: 0 }))
    .sort((a, b) => b.saved - a.saved || a.name.localeCompare(b.name));
  const domains = new Map<string, number>();
  for (const it of p.items) if (it.domain) domains.set(it.domain, (domains.get(it.domain) ?? 0) + 1);
  const topDomain = [...domains.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  // punch_topic orders by "no item opened" first; on a paste nothing is opened, so it is the most-saved topic,
  // ties broken by name, as in SQL.
  const punchTopic = [...topics].sort((a, b) => b.saved - a.saved || (a.name < b.name ? -1 : 1))[0];

  const byId = new Map(p.items.map((i) => [i.id, i]));
  const a = new Map((p.picks.anthropic?.picks ?? []).map((pk, i) => [pk.id, { rank: i + 1, reason: pk.reason }]));
  const o = new Map((p.picks.openai?.picks ?? []).map((pk, i) => [pk.id, { rank: i + 1, reason: pk.reason }]));
  const all = [...new Set([...a.keys(), ...o.keys()])];
  const jury = all
    .map((id) => {
      const it = byId.get(id)!;
      const ca = a.get(id);
      const co = o.get(id);
      return {
        item_id: id,
        title: it.title,
        url: it.url,
        domain: it.domain,
        claude_rank: ca?.rank ?? null,
        gpt_rank: co?.rank ?? null,
        claude_reason: ca?.reason ?? null,
        gpt_reason: co?.reason ?? null,
        verdict: ca && co ? "both" : ca ? "claude" : "gpt",
      };
    })
    .sort(
      (x, y) =>
        Number(y.verdict === "both") - Number(x.verdict === "both") ||
        Math.min(x.claude_rank ?? 99, x.gpt_rank ?? 99) - Math.min(y.claude_rank ?? 99, y.gpt_rank ?? 99) ||
        (x.claude_rank ?? 99) - (y.claude_rank ?? 99),
    );
  const ledger = p.ledger.map((r) => ({ task: r.task, provider: r.provider, model: r.model, tokens_in: r.tokens_in, tokens_out: r.tokens_out, credits: r.credits, ms: r.ms, ok: r.ok }));
  return {
    hero: res("hero", [{ saved: p.items.length, opened: 0, pct: 0 }]),
    topics: res("topics", topics),
    jury_agreement: res("jury_agreement", jury),
    punch_topic: res("punch_topic", punchTopic ? [{ topic: punchTopic.name, saved: punchTopic.saved, opened: 0 }] : []),
    punch_domain: res("punch_domain", topDomain ? [{ domain: topDomain[0], saved: topDomain[1] }] : []),
    ledger: res("ledger", ledger),
  };
}

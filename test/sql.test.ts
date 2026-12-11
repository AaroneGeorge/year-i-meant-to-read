import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NetlifyDB } from "@netlify/database-dev";
import pg from "pg";
import { runQueries, runQuery, inTransaction } from "../netlify/lib/db.ts";
import { insertPile, statelessResults, type PileInput } from "../netlify/lib/pile.ts";
import { LET_GO_SQL, PASTE_QUERIES, QUERIES } from "../src/queries.ts";

let db: NetlifyDB;
let pool: pg.Pool;

const FIXTURE = `
INSERT INTO libraries (id, kind) VALUES ('fx', 'sample');
INSERT INTO topics (id, library_id, slug, name) VALUES
  (901, 'fx', 'rust', 'Rust'), (902, 'fx', 'pg', 'Postgres locks'), (903, 'fx', 'kb', 'Keyboards'), (904, 'fx', 'bread', 'Sourdough');
INSERT INTO items (library_id, id, position, title, url, domain, saved_at, opened_at, state, topic_id) VALUES
  ('fx','r1',1,'Rust book ch 1','https://doc.rust-lang.org/a','doc.rust-lang.org','2026-01-03',NULL,'unread',901),
  ('fx','r2',2,'Rust book ch 4','https://doc.rust-lang.org/b','doc.rust-lang.org','2026-01-09','2026-01-10','opened',901),
  ('fx','r3',3,'Lifetimes','https://doc.rust-lang.org/c','doc.rust-lang.org','2026-02-11',NULL,'unread',901),
  ('fx','r4',4,'Async Rust','https://doc.rust-lang.org/d','doc.rust-lang.org','2026-03-02',NULL,'unread',901),
  ('fx','p1',5,'Explicit locking','https://www.postgresql.org/a','postgresql.org','2026-02-01','2026-02-02','opened',902),
  ('fx','p2',6,'Lock monitoring','https://www.postgresql.org/b','postgresql.org','2026-02-14',NULL,'unread',902),
  ('fx','p3',7,'lock_timeout','https://www.postgresql.org/c','postgresql.org','2026-02-20',NULL,'unread',902),
  ('fx','s1',8,'Starter basics',NULL,NULL,'2026-03-09',NULL,'unread',904),
  ('fx','k1',9,'Switch types',NULL,NULL,'2026-10-02','2026-10-03','opened',903),
  ('fx','k2',10,'Keycaps',NULL,NULL,'2026-10-12','2026-10-12','opened',903);
INSERT INTO picks (library_id, item_id, provider, rank, reason) VALUES
  ('fx','r1','anthropic',1,'a1'), ('fx','p2','anthropic',2,'a2'), ('fx','s1','anthropic',3,'a3'),
  ('fx','p2','openai',1,'o1'), ('fx','r3','openai',2,'o2'), ('fx','r1','openai',3,'o3');
INSERT INTO highlights (library_id, id, item_id, kind, text) VALUES
  ('fx','h1','r2','note','borrowing'), ('fx','h2','p1','quote','locks queue'), ('fx','h3','k1','note','tactile');
INSERT INTO learned_ideas (id, library_id, position, idea) VALUES (801,'fx',1,'Idea one'), (802,'fx',2,'Idea two'), (803,'fx',3,'Unbacked');
INSERT INTO learned_sources (idea_id, library_id, highlight_id) VALUES (801,'fx','h1'), (801,'fx','h2'), (802,'fx','h3');
INSERT INTO made (library_id, id, title, kind, made_at, related_item_ids) VALUES ('fx','m1','Migration guide','guide','2026-03-15', '{p1,p2}');
INSERT INTO ai_calls (task, lane, provider, model, tokens_in, tokens_out, credits, ms, library_id) VALUES
  ('topics','sample','anthropic','claude-haiku-5-5',1000,200,0.036,900,'fx'),
  ('picks','sample','openai','gpt-5.4-nano',800,300,0.096,1200,'fx');
`;

beforeAll(async () => {
  db = new NetlifyDB({ logger: () => {} });
  const url = await db.start();
  await db.applyMigrations("netlify/database/migrations");
  pool = new pg.Pool({ connectionString: url, max: 2 });
  await pool.query(FIXTURE);
}, 60000);

afterAll(async () => {
  await pool?.end();
  await db?.stop();
});

describe("registry SQL on the fixture", () => {
  it("hero", async () => {
    const r = await runQuery("hero", "fx", pool);
    expect(r.rows).toEqual([{ saved: 10, opened: 4, pct: 40 }]);
    expect(r.sql).toBe(QUERIES.hero.sql);
  });

  it("map groups by month and topic", async () => {
    const r = await runQuery<any>("map", "fx", pool);
    expect(r.rows.map((x) => `${x.month} ${x.topic} ${x.saved}/${x.opened}`)).toEqual([
      "2026-01 rust 2/1",
      "2026-02 pg 3/1",
      "2026-02 rust 1/0",
      "2026-03 bread 1/0",
      "2026-03 rust 1/0",
      "2026-10 kb 2/2",
    ]);
  });

  it("kept_coming_back ranks by distinct months", async () => {
    const r = await runQuery<any>("kept_coming_back", "fx", pool);
    expect(r.rows.map((x) => [x.topic, x.months, x.rank])).toEqual([
      ["Rust", 3, 1],
      ["Postgres locks", 1, 2],
      ["Keyboards", 1, 2],
      ["Sourdough", 1, 2],
    ]);
  });

  it("jury_agreement full outer join puts agreement first", async () => {
    const r = await runQuery<any>("jury_agreement", "fx", pool);
    expect(r.rows.map((x) => [x.item_id, x.verdict, x.claude_rank, x.gpt_rank])).toEqual([
      ["r1", "both", 1, 3],
      ["p2", "both", 2, 1],
      ["r3", "gpt", null, 2],
      ["s1", "claude", 3, null],
    ]);
  });

  it("citations counts unbacked ideas", async () => {
    const r = await runQuery<any>("citations", "fx", pool);
    expect(r.rows.map((x) => [x.idea, x.sources])).toEqual([
      ["Idea one", 2],
      ["Idea two", 1],
      ["Unbacked", 0],
    ]);
    expect(r.rows[0].highlights.map((h: any) => h.id)).toEqual(["h1", "h2"]);
    expect(r.rows[2].highlights).toEqual([]);
  });

  it("an idea cannot cite a highlight that does not exist", async () => {
    await expect(pool.query(`INSERT INTO learned_sources (idea_id, library_id, highlight_id) VALUES (803, 'fx', 'h99')`)).rejects.toThrow(/foreign key/);
  });

  it("made finds the topic and its peak month", async () => {
    const r = await runQuery<any>("made", "fx", pool);
    expect(r.rows).toEqual([
      {
        id: "m1", title: "Migration guide", kind: "guide", made_at: "2026-03-15", topic: "Postgres locks", peak_month: "2026-02", peak_saved: 3,
        sources: [
          { id: "p1", title: "Explicit locking", url: "https://www.postgresql.org/a" },
          { id: "p2", title: "Lock monitoring", url: "https://www.postgresql.org/b" },
        ],
      },
    ]);
  });

  it("punchlines prefer a topic with nothing opened", async () => {
    expect((await runQuery("punch_topic", "fx", pool)).rows).toEqual([{ topic: "Sourdough", saved: 1, opened: 0 }]);
    expect((await runQuery("punch_domain", "fx", pool)).rows).toEqual([{ domain: "doc.rust-lang.org", saved: 4 }]);
  });

  it("ledger and topics", async () => {
    const l = await runQuery<any>("ledger", "fx", pool);
    expect(l.rows.map((x) => [x.model, x.credits])).toEqual([
      ["claude-haiku-5-5", 0.036],
      ["gpt-5.4-nano", 0.096],
    ]);
    const t = await runQuery<any>("topics", "fx", pool);
    expect(t.rows.map((x) => `${x.slug}:${x.saved}`)).toEqual(["rust:4", "pg:3", "kb:2", "bread:1"]);
  });

  it("other libraries are invisible", async () => {
    expect((await runQuery("hero", "nope", pool)).rows).toEqual([{ saved: 0, opened: 0, pct: null }]);
  });
});

describe("pasted piles", () => {
  const input: PileInput = {
    libraryId: "pastetest0001",
    items: [
      { id: "p1", title: "Raft paper", url: "https://raft.github.io/raft.pdf", domain: "raft.github.io" },
      { id: "p2", title: "Paxos made simple", url: "https://lamport.azurewebsites.net/pubs/paxos-simple.pdf", domain: "lamport.azurewebsites.net" },
      { id: "p3", title: "Jepsen: etcd", url: "https://jepsen.io/analyses/etcd-3.4.3", domain: "jepsen.io" },
      { id: "p4", title: "Jepsen: Postgres", url: "https://jepsen.io/analyses/postgresql-12.3", domain: "jepsen.io" },
      { id: "p5", title: "Sourdough starter", url: null, domain: null },
      { id: "p6", title: "Bread hydration", url: null, domain: null },
    ],
    sort: {
      topics: [
        { slug: "consensus", name: "Consensus" },
        { slug: "bread", name: "Bread" },
      ],
      assign: { p1: "consensus", p2: "consensus", p3: "consensus", p4: "consensus", p5: "bread", p6: "bread" },
    },
    picks: {
      anthropic: { picks: [ { id: "p1", reason: "a" }, { id: "p3", reason: "b" }, { id: "p5", reason: "c" } ] },
      openai: { picks: [ { id: "p3", reason: "x" }, { id: "p2", reason: "y" }, { id: "p1", reason: "z" } ] },
    },
    ledger: [
      { task: "paste_sort", lane: "public", provider: "anthropic", model: "claude-haiku-5-5", tokens_in: 400, tokens_out: 200, credits: 0.025, ms: 1500, ok: true, library_id: null, created_at: "2026-12-11T10:00:00Z" },
    ],
  };

  it("stores in one transaction and matches the stateless numbers", async () => {
    await inTransaction((c) => insertPile(c, input), pool as any);
    const sql = await runQueries(PASTE_QUERIES, input.libraryId, pool);
    const js = statelessResults(input);
    for (const n of ["hero", "topics", "jury_agreement", "punch_topic", "punch_domain", "ledger"] as const) {
      expect(js[n].rows, n).toEqual(sql[n].rows);
    }
    expect(sql.punch_domain.rows).toEqual([{ domain: "jepsen.io", saved: 2 }]);
    expect(sql.jury_agreement.rows.map((r: any) => r.verdict)).toEqual(["both", "both", "gpt", "claude"]);
  });

  it("letting go deletes the rest and numbers the keepsake", async () => {
    const out = await inTransaction(async (c) => {
      await c.query(LET_GO_SQL.mark, [input.libraryId, ["p1", "p3", "p2"]]);
      const del = await c.query(LET_GO_SQL.del, [input.libraryId]);
      const k = await c.query(LET_GO_SQL.keepsake, ["kid000000001", input.libraryId, JSON.stringify({ a: 1 }), "Dear January,", "hash"]);
      return { deleted: del.rows.length, serial: k.rows[0].serial };
    }, pool as any);
    expect(out.deleted).toBe(3);
    expect(out.serial).toBe(2); // the sample seed is edition No. 0001
    expect((await runQuery("hero", input.libraryId, pool)).rows).toEqual([{ saved: 3, opened: 0, pct: 0 }]);
  });

  it("a failed transaction leaves nothing behind", async () => {
    await expect(
      inTransaction(async (c) => {
        await c.query(LET_GO_SQL.mark, [input.libraryId, []]);
        await c.query(LET_GO_SQL.del, [input.libraryId]);
        throw new Error("boom");
      }, pool as any),
    ).rejects.toThrow("boom");
    expect((await runQuery<any>("hero", input.libraryId, pool)).rows[0].saved).toBe(3);
  });
});

describe("the shipped sample seed", () => {
  it("loads 250 items, all with a topic, and the ledger behind them", async () => {
    const r = await pool.query(`SELECT (SELECT count(*)::int FROM items WHERE library_id = 'sample') items,
      (SELECT count(*)::int FROM items WHERE library_id = 'sample' AND topic_id IS NULL) untopiced,
      (SELECT count(*)::int FROM learned_sources WHERE library_id = 'sample') sources,
      (SELECT count(*)::int FROM ai_calls WHERE library_id = 'sample') calls`);
    expect(r.rows[0]).toMatchObject({ items: 250, untopiced: 0 });
    expect(r.rows[0].sources).toBeGreaterThan(0);
    expect(r.rows[0].calls).toBeGreaterThan(0);
  });
});

// The query registry. Every number on the page comes from one of these, and the query drawer shows exactly this
// text. `$1` is always the library id. Keep the SQL readable: people are meant to read it.

export type QueryName =
  | "hero"
  | "map"
  | "kept_coming_back"
  | "jury_agreement"
  | "citations"
  | "made"
  | "punch_topic"
  | "punch_domain"
  | "topics"
  | "pile"
  | "ledger";

export interface QueryDef {
  name: QueryName;
  title: string;
  /** What the result is shown as on the page. */
  shownAs: string;
  sql: string;
  /** Allowed for "Run it live" from the drawer. */
  live: boolean;
}

const q = (name: QueryName, title: string, shownAs: string, sql: string, live = true): QueryDef => ({
  name,
  title,
  shownAs,
  sql: sql.trim(),
  live,
});

export const QUERIES: Record<QueryName, QueryDef> = {
  hero: q(
    "hero",
    "Saved and opened",
    "The headline",
    `
SELECT count(*)::int                                   AS saved,
       count(*) FILTER (WHERE state = 'opened')::int   AS opened,
       round(100.0 * count(*) FILTER (WHERE state = 'opened')
             / nullif(count(*), 0), 1)::float          AS pct
FROM items
WHERE library_id = $1`,
  ),

  map: q(
    "map",
    "The year, month by month",
    "The map",
    `
SELECT to_char(date_trunc('month', i.saved_at), 'YYYY-MM') AS month,
       t.slug                                           AS topic,
       t.name                                           AS topic_name,
       count(*)::int                                    AS saved,
       count(*) FILTER (WHERE i.state = 'opened')::int  AS opened
FROM items i
JOIN topics t ON t.id = i.topic_id
WHERE i.library_id = $1
GROUP BY 1, 2, 3
ORDER BY 1, saved DESC, topic`,
  ),

  kept_coming_back: q(
    "kept_coming_back",
    "Topics you kept coming back to",
    "What kept coming back",
    `
SELECT t.name                                              AS topic,
       count(DISTINCT date_trunc('month', i.saved_at))::int AS months,
       count(*)::int                                       AS saved,
       count(*) FILTER (WHERE i.state = 'opened')::int     AS opened,
       rank() OVER (ORDER BY count(DISTINCT date_trunc('month', i.saved_at)) DESC)::int AS rank
FROM items i
JOIN topics t ON t.id = i.topic_id
WHERE i.library_id = $1
GROUP BY t.name
ORDER BY rank, saved DESC
LIMIT 5`,
  ),

  jury_agreement: q(
    "jury_agreement",
    "Where the two providers agreed",
    "The picks and their chips",
    `
SELECT coalesce(a.item_id, o.item_id) AS item_id,
       it.title, it.url, it.domain,
       a.rank   AS claude_rank, o.rank   AS gpt_rank,
       a.reason AS claude_reason, o.reason AS gpt_reason,
       CASE WHEN a.item_id IS NOT NULL AND o.item_id IS NOT NULL THEN 'both'
            WHEN a.item_id IS NOT NULL THEN 'claude'
            ELSE 'gpt' END AS verdict
FROM      (SELECT item_id, rank, reason FROM picks
           WHERE library_id = $1 AND provider = 'anthropic') a
FULL OUTER JOIN
          (SELECT item_id, rank, reason FROM picks
           WHERE library_id = $1 AND provider = 'openai') o
       ON a.item_id = o.item_id
JOIN items it ON it.library_id = $1 AND it.id = coalesce(a.item_id, o.item_id)
ORDER BY (a.item_id IS NOT NULL AND o.item_id IS NOT NULL) DESC,
         least(coalesce(a.rank, 99), coalesce(o.rank, 99)),
         coalesce(a.rank, 99)`,
  ),

  citations: q(
    "citations",
    "What you learned, and what backs it",
    "What you learned",
    `
SELECT li.position, li.idea, li.detail,
       count(h.id)::int AS sources,
       coalesce(json_agg(json_build_object(
                  'id', h.id, 'kind', h.kind, 'text', h.text,
                  'attribution', h.attribution, 'title', it.title, 'url', it.url)
                ORDER BY h.id) FILTER (WHERE h.id IS NOT NULL), '[]') AS highlights
FROM learned_ideas li
LEFT JOIN learned_sources ls ON ls.idea_id = li.id
LEFT JOIN highlights h  ON h.library_id = ls.library_id AND h.id = ls.highlight_id
LEFT JOIN items it      ON it.library_id = h.library_id AND it.id = h.item_id
WHERE li.library_id = $1
GROUP BY li.id
ORDER BY li.position`,
  ),

  made: q(
    "made",
    "What you made, and what fed it",
    "What you made",
    `
WITH rel AS (
  SELECT m.id, i.topic_id
  FROM made m
  CROSS JOIN LATERAL unnest(m.related_item_ids) AS r(item_id)
  JOIN items i ON i.library_id = m.library_id AND i.id = r.item_id
  WHERE m.library_id = $1
), main_topic AS (
  SELECT DISTINCT ON (id) id, topic_id
  FROM rel GROUP BY id, topic_id
  ORDER BY id, count(*) DESC, topic_id
), peak AS (
  SELECT mt.id, to_char(date_trunc('month', i.saved_at), 'YYYY-MM') AS month, count(*)::int AS saved,
         row_number() OVER (PARTITION BY mt.id ORDER BY count(*) DESC, date_trunc('month', i.saved_at)) AS rn
  FROM main_topic mt
  JOIN made m  ON m.library_id = $1 AND m.id = mt.id
  JOIN items i ON i.library_id = $1 AND i.topic_id = mt.topic_id AND i.saved_at < m.made_at
  GROUP BY mt.id, date_trunc('month', i.saved_at)
)
SELECT m.id, m.title, m.kind, to_char(m.made_at, 'YYYY-MM-DD') AS made_at,
       t.name AS topic, p.month AS peak_month, p.saved AS peak_saved,
       (SELECT json_agg(json_build_object('id', i.id, 'title', i.title, 'url', i.url) ORDER BY i.saved_at)
        FROM unnest(m.related_item_ids) AS r(item_id)
        JOIN items i ON i.library_id = m.library_id AND i.id = r.item_id) AS sources
FROM made m
JOIN main_topic mt ON mt.id = m.id
JOIN topics t      ON t.id = mt.topic_id
LEFT JOIN peak p   ON p.id = m.id AND p.rn = 1
WHERE m.library_id = $1
ORDER BY m.made_at`,
  ),

  punch_topic: q(
    "punch_topic",
    "Your most-saved topic",
    "A punchline",
    `
SELECT t.name AS topic,
       count(*)::int                                  AS saved,
       count(*) FILTER (WHERE i.state = 'opened')::int AS opened
FROM items i
JOIN topics t ON t.id = i.topic_id
WHERE i.library_id = $1
GROUP BY t.name
ORDER BY (count(*) FILTER (WHERE i.state = 'opened') = 0) DESC, saved DESC, topic
LIMIT 1`,
  ),

  punch_domain: q(
    "punch_domain",
    "The site you saved most from",
    "A punchline",
    `
SELECT domain, count(*)::int AS saved
FROM items
WHERE library_id = $1 AND domain IS NOT NULL
GROUP BY domain
ORDER BY saved DESC, domain
LIMIT 1`,
  ),

  topics: q(
    "topics",
    "Topics, largest first",
    "The topic list",
    `
SELECT t.slug, t.name,
       count(i.id)::int                                AS saved,
       count(i.id) FILTER (WHERE i.state = 'opened')::int AS opened
FROM topics t
LEFT JOIN items i ON i.topic_id = t.id
WHERE t.library_id = $1
GROUP BY t.id
HAVING count(i.id) > 0
ORDER BY saved DESC, t.name`,
  ),

  pile: q(
    "pile",
    "The whole pile",
    "The list at the bottom",
    `
SELECT i.id, i.title, i.url, i.domain, i.state,
       to_char(i.saved_at, 'YYYY-MM') AS month,
       t.slug AS topic
FROM items i
LEFT JOIN topics t ON t.id = i.topic_id
WHERE i.library_id = $1
ORDER BY i.saved_at NULLS LAST, i.position`,
    false,
  ),

  ledger: q(
    "ledger",
    "Every model call, with its cost",
    "The receipt",
    `
SELECT task, provider, model, tokens_in, tokens_out,
       credits::float AS credits, ms, ok
FROM ai_calls
WHERE library_id = $1
ORDER BY id`,
  ),
};

/** Queries the sample page snapshots and prints. */
export const SAMPLE_QUERIES: QueryName[] = [
  "hero",
  "map",
  "kept_coming_back",
  "jury_agreement",
  "citations",
  "made",
  "punch_topic",
  "punch_domain",
  "topics",
  "pile",
  "ledger",
];

/** Queries a pasted pile's recap uses. */
export const PASTE_QUERIES: QueryName[] = ["hero", "topics", "jury_agreement", "punch_topic", "punch_domain", "ledger"];

/** The ritual's statements, shown in the drawer and run in one transaction. */
export const LET_GO_SQL = {
  mark: `UPDATE items SET decision = CASE WHEN id = ANY($2) THEN 'keep' ELSE 'let_go' END WHERE library_id = $1`,
  del: `DELETE FROM items WHERE library_id = $1 AND decision = 'let_go' RETURNING id`,
  keepsake: `INSERT INTO keepsakes (id, library_id, snapshot, letter, delete_token_hash)
VALUES ($1, $2, $3, $4, $5) RETURNING serial`,
  /** Taking a keepsake down: blank it, detach it, and report the pile it came from (deleted next; its rows cascade).
   * Its ledger rows keep only task, model, tokens and cost, and lose their link to it. */
  takeDown: `WITH old AS (SELECT library_id FROM keepsakes WHERE id = $1)
UPDATE keepsakes SET deleted_at = now(), snapshot = '{}'::jsonb, letter = '', library_id = NULL
WHERE id = $1 AND delete_token_hash = $2 AND deleted_at IS NULL
RETURNING serial, (SELECT library_id FROM old) AS lib`,
  forgetCalls: `UPDATE ai_calls SET library_id = NULL WHERE library_id = $1`,
  dropPile: `DELETE FROM libraries WHERE id = $1 AND kind = 'paste'`,
};

export interface QueryResult<T = Record<string, unknown>> {
  name: QueryName;
  sql: string;
  rows: T[];
  ms: number;
  ranAt: string;
}

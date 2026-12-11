-- The reading pile and everything computed from it.
CREATE TABLE libraries (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('sample', 'paste')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ,
  let_go_at   TIMESTAMPTZ
);

CREATE TABLE topics (
  id          SERIAL PRIMARY KEY,
  library_id  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  slug        TEXT NOT NULL,
  name        TEXT NOT NULL,
  UNIQUE (library_id, slug)
);

CREATE TABLE items (
  library_id  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  id          TEXT NOT NULL,
  position    INT  NOT NULL,
  title       TEXT NOT NULL,
  url         TEXT,
  domain      TEXT,
  saved_at    TIMESTAMPTZ,
  opened_at   TIMESTAMPTZ,
  state       TEXT NOT NULL CHECK (state IN ('opened', 'unread')),
  topic_id    INT REFERENCES topics(id) ON DELETE SET NULL,
  decision    TEXT NOT NULL DEFAULT 'undecided' CHECK (decision IN ('undecided', 'keep', 'let_go')),
  PRIMARY KEY (library_id, id)
);
CREATE INDEX items_topic ON items (topic_id);

-- One row per provider per picked item: the two rankings the jury query joins.
CREATE TABLE picks (
  library_id  TEXT NOT NULL,
  item_id     TEXT NOT NULL,
  provider    TEXT NOT NULL CHECK (provider IN ('anthropic', 'openai')),
  rank        INT  NOT NULL,
  reason      TEXT NOT NULL,
  PRIMARY KEY (library_id, provider, item_id),
  FOREIGN KEY (library_id, item_id) REFERENCES items(library_id, id) ON DELETE CASCADE
);

CREATE TABLE highlights (
  library_id  TEXT NOT NULL,
  id          TEXT NOT NULL,
  item_id     TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('note', 'quote')),
  text        TEXT NOT NULL,
  attribution TEXT,
  created_at  TIMESTAMPTZ,
  PRIMARY KEY (library_id, id),
  FOREIGN KEY (library_id, item_id) REFERENCES items(library_id, id) ON DELETE CASCADE
);

CREATE TABLE learned_ideas (
  id          SERIAL PRIMARY KEY,
  library_id  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  position    INT  NOT NULL,
  idea        TEXT NOT NULL,
  detail      TEXT
);

-- An idea can only cite a highlight that exists: both keys are enforced.
CREATE TABLE learned_sources (
  idea_id      INT  NOT NULL REFERENCES learned_ideas(id) ON DELETE CASCADE,
  library_id   TEXT NOT NULL,
  highlight_id TEXT NOT NULL,
  PRIMARY KEY (idea_id, highlight_id),
  FOREIGN KEY (library_id, highlight_id) REFERENCES highlights(library_id, id) ON DELETE CASCADE
);

CREATE TABLE made (
  library_id       TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  id               TEXT NOT NULL,
  title            TEXT NOT NULL,
  kind             TEXT NOT NULL,
  made_at          TIMESTAMPTZ NOT NULL,
  related_item_ids TEXT[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (library_id, id)
);

CREATE SEQUENCE keepsake_serial START 1;

CREATE TABLE keepsakes (
  id                 TEXT PRIMARY KEY,
  serial             INT  NOT NULL DEFAULT nextval('keepsake_serial'),
  library_id         TEXT REFERENCES libraries(id) ON DELETE SET NULL,
  snapshot           JSONB NOT NULL,
  letter             TEXT NOT NULL,
  delete_token_hash  TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at         TIMESTAMPTZ
);

-- The ledger: every model call, with what it cost.
CREATE TABLE ai_calls (
  id          BIGSERIAL PRIMARY KEY,
  task        TEXT NOT NULL,
  lane        TEXT NOT NULL,
  provider    TEXT NOT NULL,
  model       TEXT NOT NULL,
  tokens_in   INT  NOT NULL,
  tokens_out  INT  NOT NULL,
  credits     NUMERIC(10, 5) NOT NULL,
  ms          INT  NOT NULL,
  ok          BOOLEAN NOT NULL DEFAULT true,
  library_id  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ai_calls_library ON ai_calls (library_id);

CREATE TABLE spike_ping (
  id SERIAL PRIMARY KEY,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO spike_ping (note) VALUES ('migration applied');

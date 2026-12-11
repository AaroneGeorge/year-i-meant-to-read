-- The sample letter retold in two more voices (gpt-5.4-nano, gemini-3.1-flash-lite) for the sample keepsake.
-- Every call is recorded, including two takes that failed the number check and two that were not used.
-- The first deadpan take was not saved by the script; its time and ms are the round trip the script measured.
INSERT INTO ai_calls (task, lane, provider, model, tokens_in, tokens_out, credits, ms, ok, library_id, created_at) VALUES
  ('letter_deadpan', 'sample', 'openai', 'gpt-5.4-nano', 414, 182, 0.05585, 3273, true, 'sample', '2026-12-11T12:26:10.000Z'),
  ('letter_bedtime', 'sample', 'google', 'gemini-3.1-flash-lite', 436, 170, 0.06552, 1404, false, 'sample', '2026-12-11T12:26:13.744Z'),
  ('letter_bedtime', 'sample', 'google', 'gemini-3.1-flash-lite', 436, 166, 0.06444, 1334, false, 'sample', '2026-12-11T12:26:15.078Z'),
  ('letter_deadpan', 'sample', 'openai', 'gpt-5.4-nano', 414, 174, 0.05405, 2538, true, 'sample', '2026-12-11T12:30:37.426Z'),
  ('letter_bedtime', 'sample', 'google', 'gemini-3.1-flash-lite', 436, 172, 0.06606, 2005, true, 'sample', '2026-12-11T12:30:39.806Z'),
  ('letter_bedtime', 'sample', 'google', 'gemini-3.1-flash-lite', 436, 188, 0.07038, 1467, true, 'sample', '2026-12-11T12:30:55.767Z'),
  ('letter_bedtime', 'sample', 'google', 'gemini-3.1-flash-lite', 436, 161, 0.06309, 1392, true, 'sample', '2026-12-11T12:30:58.241Z');

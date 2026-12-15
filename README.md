# The Year I Meant to Read

A year-end recap for the things you saved and never opened. It shows what you saved, month by month and topic by
topic, picks seven worth the last week of the year, and then lets you let the rest go: one database transaction
deletes the rows and prints a small keepsake edition with a numbered serial.

Built for Netlify Unwrapped 2026, week 2.

## What you can do

- **Upload your bookmarks** at `/` (the home page): drop the HTML file any browser exports (Chrome, Safari, Firefox, Edge). It is read in
  the browser (`src/shared/bookmarks.ts`): non-web links and duplicates are dropped, the 40 most recent by
  `ADD_DATE` are kept, and only those titles and links are sent, through the same paste flow below.
- **See how it works** at `/how`: five steps in plain words.
- **Test it out** at `/sample`: the sample year, a made-up backend engineer's 250 saved links. It is plain static HTML, so it
  paints at once. The figures with a dotted underline open the SQL query behind them, with a "Run it live" button
  that runs the same query against Netlify Database.
- **Watch a model sort, live**: "Run it again, live" sends twelve sample titles through Netlify AI Gateway and shows
  which ones landed in a different column this time, with the model, tokens, credits and time.
- **Paste your own pile** (5 to 40 titles or links, one per line): Claude names the topics and picks three, GPT
  gives a second opinion from the same titles, and the recap lives at an unlisted `/y/<id>` for 7 days.
- **Let it go**: keeps your three, deletes the rest in one transaction, and shows the real `DELETE` result. The
  keepsake at `/k/<id>` is served from Netlify's durable cache, and a delete link (shown once) takes it down along
  with the pile it came from.
- **Take the list with you**: the seven (or your three) download as `seven.csv` or copy as a Markdown reading list.
- **Read the sample edition** at `/k/sample`: the letter is there in three voices by three providers (Claude,
  GPT and Gemini), each named with its model and cost, and a reading-progress line stops at the share of the pile
  that was actually opened.

## Netlify primitives

| Primitive | Used for |
|---|---|
| Netlify Database (Postgres) | the sample library, pasted piles, the let-go transaction, keepsake serials, the model-call ledger. Schema in `netlify/database/migrations/` |
| AI Gateway | Claude (Haiku 5.5, Sonnet 5.5), GPT-5.4 nano and Gemini 3.1 Flash-Lite through the official SDKs, with no provider keys |
| Functions | `/api/ai/*`, `/api/db/*`, `/k/:id` (HTML or Markdown) |
| Code-based rate limits | one rule per function router |
| Blobs | the daily budget gate (strong consistency) and a settings override that needs no deploy |
| Durable cache + purge by tag | keepsake pages and the 30-second live-query cache; purged when a keepsake is deleted; one copy per `Accept` value on `/k/:id` |

## How the models are used

| Task | Model | When |
|---|---|---|
| Sort twelve titles into fixed columns (the live proof) | Claude Haiku 5.5 | on click, small reserved budget |
| Name topics, assign titles, pick three for a pasted pile | Claude Haiku 5.5 | on paste |
| Second opinion on the picks | GPT-5.4 nano | on paste, in parallel |
| The letter on the keepsake | Claude Haiku 5.5 | on let-go; a plain template if the budget is spent |
| "What I learned", with citations to the reader's own highlights | Claude Sonnet 5.5 | sample only, at build time |
| The sample letter retold, deadpan and bedtime | GPT-5.4 nano, Gemini 3.1 Flash-Lite | sample only, at build time; a check refuses any number the letter does not state |

Every call is written to the `ai_calls` table with its tokens, credits and time, and the "How this was made"
drawer shows that ledger.

## The budget gate

The Free plan has a fixed pool of credits, so every model call and every database wake goes through a small gate
in Netlify Blobs (`netlify/lib/gate-core.ts`, `gate.ts`):

- Before every model call and every database call (keepsake deletes included), one conditional write (`onlyIfMatch`
  on the blob's ETag, retried on conflict) counts the visitor, reserves the estimated credits and, if no window is
  open, opens a wake window. After the call a second write
  replaces the estimate with the real cost. Concurrent requests cannot both spend the last of a budget.
- A wake window lasts 4.5 minutes from when it opened; requests inside it do not extend it, and the next request
  after it opens and pays for a new one. Windows are capped per day, per visitor and in total (the database also
  idles for a few minutes after its last query, so the caps are set for that), so a page left polling stops getting
  live answers once the caps are reached and keeps showing stored results.
- A keepsake's delete key is an HMAC of its id under a site secret: a made-up key is refused before anything wakes.
- The "Run it again, live" lane has its own small budget, opened hour by hour across the UTC day. When a run is
  refused the page shows the recorded run, labelled with its date.
- Model calls carry a deadline, so a slow provider is cut off well inside the function time limit and the page falls
  back to a recording or a plain template.

## Fork this

Three parts are built to be lifted out into another Netlify project on their own:

| Module | Files | What you get |
|---|---|---|
| Budget gate | `netlify/lib/schedule.ts`, `gate-core.ts`, `gate.ts` | Daily and lifetime caps for model credits and database wake windows, per-visitor limits, and a settings blob you can change without a deploy. `gate-core.ts` is pure logic with unit tests; `gate.ts` is the only part that touches Blobs. |
| Model ledger | `netlify/lib/ai.ts`, `src/shared/credits.ts`, `writeLedger` in `netlify/lib/db.ts` | One `callModel` for Anthropic, OpenAI and Google through AI Gateway: token ceiling, deadline, strict JSON with a validator, and a ledger row (tokens, credits, time) for every attempt, failed ones included. |
| Query registry | `src/queries.ts`, `runQuery` in `netlify/lib/db.ts`, `src/client/drawer.ts` | Every number on a page is a named, parameterised SQL query. The page shows its stored result, the drawer shows the SQL, and "Run it live" runs the same text against the database. `qa/compare.ts` checks live against stored. |

Each depends only on the files listed (plus `LedgerRow`, a type in `gate-core.ts`). To reuse the gate: copy the
three files, set your own `SCHEDULE` in `schedule.ts`, then in a function:

```ts
const gate = await openGate(context);
const ok = await gate.commit((c) => {
  const v = c.checkAi("public", gate.ip, "paste", estimate);
  if (v.ok) (c.countIp(gate.ip, "paste"), c.chargeAi("public", estimate));
  return v.ok;
});
// ...call the model, then settle: gate.commit((c) => c.chargeAi("public", actual - estimate))
```

## Machine-readable

Every keepsake is also Markdown: `/k/<id>.md`, or `/k/<id>` with `Accept: text/markdown` (the edge caches one copy
per `Accept` value). The sample is at `/k/sample.md`, and `/llms.txt` describes the site.

## Run it

```sh
npm install
npm test          # parser, every registry query against PGlite, the budget gate
npm run build     # vite build + static prerender into dist/
npx netlify dev   # functions and a local database (needs a linked site)
```

AI Gateway is not available to local dev on the Free plan, so locally the model routes answer with the recorded
runs; live model calls need a deploy. Sample generation runs against a draft deploy (`scripts/make-sample.ts`, then `scripts/build-seed-sql.ts` and
`scripts/build-sample-data.ts`).

## Privacy

Pasted piles are stored under an unguessable id and deleted after 7 days or when you let them go. Keepsakes hold
only counts, topic names, the titles you kept and the letter. Deleting a keepsake also deletes its pile; only the
serial number stays. The budget gate keeps a salted hash of the visitor's IP for one UTC day's counters. Nothing
else is tracked.

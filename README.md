# The Year I Meant to Read

A year-end recap for the things you saved and never opened. It shows what you saved, month by month and topic by
topic, picks seven worth the last week of the year, and then lets you let the rest go: one database transaction
deletes the rows and prints a small keepsake edition with a numbered serial.

Built for Netlify Unwrapped 2026, week 2.

## What you can do

- **Read the sample year** at `/`: a made-up backend engineer's 250 saved links. It is plain static HTML, so it
  paints at once. Every number on it is a button that opens the SQL query behind it, with a "Run it live" button
  that runs the same query against Netlify Database.
- **Watch a model sort, live**: "Run it again, live" sends twelve sample titles through Netlify AI Gateway and shows
  which ones landed in a different column this time, with the model, tokens, credits and time.
- **Paste your own pile** (5 to 40 titles or links, one per line): Claude names the topics and picks three, GPT
  gives a second opinion from the same titles, and the recap lives at an unlisted `/y/<id>` for 7 days.
- **Let it go**: keeps your three, deletes the rest in one transaction, and shows the real `DELETE` result. The
  keepsake at `/k/<id>` is served from Netlify's durable cache, and a delete link (shown once) takes it down.

## Netlify primitives

| Primitive | Used for |
|---|---|
| Netlify Database (Postgres) | the sample library, pasted piles, the let-go transaction, keepsake serials, the model-call ledger. Schema in `netlify/database/migrations/` |
| AI Gateway | Claude (Haiku 5.5, Sonnet 5.5) and GPT-5.4 nano through the official SDKs, with no provider keys |
| Functions | `/api/ai/*`, `/api/db/*`, `/k/:id` |
| Code-based rate limits | one rule per function router |
| Blobs | the daily budget gate (strong consistency) and a settings override that needs no deploy |
| Durable cache + purge by tag | keepsake pages and the 30-second live-query cache; purged when a keepsake is deleted |

## How the models are used

| Task | Model | When |
|---|---|---|
| Sort twelve titles into fixed columns (the live proof) | Claude Haiku 5.5 | on click, small reserved budget |
| Name topics, assign titles, pick three for a pasted pile | Claude Haiku 5.5 | on paste |
| Second opinion on the picks | GPT-5.4 nano | on paste, in parallel |
| The letter on the keepsake | Claude Haiku 5.5 | on let-go; a plain template if the budget is spent |
| "What I learned", with citations to the reader's own highlights | Claude Sonnet 5.5 | sample only, at build time |

Every call is written to the `ai_calls` table with its tokens, credits and time, and the "How this was made"
drawer shows that ledger. A daily budget with a per-IP limit keeps the site within the Free plan; when it is spent,
the page says so and shows a labelled recording instead.

## Run it

```sh
npm install
npm test          # parser, every registry query against PGlite, the budget gate
npm run build     # vite build + static prerender into dist/
npx netlify dev   # functions, database and gateway locally (needs a linked site)
```

Sample generation runs against a preview deploy (`scripts/make-sample.ts`, then `scripts/build-seed-sql.ts` and
`scripts/build-sample-data.ts`).

## Privacy

Pasted piles are stored under an unguessable id and deleted after 7 days or when you let them go. Keepsakes hold
only counts, topic names and the titles you kept. Nothing is tracked.

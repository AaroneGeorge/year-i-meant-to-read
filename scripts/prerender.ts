// After `vite build`: writes the static pages. The sample recap and the sample keepsake are plain HTML built from
// seed/sample.json, so first paint needs no function, no database and no model.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { doc } from "../src/render/doc.ts";
import { renderKeepsake, renderKeepsakeGone } from "../src/render/keepsake.ts";
import { footer, masthead, monthAggs, renderSample, shellParts } from "../src/render/sample.ts";
import type { SampleData } from "../src/shared/sample-types.ts";
import type { KeepsakeSnapshot } from "../src/shared/types.ts";

const write = (path: string, html: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, html);
  console.log(`prerender: ${path} (${(html.length / 1024).toFixed(1)} KB)`);
};

if (!existsSync("dist/assets/app.css")) throw new Error("run vite build first");

if (!existsSync("seed/sample.json")) {
  write("dist/index.html", doc({ title: "The Year I Meant to Read", path: "/", body: `${masthead()}<main class="wrap"><section class="hero"><h1>Coming soon.</h1></section></main>${shellParts()}`, noindex: true }));
  process.exit(0);
}

const d: SampleData = JSON.parse(readFileSync("seed/sample.json", "utf8"));

write(
  "dist/index.html",
  doc({ title: "The Year I Meant to Read", path: "/", body: renderSample(d), data: d, scripts: ["/assets/main.js"] }),
);

write(
  "dist/y/index.html",
  doc({
    title: "Your pile · The Year I Meant to Read",
    path: "/y/",
    noindex: true,
    body: `${masthead()}<div id="y-root"><main class="wrap"><div class="loading"><p>Opening your pile…</p></div></main></div>${footer()}${shellParts()}`,
    scripts: ["/assets/y.js"],
  }),
);

export function sampleSnapshot(d: SampleData): KeepsakeSnapshot {
  const hero = d.results.hero.rows[0] as any;
  const jury = d.results.jury_agreement.rows as any[];
  return {
    kind: "sample",
    saved: hero.saved,
    opened: hero.opened,
    deleted: 0,
    topics: (d.results.topics.rows as any[]).map((t) => ({ name: t.name, saved: t.saved, opened: t.opened })),
    months: monthAggs(d).map((a) => ({ month: a.month, saved: a.saved, opened: a.opened, label: d.monthLines.find((m) => m.month === a.month)?.label })),
    kept: jury.slice(0, 7).map((j) => ({ id: j.item_id, title: j.title, url: j.url, domain: j.domain, reason: j.claude_reason ?? j.gpt_reason, verdict: j.verdict })),
    ledger: d.results.ledger.rows as any[],
    letterSource: "model",
    createdAt: d.generatedAt,
  };
}

const snap = sampleSnapshot(d);
write(
  "dist/k/sample/index.html",
  doc({
    title: "No. 0001, the sample edition · The Year I Meant to Read",
    path: "/k/sample",
    description: "The sample keepsake: a made-up reader's year, as the front page of a small print edition.",
    body: masthead() + renderKeepsake({ snapshot: snap, letter: d.letter, serial: d.keepsakeSerial, isSample: true, createdAt: d.generatedAt }) + shellParts(),
    data: { ledger: snap.ledger },
    scripts: ["/assets/keepsake.js"],
  }),
);

write("dist/404.html", doc({ title: "Not found · The Year I Meant to Read", path: "/404", noindex: true, body: masthead() + renderKeepsakeGone("missing") + shellParts(), scripts: ["/assets/keepsake.js"] }));

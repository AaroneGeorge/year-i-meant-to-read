// The sample edition (No. 0001): built from seed/sample.json, the same data as the static sample page, so it needs
// no database. Used by the /k/<id> function (HTML and Markdown) and by the prerender step.
import type { SampleData } from "../shared/sample-types.ts";
import type { KeepsakeSnapshot } from "../shared/types.ts";
import { monthAggs } from "./sample.ts";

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

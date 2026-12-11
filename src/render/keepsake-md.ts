// The keepsake as Markdown: the same edition for someone's agent or a notes app. Served at /k/<id>.md and on
// /k/<id> when the request asks for text/markdown. Same frozen snapshot as the page, so the two never disagree.

import type { Voice } from "../shared/sample-types.ts";
import type { KeepsakeSnapshot } from "../shared/types.ts";
import { MON, fmtCredits, fmtDay, monthIndex } from "./common.ts";
import { colophonText, serialText } from "./keepsake.ts";
import { SITE } from "./doc.ts";

/** Text that is safe inside Markdown inline content and table cells. */
const mdText = (s: string) => s.replace(/\s+/g, " ").replace(/([\\`*_[\]<>|#])/g, "\\$1").trim();
const URL_ESC: Record<string, string> = { "(": "%28", ")": "%29", " ": "%20" };
const mdUrl = (u: string) => u.replace(/[()\s]/g, (c) => URL_ESC[c] ?? "%20");

const VERDICT: Record<string, string> = { both: "both models picked it", claude: "Claude's pick", gpt: "GPT's pick" };

export interface KeepsakeMdOpts {
  snapshot: KeepsakeSnapshot;
  letter: string;
  serial: number;
  isSample: boolean;
  createdAt: string;
  path: string;
  /** The letter in several voices (sample only), the straight one first. */
  voices?: Voice[];
}

export function keepsakeMarkdown(o: KeepsakeMdOpts): string {
  const s = o.snapshot;
  const out: string[] = [];
  out.push(`# The Year I Meant to Read, ${serialText(o.serial)}`);
  out.push(
    [
      `${o.isSample ? "Sample edition" : "Private edition, unlisted"} · 2026 edition · ${fmtDay(o.createdAt)} 2026`,
      `${s.saved} saved · ${s.opened} opened${s.deleted ? ` · ${s.deleted} let go` : ""} · ${s.kept.length} kept`,
      `Page: ${SITE}${o.path}`,
    ].join("  \n"),
  );

  out.push(`## Still worth reading`);
  out.push(
    s.kept
      .map((k, i) => {
        const title = k.url ? `[${mdText(k.title)}](${mdUrl(k.url)})` : mdText(k.title);
        const meta = [k.domain, VERDICT[k.verdict] ?? null].filter(Boolean).join(", ");
        return `${i + 1}. ${title}${meta ? ` (${mdText(meta)})` : ""}${k.reason ? `  \n   ${mdText(k.reason)}` : ""}`;
      })
      .join("\n"),
  );

  out.push(`## The letter`);
  out.push(o.letter.trim());
  for (const v of (o.voices ?? []).slice(1)) {
    out.push(`### The same letter, ${v.name.toLowerCase()} (${v.model}, ${fmtCredits(v.credits)} credits)`);
    out.push(v.letter.trim());
  }

  out.push(`## Where the year went`);
  out.push(["| Topic | Saved | Opened |", "|---|---:|---:|", ...s.topics.map((t) => `| ${mdText(t.name)} | ${t.saved} | ${t.opened} |`)].join("\n"));
  if (s.months?.length) {
    out.push(["| Month | Saved | Opened |", "|---|---:|---:|", ...s.months.map((m) => `| ${MON[monthIndex(m.month)]} | ${m.saved} | ${m.opened} |`)].join("\n"));
  }

  out.push(`## Colophon`);
  out.push(colophonText(s, o.voices));
  return out.join("\n\n") + "\n";
}

import { esc, safeHref } from "../shared/escape.ts";
import { fmtCredits } from "../shared/credits.ts";
import type { TopicColor } from "../shared/sample-types.ts";

export { esc, safeHref, fmtCredits };

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MON = MONTHS.map((m) => m.slice(0, 3));

/** "2026-02" -> 1 */
export const monthIndex = (ym: string) => Number(ym.slice(5, 7)) - 1;
export const monthName = (ym: string) => MONTHS[monthIndex(ym)] ?? ym;

export const PALETTE = ["var(--t1)", "var(--t2)", "var(--t3)", "var(--t4)", "var(--t5)", "var(--t6)", "var(--t7)"];
export const OTHER = "var(--t-other)";

/** Colour follows the topic, assigned once: the six biggest, plus the most-opened of the rest (a topic the reader
 * actually read should never be grey). Everything past seven is "Other". */
export function assignColors(topics: Array<{ slug: string; name: string; saved?: number; opened?: number }>): TopicColor[] {
  const sorted = [...topics].sort((a, b) => (b.saved ?? 0) - (a.saved ?? 0) || a.name.localeCompare(b.name));
  const rest = sorted.slice(PALETTE.length - 1);
  const read = rest.reduce<(typeof rest)[number] | null>((best, t) => ((t.opened ?? 0) > (best?.opened ?? 0) ? t : best), null);
  const ordered = read ? [...sorted.slice(0, PALETTE.length - 1), read, ...rest.filter((t) => t !== read)] : sorted;
  return ordered.map((t, i) => ({ slug: t.slug, name: t.name, color: PALETTE[i] ?? OTHER }));
}

export function colorOf(topics: TopicColor[], slug: string | null | undefined): string {
  return topics.find((t) => t.slug === slug)?.color ?? OTHER;
}

export function nameOf(topics: TopicColor[], slug: string | null | undefined): string {
  return topics.find((t) => t.slug === slug)?.name ?? "Other";
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
export const word = (n: number) => WORDS[n] ?? String(n);
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export function fmtMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

export function fmtWhen(iso: string): string {
  const d = new Date(iso);
  const day = d.getUTCDate();
  const mon = MON[d.getUTCMonth()];
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${day} ${mon} ${hh}:${mm} UTC`;
}

export const fmtDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
};

export function juryChip(verdict: string | null | undefined, secondOpinion = true): string {
  if (!secondOpinion && verdict !== "both") return `<span class="jury none">second opinion unavailable</span>`;
  if (verdict === "both") return `<span class="jury both">both picked this</span>`;
  if (verdict === "gpt") return `<span class="jury gpt">only GPT</span>`;
  return `<span class="jury claude">only Claude</span>`;
}

const KW =
  /\b(SELECT|FROM|WHERE|JOIN|LEFT|FULL|OUTER|CROSS|LATERAL|ON|AND|OR|NOT|IS|NULL|AS|GROUP|BY|ORDER|DESC|ASC|LIMIT|WITH|CASE|WHEN|THEN|ELSE|END|FILTER|OVER|PARTITION|DISTINCT|HAVING|INSERT|INTO|VALUES|RETURNING|DELETE|UPDATE|SET|ANY|NULLS|LAST)\b/g;
const FN = /\b(count|round|nullif|coalesce|to_char|date_trunc|rank|row_number|json_agg|json_build_object|least|unnest|cardinality|now)\b(?=\()/g;

/** Light SQL highlighting for the drawer. Input is our own registry text, escaped first. */
export function highlightSql(sql: string): string {
  return esc(sql)
    .replace(/(&#39;[^&]*?&#39;)/g, '<span class="str">$1</span>')
    .replace(KW, '<span class="kw">$1</span>')
    .replace(FN, '<span class="fn">$1</span>')
    .replace(/(\$\d)/g, '<span class="num">$1</span>');
}

/** Two take-away buttons under a kept list; wired by src/client/reading-list.ts. */
export const exportButtons = (file: string) =>
  `<div class="export" data-export-root data-file="${esc(file)}"><button class="btn ghost small" type="button" data-export="csv">Download ${esc(file)}</button><button class="btn ghost small" type="button" data-export="md">Copy as a Markdown reading list</button><span class="muted small" data-export-out aria-live="polite"></span></div>`;

export function link(url: string | null | undefined, text: string, cls = ""): string {
  const href = safeHref(url);
  const c = cls ? ` class="${cls}"` : "";
  return href ? `<a${c} href="${esc(href)}" rel="noopener noreferrer" target="_blank">${esc(text)}</a>` : `<span${c}>${esc(text)}</span>`;
}

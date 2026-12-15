// A pasted pile's short recap: count, topics, three picks with jury chips, two SQL punchlines, the ledger.
import type { PasteResponse, TopicColor } from "../shared/sample-types.ts";
import { assignColors, esc, fmtCredits, fmtMs, link } from "./common.ts";
import { pdfButton } from "./pdf.ts";
import { pickCard } from "./sample.ts";
import { renderHowMadeYours, renderKeepsakePreview } from "./yours-extras.ts";

export interface YoursState extends PasteResponse {
  letGoAt?: string | null;
  keepsake?: { id: string; serial: number } | null;
}

export function pileTopics(r: YoursState): TopicColor[] {
  const rows = (r.results.topics?.rows ?? []) as Array<{ slug: string; name: string; saved: number }>;
  return assignColors(rows.length ? rows : r.topics.map((t) => ({ ...t, saved: 0 })));
}

export function ledgerTable(rows: any[]): string {
  const total = rows.reduce((s, x) => s + Number(x.credits), 0);
  return `<div class="table-scroll"><table class="ledger"><thead><tr><th>Step</th><th>Provider</th><th>Model</th><th class="n">Tokens in</th><th class="n">Out</th><th class="n">Credits</th><th class="n">Time</th></tr></thead><tbody>${rows
    .map(
      (x) =>
        `<tr><td>${esc(x.task)}${x.ok === false ? " (failed)" : ""}</td><td>${esc(x.provider)}</td><td>${esc(x.model)}</td><td class="n">${x.tokens_in}</td><td class="n">${x.tokens_out}</td><td class="n">${fmtCredits(Number(x.credits))}</td><td class="n">${fmtMs(x.ms)}</td></tr>`,
    )
    .join("")}</tbody><tfoot><tr><td colspan="5">${rows.length} calls through Netlify AI Gateway, no API keys</td><td class="n">${fmtCredits(total)}</td><td></td></tr></tfoot></table></div>`;
}

export function renderYours(r: YoursState): string {
  const res = r.results as any;
  const hero = res.hero?.rows?.[0] ?? { saved: r.items.length, opened: 0 };
  const topics = pileTopics(r);
  const pt = res.punch_topic?.rows?.[0];
  const pd = res.punch_domain?.rows?.[0];
  const jury = (res.jury_agreement?.rows ?? []) as any[];
  const items = (res.pile?.rows ?? r.items) as any[];
  const stored = r.mode === "stored";
  const recorded = r.mode === "recorded";
  const notice = recorded
    ? `<p class="notice warn">${esc(r.message ?? "Live runs are resting.")} Here is a recorded paste run instead: ten titles from the sample, sorted through the same code on ${esc((r as any).recordedAt?.slice(0, 10) ?? "build day")}.</p>`
    : r.mode === "stateless"
      ? `<p class="notice warn">${esc(r.note ?? "The database is resting, so this recap lives only on this page.")} The models ran live; nothing was stored.</p>`
      : `<p class="notice">Stored in Netlify Database under an unlisted address only you have. Deleted after 7 days, or when you let it go.</p>`;
  const q = (name: string, text: string) => (stored || r.mode === "stateless" ? `<button class="num" data-q="${name}">${text}</button>` : text);
  const punch = [
    pt ? `<li>Your most-saved topic: <b>${esc(pt.topic)}</b>, ${pt.saved} of ${hero.saved}.<span class="q">${q("punch_topic", "the query")}</span></li>` : "",
    pd && pd.saved > 1
      ? `<li>You saved <b>${pd.saved} things from one site</b>: ${esc(pd.domain)}.<span class="q">${q("punch_domain", "the query")}</span></li>`
      : `<li>${items.some((i) => i.domain) ? "Every link is from a different site. A wide reader, or a restless one." : "No links, only titles. Honest."}<span class="q">${q("punch_domain", "the query")}</span></li>`,
  ].join("");
  const byTopic = topics
    .map((t) => {
      const its = items.filter((i) => i.topic === t.slug);
      if (!its.length) return "";
      return `<li><h3><span class="swatch" style="--c:${t.color}"></span>${esc(t.name)} <span class="n">${its.length}</span></h3><ul>${its
        .map((i) => `<li>${link(i.url, i.title)}${i.domain ? ` <span class="muted small">${esc(i.domain)}</span>` : ""}</li>`)
        .join("")}</ul></li>`;
    })
    .join("");
  const picks = jury
    .slice(0, 3)
    .map((j) => pickCard(j, { swap: !r.letGoAt, secondOpinion: r.secondOpinion, topicName: topics.find((t) => t.slug === items.find((i) => i.id === j.item_id)?.topic)?.name }))
    .join("");
  const letGo = r.letGoAt
    ? `<p class="notice">You let this pile go. ${r.keepsake ? `<a href="/k/${esc(r.keepsake.id)}">Your keepsake, No. ${String(r.keepsake.serial).padStart(4, "0")}</a>` : ""}</p>`
    : stored
      ? `<p class="muted">Keep the three, and let the other ${Math.max(0, hero.saved - 3)} go: one transaction deletes their rows and prints your keepsake. It takes a few seconds.</p><button class="btn accent" type="button" id="y-letgo">Let go of your pile</button>`
      : `<p class="muted">Letting go deletes real rows, so it needs the database, which is resting right now. Meanwhile, here is what a keepsake looks like.</p><a class="btn" href="/k/sample">The sample keepsake</a>`;
  return `<main class="wrap">
  <section class="hero yours-hero" aria-labelledby="y-title">
    ${notice}
    <h1 id="y-title"><span class="line">Saved ${q("hero", String(hero.saved))}.</span><span class="line">Opened ${q("hero", String(hero.opened))}.</span></h1>
    <p class="hero-sub">A paste has no dates, so this is the short recap: <b>${topics.length} ${topics.length === 1 ? "topic" : "topics"}</b>, three picks, and what it cost.</p>
    ${pdfButton("the year i meant to read recap")}
  </section>
  <section class="section" aria-labelledby="y-punch"><div class="section-head"><span class="kicker">Two punchlines</span><h2 id="y-punch">What the SQL says</h2></div><ul class="punch">${punch}</ul></section>
  <section class="section" aria-labelledby="y-picks"><div class="section-head"><span class="kicker">The last week</span><h2 id="y-picks">Three worth the last week of the year</h2>
  <p>Claude sorted and picked; GPT gave a second opinion from the same titles. Neither read the articles. ${q("jury_agreement", "How they agreed")}</p></div>
  <ol class="seven" id="seven-list">${picks || `<li class="empty">No picks came back.</li>`}</ol></section>
  <section class="section" aria-labelledby="y-topics"><div class="section-head"><span class="kicker">Topics</span><h2 id="y-topics">What you were circling</h2></div><ul class="topic-list">${byTopic}</ul></section>
  <section class="section" aria-labelledby="y-ledger"><div class="section-head"><span class="kicker">The receipt</span><h2 id="y-ledger">Every model call, with its cost</h2></div>${ledgerTable(res.ledger?.rows ?? [])}</section>
  ${renderHowMadeYours(r)}
  ${renderKeepsakePreview(r)}
  <section class="section" aria-labelledby="y-letgo-h"><div class="section-head"><span class="kicker">Close the year</span><h2 id="y-letgo-h">Let the rest go</h2></div>${letGo}</section>
</main>`;
}

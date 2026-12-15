// The sample recap, rendered at build time from seed/sample.json (static HTML: first paint needs no function,
// database or model). The client script adds the live controls on top.

import type { SampleData, TopicColor } from "../shared/sample-types.ts";
import {
  MON,
  MONTHS,
  colorOf,
  esc,
  exportButtons,
  fmtCredits,
  fmtDay,
  fmtMs,
  juryChip,
  link,
  monthIndex,
  monthName,
  nameOf,
  OTHER,
  plural,
  word,
} from "./common.ts";

const rows = (d: SampleData, name: keyof SampleData["results"]) => (d.results[name]?.rows ?? []) as any[];

export function heroNumbers(d: SampleData) {
  const h = rows(d, "hero")[0] ?? { saved: 0, opened: 0, pct: 0 };
  return { saved: h.saved as number, opened: h.opened as number, pct: h.pct as number, unread: (h.saved - h.opened) as number };
}

export function ledgerTotals(lines: Array<{ model: string; credits: number; ok?: boolean }>) {
  const credits = lines.reduce((s, r) => s + Number(r.credits || 0), 0);
  const models = [...new Set(lines.map((r) => r.model))];
  return { credits, models, calls: lines.length };
}

/* ---------------------------------------------------------------- strip + paste */

export function pasteBox(opts: { tenTitles: boolean }): string {
  return `<form class="paste" id="paste-form" novalidate>
  <label class="paste-cta" for="paste-text">Or paste a list</label>
  <textarea id="paste-text" name="text" rows="2" spellcheck="false" autocomplete="off"
    placeholder="Paste 10 things you saved and never read, one per line. Titles or links."></textarea>
  <div class="paste-row">
    <button class="btn accent" type="submit" id="paste-go">Sort my pile</button>
    ${opts.tenTitles ? `<button class="linkish" type="button" id="paste-ten">or use ten sample titles</button>` : ""}
    <span class="paste-count" id="paste-count" aria-live="polite"></span>
  </div>
  <p class="paste-error" id="paste-error" role="alert" hidden></p>
  <p class="paste-fine">A paste has no dates, so you get the short recap: count, topics, three picks.
  We store the titles and links you paste under a random address only you have. No account. Unpublished piles are deleted after 7 days; letting go deletes the rows. We never fetch the articles.</p>
</form>`;
}

/** The main call to action: a browser's bookmarks export, read in the browser and sent through the paste flow. */
export function uploadBox(): string {
  return `<div class="upload" id="upload">
  <div class="upload-copy">
    <h2 class="upload-h">Upload your bookmarks</h2>
    <p class="upload-how"><b>Export them first.</b> Chrome: Bookmarks manager, then ⋮, then Export bookmarks. Safari: File, then Export, then Bookmarks. Firefox: Bookmarks, then Manage bookmarks, then Import and Backup, then Export.</p>
  </div>
  <label class="drop" id="drop" for="bm-file">
    <input type="file" id="bm-file" accept=".html,.htm,text/html">
    <span class="drop-main">Drop your bookmarks file here, or <u>choose it</u></span>
    <span class="drop-sub">Your file is read in your browser; only the 40 titles/links are sent.</span>
  </label>
  <p class="upload-status" id="bm-status" role="status" aria-live="polite"></p>
</div>`;
}

/* ---------------------------------------------------------------- hero + run */

function hero(d: SampleData): string {
  const h = heroNumbers(d);
  return `<section class="hero" aria-labelledby="hero-title">
  <h1 id="hero-title">
    <span class="line">Saved <button class="num" data-q="hero" aria-label="Saved ${h.saved}: show the query">${h.saved}</button>.</span>
    <span class="line">Opened <button class="num" data-q="hero" aria-label="Opened ${h.opened}: show the query">${h.opened}</button>.</span>
  </h1>
  <p class="hero-sub">That is <b>${String(h.pct).replace(/\.0$/, "")}%</b>. Every one is listed below. Numbers with a dotted underline open the query behind them.</p>
  ${run(d)}
  ${receipt(d)}
</section>`;
}

export function runColumns(d: Pick<SampleData, "proof" | "topics">, assign: Record<string, string>, opts: { animate: boolean; moved?: string[] }): string {
  const { proof } = d;
  return proof.columns
    .map((c, ci) => {
      const items = proof.items.filter((i) => assign[i.id] === c.slug);
      const color = colorOf(d.topics, c.slug);
      return `<div class="run-col" style="--c:${color}">
      <h3><span class="swatch" aria-hidden="true"></span>${esc(c.name)} <span class="mono muted">${items.length}</span></h3>
      ${items
        .map((i, k) => {
          const moved = opts.moved?.includes(i.id) ? " moved" : "";
          const anim = opts.animate ? ` drop" style="animation-delay:${(ci * 0.07 + k * 0.16).toFixed(2)}s` : "";
          return `<div class="chip${moved}${anim}" data-id="${esc(i.id)}" title="${esc(i.title)}"><span class="t">${esc(i.title)}</span></div>`;
        })
        .join("")}
    </div>`;
    })
    .join("");
}

export function tickerHtml(r: { model: string; tokensIn: number; tokensOut: number; credits: number; ms: number }, label: string): string {
  return `<span><b>${esc(r.model)}</b></span><span>${r.tokensIn} tokens in</span><span>${r.tokensOut} out</span><span>${fmtCredits(r.credits)} credits</span><span>${fmtMs(r.ms)}</span><span>${label}</span>`;
}

const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function run(d: SampleData): string {
  const r = d.proof.recorded;
  return `<div class="run" id="run" aria-live="polite">
  <div class="run-head">
    <h2>${upFirst(word(d.proof.items.length))} titles, sorted by a model <span class="badge" id="run-badge">recorded ${esc(fmtDay(r.at))}</span></h2>
    <button class="btn live" type="button" id="run-live"><span class="dot" aria-hidden="true"></span>Run it again, live</button>
  </div>
  <div class="run-cols" id="run-cols" style="--cols:${d.proof.columns.length}">${runColumns(d, r.assign, { animate: false })}</div>
  <div class="ticker" id="run-ticker">${tickerHtml(r, `recorded ${esc(fmtDay(r.at))} through Netlify AI Gateway, no API keys`)}</div>
  <div class="run-diff" id="run-diff"></div>
</div>`;
}

function receipt(d: SampleData): string {
  const h = heroNumbers(d);
  const led = rows(d, "ledger");
  const t = ledgerTotals(led);
  const has = (m: string) => t.models.includes(m);
  const parts = [
    has("claude-haiku-5-5") ? `sorted by <span class="mono">claude-haiku-5-5</span>` : "",
    has("gpt-5.4-nano") ? `second opinion <span class="mono">gpt-5.4-nano</span>` : "",
    has("claude-sonnet-5-5") ? `learned section <span class="mono">claude-sonnet-5-5</span>` : "",
  ].filter(Boolean);
  return `<p class="receipt">${h.saved} rows in Netlify Database. ${parts.join(", ")}. ${plural(t.calls, "model call")}, ${fmtCredits(t.credits)} credits through Netlify AI Gateway. <button class="linkish" type="button" data-open="how">How this was made</button></p>`;
}

/* ---------------------------------------------------------------- the map */

interface MonthAgg {
  month: string;
  saved: number;
  opened: number;
  segs: Array<{ slug: string; name: string; saved: number; opened: number; color: string }>;
}

export function monthAggs(d: SampleData): MonthAgg[] {
  const map = rows(d, "map");
  const named = new Set(d.topics.filter((t) => t.color !== OTHER).map((t) => t.slug));
  const out: MonthAgg[] = [];
  const year = (map[0]?.month ?? "2026-01").slice(0, 4);
  for (let m = 0; m < 12; m++) {
    const ym = `${year}-${String(m + 1).padStart(2, "0")}`;
    const rs = map.filter((r) => r.month === ym);
    const segs: MonthAgg["segs"] = [];
    let other = { slug: "other", name: "Other", saved: 0, opened: 0, color: OTHER };
    for (const t of d.topics) {
      const r = rs.find((x) => x.topic === t.slug);
      if (!r) continue;
      if (named.has(t.slug)) segs.push({ slug: t.slug, name: t.name, saved: r.saved, opened: r.opened, color: t.color });
      else other = { ...other, saved: other.saved + r.saved, opened: other.opened + r.opened };
    }
    if (other.saved) segs.push(other);
    out.push({ month: ym, saved: rs.reduce((s, r) => s + r.saved, 0), opened: rs.reduce((s, r) => s + r.opened, 0), segs });
  }
  return out;
}

function mapSvg(aggs: MonthAgg[]): string {
  const W = 1080;
  const H = 320;
  const top = 18;
  const base = 262;
  const colW = W / 12;
  const barW = 46;
  const max = Math.max(...aggs.map((a) => a.saved), 1);
  const scale = (base - top) / max;
  const gridVals = [Math.round(max / 2), max];
  let out = `<svg class="map-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="map-title map-desc">
  <title id="map-title">Saved and opened, month by month</title>
  <desc id="map-desc">${aggs.map((a) => `${monthName(a.month)}: ${a.saved} saved, ${a.opened} opened`).join(". ")}.</desc>`;
  for (const g of gridVals) {
    const y = base - g * scale;
    out += `<line class="grid" x1="0" x2="${W}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke-dasharray="2 4"/><text class="m-count" x="${W}" y="${(y - 5).toFixed(1)}" text-anchor="end">${g}</text>`;
  }
  out += `<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="var(--ink)" stroke-width="1"/>`;
  aggs.forEach((a, i) => {
    const x = i * colW + (colW - barW) / 2 - 6;
    let y = base;
    a.segs.forEach((s, k) => {
      const h = s.saved * scale;
      const gap = k === 0 ? 0 : 2;
      const yy = y - h;
      const r = k === a.segs.length - 1 ? 4 : 0;
      out += `<rect class="bar" tabindex="0" x="${x.toFixed(1)}" y="${(yy + gap).toFixed(1)}" width="${barW}" height="${Math.max(0, h - gap).toFixed(1)}" rx="${r}" fill="${s.color}"
        data-tip="${esc(`${monthName(a.month)} · ${s.name}|${s.saved} saved, ${s.opened} opened`)}"><title>${esc(`${monthName(a.month)}, ${s.name}: ${s.saved} saved, ${s.opened} opened`)}</title></rect>`;
      y = yy;
    });
    // the opened sliver, on the same scale
    const oh = a.opened * scale;
    if (a.opened) {
      out += `<rect class="bar" tabindex="0" x="${(x + barW + 4).toFixed(1)}" y="${(base - oh).toFixed(1)}" width="7" height="${oh.toFixed(1)}" rx="2" fill="url(#hatch)" stroke="var(--ink)" stroke-width="1"
        data-tip="${esc(`${monthName(a.month)}|${a.opened} of ${a.saved} opened`)}"><title>${esc(`${monthName(a.month)}: ${a.opened} of ${a.saved} opened`)}</title></rect>`;
    }
    const cx = x + barW / 2 + 5;
    out += `<text class="m-label" x="${cx.toFixed(1)}" y="${base + 22}" text-anchor="middle">${MON[i].toUpperCase()}</text>`;
    out += `<text class="m-count" x="${cx.toFixed(1)}" y="${base + 40}" text-anchor="middle">${a.saved}·${a.opened}</text>`;
  });
  out += `<defs><pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="var(--paper)"/><line x1="0" y1="0" x2="0" y2="4" stroke="var(--ink)" stroke-width="2.2"/></pattern></defs>`;
  return out + `</svg>`;
}

function mapBarsH(aggs: MonthAgg[]): string {
  const max = Math.max(...aggs.map((a) => a.saved), 1);
  return `<div class="map-bars-h" aria-hidden="true">${aggs
    .map(
      (a, i) => `<div class="hbar"><span class="lbl">${MON[i].toUpperCase()}</span><span class="track" style="width:${((a.saved / max) * 100).toFixed(1)}%">${a.segs
        .map((s) => `<span class="seg" style="--c:${s.color};flex:${s.saved}"></span>`)
        .join("")}</span><span class="n">${a.saved}·${a.opened}</span></div>`,
    )
    .join("")}</div>`;
}

function legend(d: SampleData, aggs: MonthAgg[]): string {
  const used = new Set(aggs.flatMap((a) => a.segs.map((s) => s.slug)));
  const items = d.topics.filter((t) => t.color !== OTHER && used.has(t.slug));
  return `<ul class="legend">${items.map((t) => `<li><span class="swatch" style="--c:${t.color}"></span>${esc(t.name)}</li>`).join("")}${
    used.has("other") ? `<li><span class="swatch" style="--c:${OTHER}"></span>Other</li>` : ""
  }<li><span class="opened-key" aria-hidden="true"></span>Opened</li></ul>`;
}

function monthList(d: SampleData, aggs: MonthAgg[]): string {
  return `<ol class="months">${aggs
    .map((a) => {
      const line = d.monthLines.find((m) => m.month === a.month);
      const kept = a.saved > 0 && a.opened / a.saved >= 0.5;
      return `<li${kept ? ' class="kept"' : ""}><span class="m">${monthName(a.month)}${line?.label ? `: <em>${esc(line.label)}</em>` : ""}</span>
      <span class="n">${a.saved} saved, ${a.opened} opened.</span> ${line?.caption ? esc(capFirst(line.caption)) : ""}</li>`;
    })
    .join("")}</ol>`;
}

const capFirst = (s: string) => {
  const t = s.trim().replace(/[.]*$/, ".");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function mapSection(d: SampleData): string {
  const aggs = monthAggs(d);
  return `<section class="section" id="map" aria-labelledby="map-h">
  <div class="section-head"><span class="kicker">The year</span><h2 id="map-h">Twelve months of good intentions</h2>
  <p>Each column is what was saved that month, coloured by topic. The thin striped bar beside it is what was opened. <button class="linkish" type="button" data-q="map">See the query</button></p></div>
  <div class="map-wrap" id="map-wrap">${mapSvg(aggs)}${mapBarsH(aggs)}<div class="tooltip" id="map-tip" role="status"></div></div>
  ${legend(d, aggs)}
  ${monthList(d, aggs)}
</section>`;
}

/* ---------------------------------------------------------------- learned + made */

function learnedSection(d: SampleData): string {
  const cites = rows(d, "citations");
  const kept = cites.filter((c) => c.sources > 0);
  const dropped = cites.filter((c) => c.sources === 0);
  const made = rows(d, "made");
  const back = rows(d, "kept_coming_back");
  const punchT = rows(d, "punch_topic")[0];
  const punchD = rows(d, "punch_domain")[0];
  const ideas = kept
    .map(
      (c) => `<li class="idea"><div><h3>${esc(c.idea)}</h3>${c.detail ? `<p>${esc(c.detail)}</p>` : ""}</div>
    <div class="notes">${(c.highlights as any[])
      .map((h) =>
        h.kind === "quote"
          ? `<figure class="note quote"><blockquote>“${esc(h.text)}”</blockquote><figcaption>${esc(h.attribution ?? "")}${h.attribution ? ", " : ""}${link(h.url, h.title)}</figcaption></figure>`
          : `<div class="note mine"><p><span class="who">Margin note</span>${esc(h.text)}</p><div class="src">on ${link(h.url, h.title)}</div></div>`,
      )
      .join("")}</div></li>`,
    )
    .join("");
  const droppedHtml = dropped.length
    ? `<div class="dropped"><b>${word(dropped.length).replace(/^./, (c) => c.toUpperCase())} ${dropped.length === 1 ? "idea" : "ideas"} dropped: no highlight backed ${dropped.length === 1 ? "it" : "them"}.</b>
      The model suggested ${dropped.length === 1 ? "it" : "them"} from titles alone. In the database an idea can only cite a highlight that exists, and nothing you read backs ${dropped.length === 1 ? "this one" : "these"}.
      <ul>${dropped.map((c) => `<li><s>${esc(c.idea)}</s></li>`).join("")}</ul> <button class="linkish" type="button" data-q="citations">See the query</button></div>`
    : `<p class="muted small">Every idea here cites at least one highlight. <button class="linkish" type="button" data-q="citations">See the query</button></p>`;
  const madeHtml = made.length
    ? `<div class="made">${made
        .map(
          (m) => `<div class="made-card"><span class="caps">Made in ${monthName(m.made_at.slice(0, 7))}</span>
        <p>${m.peak_saved ? `${m.peak_saved} saves about ${esc(m.topic)} in ${monthName(m.peak_month)}. ` : ""}In ${monthName(m.made_at.slice(0, 7))}: <b>${esc(m.title)}</b>.</p>
        <div class="from">Fed by ${(m.sources ?? []).slice(0, 3).map((s: any) => link(s.url, s.title)).join(", ")}</div></div>`,
        )
        .join("")}</div>`
    : "";
  const backHtml = back.length
    ? `<ul class="kept-coming" aria-label="Topics you kept coming back to">${back
        .slice(0, 4)
        .map((b) => `<li><b>${esc(b.topic)}</b>: saved in ${b.months} of 12 months</li>`)
        .join("")}${punchT ? `<li>Most-saved topic never opened: <b>${esc(punchT.topic)}</b> (${punchT.saved})</li>` : ""}${
        punchD ? `<li><b>${punchD.saved}</b> things from <b>${esc(punchD.domain)}</b></li>` : ""
      }</ul>`
    : "";
  return `<section class="section" id="learned" aria-labelledby="learned-h">
  <div class="section-head"><span class="kicker">Learned, made</span><h2 id="learned-h">What the year actually left behind</h2>
  <p>${kept.length} ideas, each beside the highlights that back it: this reader's own margin notes and the lines they underlined. Then the three things they made, and what fed them.</p></div>
  <ol class="ideas">${ideas}</ol>
  ${droppedHtml}
  ${madeHtml}
  ${backHtml}
</section>`;
}

/* ---------------------------------------------------------------- the seven */

export function pickCard(j: any, opts: { swap: boolean; secondOpinion?: boolean; topicName?: string }): string {
  const reason = j.claude_reason ?? j.gpt_reason ?? "";
  return `<li class="pick" data-id="${esc(j.item_id)}"><h3>${link(j.url, j.title)}</h3>
  <p class="why">${esc(reason)}</p>
  <div class="meta">${juryChip(j.verdict, opts.secondOpinion ?? true)}${j.domain ? `<span class="dom">${esc(j.domain)}</span>` : ""}${opts.topicName ? `<span>${esc(opts.topicName)}</span>` : ""}${
    opts.swap ? `<button class="notthis" type="button" data-swap="${esc(j.item_id)}">not this one</button>` : ""
  }</div></li>`;
}

function sevenSection(d: SampleData): string {
  const jury = rows(d, "jury_agreement");
  const h = heroNumbers(d);
  const pileRows = rows(d, "pile");
  const topicOf = new Map(pileRows.map((p) => [p.id, p.topic]));
  const seven = jury.slice(0, 7);
  const years = h.opened ? h.unread / h.opened : Infinity;
  const until = Number.isFinite(years) ? 2026 + Math.ceil(years) : null;
  return `<section class="section" id="seven" aria-labelledby="seven-h">
  <div class="section-head"><span class="kicker">The last week</span><h2 id="seven-h">The year is not over. Seven for its last week.</h2></div>
  <p class="seven-intro">Two models from two providers each ranked the unread pile. A second provider is a cheap check on the first. Both worked from titles and the saving pattern; neither read the articles. <button class="linkish" type="button" data-q="jury_agreement">See how they agreed</button></p>
  <ol class="seven" id="seven-list">${seven.map((j) => pickCard(j, { swap: true, topicName: nameOf(d.topics, topicOf.get(j.item_id)) })).join("")}</ol>
  ${exportButtons("seven.csv")}
  ${until ? `<p class="pace">At this year's pace, ${h.opened} opened in twelve months, the other <b>${h.unread - 7}</b> would be read by <b>${until}</b>.</p>` : ""}
</section>`;
}

/* ---------------------------------------------------------------- the pile */

export const PILE_FIRST = 40;

export function pileRowsHtml(items: any[], topics: TopicColor[]): string {
  return items
    .map(
      (p) => `<li><span class="mo">${p.month ? MON[monthIndex(p.month)] : "—"}</span><span class="t">${link(p.url, p.title)}${p.domain ? `<span class="d">${esc(p.domain)}</span>` : ""}</span>
      <span class="tp"><span class="swatch" style="--c:${colorOf(topics, p.topic)}"></span>${esc(nameOf(topics, p.topic))}</span><span class="st${p.state === "opened" ? " opened" : ""}">${p.state === "opened" ? "opened" : "unread"}</span></li>`,
    )
    .join("");
}

function pileSection(d: SampleData): string {
  const pile = rows(d, "pile");
  const h = heroNumbers(d);
  return `<section class="section" id="pile" aria-labelledby="pile-h">
  <div class="section-head"><span class="kicker">The whole pile</span><h2 id="pile-h">All ${h.saved}, nothing hidden</h2></div>
  <div class="filters" role="group" aria-label="Filter the pile">
    <label class="sr-only" for="f-month">Month</label>
    <select id="f-month"><option value="">Every month</option>${MONTHS.map((m, i) => `<option value="${i}">${m}</option>`).join("")}</select>
    <label class="sr-only" for="f-topic">Topic</label>
    <select id="f-topic"><option value="">Every topic</option>${d.topics.map((t) => `<option value="${esc(t.slug)}">${esc(t.name)}</option>`).join("")}</select>
    <span class="seg" role="group" aria-label="State"><button type="button" data-state="" aria-pressed="true">All</button><button type="button" data-state="opened" aria-pressed="false">Opened</button><button type="button" data-state="unread" aria-pressed="false">Unread</button></span>
    <span class="count" id="pile-count">${h.saved} items</span>
  </div>
  <ul class="pile" id="pile-list">${pileRowsHtml(pile.slice(0, PILE_FIRST), d.topics)}</ul>
  <div class="pile-more"><button class="btn ghost small" type="button" id="pile-more">Show all ${pile.length}</button></div>
</section>`;
}

/* ---------------------------------------------------------------- page */

export function letGoBar(text: string, button: string): string {
  return `<div class="letgo-bar" id="letgo-bar" role="region" aria-label="Close the year"><p>${text}</p><button class="btn small" type="button" id="letgo-open">${button}</button></div>`;
}

export function shellParts() {
  return `<div class="scrim" id="scrim"></div>
<aside class="drawer" id="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" aria-hidden="true">
  <div class="drawer-head"><div><span class="caps" id="drawer-kicker"></span><h2 id="drawer-title"></h2></div><button class="close" type="button" id="drawer-close" aria-label="Close">×</button></div>
  <div class="drawer-body" id="drawer-body"></div>
</aside>
<div class="ritual" id="ritual" role="dialog" aria-modal="true" aria-label="Letting go" aria-hidden="true">
  <div class="ritual-top"><span class="caps muted" id="ritual-kicker">Letting go</span><button class="btn ghost small" type="button" id="ritual-skip">Skip</button></div>
  <div class="ritual-stage" id="ritual-stage"></div>
</div>`;
}

export type NavPage = "home" | "how" | "sample" | "";

/** The one nav every page shares: Home · How it works · Test it out. */
export function masthead(current: NavPage = ""): string {
  const link = (page: NavPage, href: string, label: string) =>
    `<a class="navlink" href="${href}"${page === current ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<header class="wrap"><div class="masthead"><a class="title" href="/">The Year I Meant to Read <span>· 2026</span></a>
  <nav class="sitenav" aria-label="Site">${link("home", "/", "Home")}${link("how", "/how", "How it works")}${link("sample", "/sample", "Test it out")}</nav></div></header>`;
}

/** Home: what this is, and the two ways in. Nothing else. */
export function renderHome(): string {
  return `${masthead("home")}
<main class="wrap home" id="top">
  <p class="home-what">See the year you meant to read. Upload your browser bookmarks; two models sort them, pick seven worth your last week of 2026, and help you let the rest go.</p>
  <section class="home-ways" id="strip" aria-label="Your own pile">
    ${uploadBox()}
    ${pasteBox({ tenTitles: true })}
  </section>
  <p class="home-more">New here? <a href="/sample">Test it out</a> on a made-up reader's year, or read <a href="/how">how it works</a>.</p>
</main>`;
}

/** How it works: five steps, privacy, the two Netlify primitives. */
export function renderHow(): string {
  const steps: Array<[string, string]> = [
    ["Export your bookmarks", "Any browser can save them as one HTML file: Chrome, Safari, Firefox, Edge."],
    ["Your browser reads the file", "Links that are not web pages and duplicates are dropped. Only your 40 most recent titles and links are sent."],
    ["Netlify Database keeps them", "The pile is stored in Postgres under an unlisted address. Every number you see comes from a named SQL query you can open and read."],
    ["Two models sort and pick", "Through Netlify AI Gateway, Claude sorts the pile into topics and GPT checks it; seven picks for the last week of 2026, each with a reason."],
    ["Let the rest go, keep a keepsake", "One button runs a real DELETE on everything you will not read. What stays becomes a keepsake page you can share, download as a reading list or save as a PDF."],
  ];
  return `${masthead("how")}
<main class="wrap how-page" id="top">
  <h1 class="page-title">How it works</h1>
  <ol class="howto-steps">${steps.map(([h, p]) => `<li><h2>${h}</h2><p>${p}</p></li>`).join("")}</ol>
  <p class="how-line"><b>Privacy.</b> Your file is read in your browser; only the 40 titles and links are sent. No account. Unpublished piles are deleted after 7 days, and letting go deletes the rows. We never fetch the articles.</p>
  <p class="how-line"><b>Built on two Netlify primitives.</b> Netlify Database holds the pile and answers every figure with SQL; Netlify AI Gateway runs the models with no API keys in the code.</p>
  <p class="how-line"><a class="btn accent" href="/">Upload your bookmarks</a> <a class="btn ghost" href="/sample">Test it out on a sample</a></p>
</main>`;
}

export function footer(): string {
  return `<footer class="wrap foot">
  <div><p><b>The Year I Meant to Read</b> is a look back at what you read, learned and made this year, and at the pile you saved and never opened.</p>
  <p>Built on Netlify: the pile lives in Netlify Database and its figures come from named SQL queries; the sorting, picks and letters run through Netlify AI Gateway with no API keys.</p></div>
  <div><p>The sample reader is made up; the links are real and belong to their authors. Pasted piles are private, unlisted and deleted after 7 days.</p>
  <p><a href="/k/sample">The sample keepsake</a> · <button class="linkish" type="button" data-open="how">How this was made</button></p></div>
</footer>`;
}

export function renderSample(d: SampleData): string {
  const h = heroNumbers(d);
  return `${masthead("sample")}
<main class="wrap" id="top">
  <section class="tldr" aria-label="What you are looking at">
    <p class="tldr-kicker"><span class="tag">Sample</span> Test it out</p>
    <p><b>The Year I Meant to Read</b> looks back at everything you saved to read later and never opened, and helps you let it go.</p>
    <p>This page is a made-up backend engineer's 2026, with real links: their numbers, what they learned, seven picks and the pile. Try the buttons; nothing here is yours. <a href="/">Upload your own bookmarks</a>.</p>
  </section>
  ${hero(d)}
  ${mapSection(d)}
  ${learnedSection(d)}
  ${sevenSection(d)}
  ${pileSection(d)}
  <section class="sample-end" aria-label="The keepsake and how this was made">
    <div>
      <h2>The sample keepsake</h2>
      <p>Letting go ends in a keepsake: the seven you kept, a short letter about the year, and the numbers, on one page you can share, download or print.</p>
      <p><a class="btn" href="/k/sample">Open the sample keepsake</a></p>
    </div>
    <div>
      <h2>How this was made</h2>
      <p>Netlify Database holds the pile and every figure is a named SQL query; Netlify AI Gateway runs Claude, GPT and Gemini with no API keys, and every model call is in a ledger.</p>
      <p><button class="btn ghost" type="button" data-open="how">Every query and model call</button> <a class="linkish" href="/how">How it works</a></p>
    </div>
  </section>
</main>
${footer()}
${letGoBar(`To close the year: keep seven, let <b>${h.unread - 7}</b> go.`, "Let the rest go")}
${shellParts()}`;
}

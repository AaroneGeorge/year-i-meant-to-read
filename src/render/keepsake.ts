// The keepsake: a permanent front page. Rendered at build time for the sample, and by the /k/<id> function for
// visitors, from a frozen snapshot. The cover is typography drawn from the pile's own numbers; no model draws it.

import type { KeepsakeSnapshot } from "../shared/types.ts";
import { MON, esc, fmtCredits, fmtDay, juryChip, link, monthIndex } from "./common.ts";

export const serialText = (n: number) => `No. ${String(n).padStart(4, "0")}`;

function coverSvg(s: KeepsakeSnapshot, serial: number): string {
  const W = 600;
  const H = 800;
  const unread = s.saved - s.opened;
  const topics = s.topics.slice(0, 6);
  const maxT = Math.max(...topics.map((t) => t.saved), 1);
  const big = String(s.saved);
  const bigSize = big.length >= 3 ? 250 : 300;
  // Topic lines, largest first, only as many as fit above the month strip (its tallest bar tops out at H - 104).
  const floor = H - 104 - 14;
  let y = 452;
  const parts: string[] = [];
  for (const [i, t] of topics.entries()) {
    // Fraunces averages about 0.5 em per character; keep each name clear of the count column (W - 80 - 70 wide).
    const fit = (W - 150) / (Math.min(t.name.length, 26) * 0.5);
    const size = Math.round(Math.min(20 + 26 * Math.sqrt(t.saved / maxT), fit));
    const next = y + size + (i === 0 ? 0 : 10);
    if (next > floor) break;
    y = next;
    const name = t.name.length > 26 ? t.name.slice(0, 25) + "…" : t.name;
    parts.push(`<text x="40" y="${y}" font-size="${size}" font-family="Fraunces, Georgia, serif" font-weight="${i === 0 ? 600 : 420}" fill="#f4efe6" style="font-variation-settings:'opsz' 72">${esc(name)}</text>
      <text x="${W - 40}" y="${y}" font-size="15" font-family="JetBrains Mono, monospace" fill="#b9b0a2" text-anchor="end">${t.saved}${t.opened ? ` / ${t.opened}` : ""}</text>`);
  }
  const lines = parts.join("");
  // a strip of twelve months (sample) or of topic sizes (paste), like a barcode along the foot
  const bars = s.months?.length ? s.months.map((m) => ({ label: MON[monthIndex(m.month)][0], v: m.saved, o: m.opened })) : s.topics.map((t) => ({ label: "", v: t.saved, o: t.opened }));
  const maxB = Math.max(...bars.map((b) => b.v), 1);
  const bw = (W - 80) / Math.max(bars.length, 1);
  const strip = bars
    .map((b, i) => {
      const h = 6 + 46 * (b.v / maxB);
      const x = 40 + i * bw;
      const oh = b.v ? (b.o / b.v) * h : 0;
      return `<rect x="${(x + 2).toFixed(1)}" y="${(H - 52 - h).toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${h.toFixed(1)}" fill="#3a3630"/>
      <rect x="${(x + 2).toFixed(1)}" y="${(H - 52 - oh).toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${oh.toFixed(1)}" fill="#e2622b"/>
      ${b.label ? `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 34}" font-size="11" font-family="Instrument Sans, sans-serif" fill="#8d8579" text-anchor="middle">${b.label}</text>` : ""}`;
    })
    .join("");
  return `<svg class="cover" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cover: ${s.saved} saved, ${s.opened} opened, ${s.deleted} let go">
  <rect width="${W}" height="${H}" fill="#1a1815"/>
  <rect x="20" y="20" width="${W - 40}" height="${H - 40}" fill="none" stroke="#3a3630"/>
  <text x="40" y="70" font-size="14" letter-spacing="3.5" font-family="Instrument Sans, sans-serif" font-weight="700" fill="#b9b0a2">THE YEAR I MEANT TO READ</text>
  <text x="${W - 40}" y="70" font-size="14" font-family="JetBrains Mono, monospace" fill="#b9b0a2" text-anchor="end">${esc(serialText(serial))}</text>
  <text x="32" y="${118 + bigSize * 0.78}" font-size="${bigSize}" font-family="Fraunces, Georgia, serif" font-weight="300" letter-spacing="-12" fill="#f4efe6" style="font-variation-settings:'opsz' 144">${esc(big)}</text>
  <text x="44" y="${150 + bigSize * 0.78}" font-size="30" font-family="Fraunces, Georgia, serif" font-style="italic" fill="#f4efe6" style="font-variation-settings:'opsz' 36">saved to read later.</text>
  <text x="44" y="${190 + bigSize * 0.78}" font-size="30" font-family="Fraunces, Georgia, serif" fill="#e2622b" style="font-variation-settings:'opsz' 36">${s.opened} opened · ${s.deleted ? `${s.deleted} let go` : `${unread} unread`}</text>
  <line x1="40" x2="${W - 40}" y1="${452 - 6}" y2="${452 - 6}" stroke="#3a3630"/>
  ${lines}
  ${strip}
</svg>`;
}

function letterHtml(letter: string): string {
  const paras = letter
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  return paras
    .map((p, i) => {
      if (i === 0 && /^Dear January,?$/i.test(p)) return `<p class="salute">${esc(p)}</p>`;
      // The sign-off: a short last line, or a closing ("With affection,") followed by "December".
      if (i === paras.length - 1 && (p.length < 40 || (/December\.?$/.test(p) && p.length < 90)))
        return `<p class="sign">${esc(p).replace(/\n/g, "<br>")}</p>`;
      return `<p>${esc(p).replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
}

export function colophon(s: KeepsakeSnapshot): string {
  const credits = s.ledger.reduce((t, r) => t + Number(r.credits || 0), 0);
  const models = [...new Set(s.ledger.map((r) => r.model))];
  const letterBy = s.letterSource === "model" ? "The letter was written by claude-haiku-5-5 from these numbers and nothing else." : "The model was not available, so the letter is a plain template.";
  return `<p>Typeset from ${s.saved} rows in Netlify Database${s.deleted ? `, ${s.deleted} of them deleted in the same transaction that numbered this edition` : ""}. Sorted and picked by ${models.map((m) => `<span class="mono">${esc(m)}</span>`).join(", ")} through Netlify AI Gateway: ${s.ledger.length} calls, ${fmtCredits(credits)} credits. ${letterBy}</p>`;
}

export function renderKeepsake(opts: { snapshot: KeepsakeSnapshot; letter: string; serial: number; isSample: boolean; createdAt: string }): string {
  const s = opts.snapshot;
  const kept = s.kept
    .map(
      (k, i) => `<li><span class="kn">${i + 1}</span><div><h3>${link(k.url, k.title)}</h3>${k.reason ? `<p>${esc(k.reason)}</p>` : ""}<div class="km">${juryChip(k.verdict)}${k.domain ? `<span>${esc(k.domain)}</span>` : ""}</div></div></li>`,
    )
    .join("");
  return `<main class="edition wrap">
  <div class="ed-top"><span>${opts.isSample ? "Sample edition" : "Private edition, unlisted"}</span><span>${esc(serialText(opts.serial))}</span><span>${esc(fmtDay(opts.createdAt))} 2026</span></div>
  <h1 class="ed-title">The Year I Meant to Read</h1>
  <div class="ed-dateline"><span>2026 edition</span><span>${s.saved} saved · ${s.opened} opened${s.deleted ? ` · ${s.deleted} let go` : ""}</span><span>${s.kept.length} kept</span></div>
  <div class="ed-grid">
    <figure class="ed-cover">${coverSvg(s, opts.serial)}</figure>
    <article class="ed-letter" aria-label="The letter">
      <span class="caps">The letter</span>
      ${letterHtml(opts.letter)}
    </article>
  </div>
  <section class="ed-kept" aria-labelledby="kept-h">
    <h2 id="kept-h">${s.kept.length === 7 ? "Seven" : s.kept.length === 3 ? "Three" : s.kept.length} left, for the last week of the year</h2>
    <ol>${kept}</ol>
  </section>
  <section class="ed-colophon"><span class="caps">Colophon</span>${colophon(s)}</section>
  <div class="ed-actions" id="ed-actions">
    <button class="btn" type="button" id="share">Share this page</button>
    ${opts.isSample ? `<a class="btn ghost" href="/#strip">Make one from your own pile</a>` : `<a class="btn ghost" href="/">Make another</a>`}
    <span class="muted small" id="share-out" aria-live="polite"></span>
  </div>
</main>`;
}

export function renderKeepsakeGone(kind: "deleted" | "missing" | "resting"): string {
  const text = {
    deleted: ["This edition was taken down.", "Its owner deleted it, with the pile it came from. Only its serial number stays, so later editions keep theirs."],
    missing: ["There is no edition at this address.", "Check the link, or start your own."],
    resting: ["This edition is in the archive, and the archive is resting.", "Try again shortly. Meanwhile, here is the sample edition."],
  }[kind];
  return `<main class="edition wrap"><h1 class="ed-title">The Year I Meant to Read</h1>
  <div class="ed-empty"><h2>${text[0]}</h2><p>${text[1]}</p><p><a class="btn" href="/k/sample">The sample edition</a> <a class="btn ghost" href="/">Start your own</a></p></div></main>`;
}

export function renderDeletePage(id: string): string {
  return `<main class="edition wrap"><h1 class="ed-title">The Year I Meant to Read</h1>
  <div class="ed-empty" id="del" data-id="${esc(id)}"><h2>Delete this edition?</h2>
  <p>This takes the page at <a href="/k/${esc(id)}">/k/${esc(id)}</a> down for good, and deletes the pile it came from (the three titles you kept included). Only the serial number stays, marked deleted.</p>
  <p><button class="btn accent" type="button" id="del-go">Delete it</button> <a class="btn ghost" href="/k/${esc(id)}">Keep it</a></p>
  <p class="muted small" id="del-out" role="status"></p></div></main>`;
}

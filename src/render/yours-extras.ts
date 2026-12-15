// Two sections for a visitor's own recap at /y/<id>: a preview of the keepsake their pile would print, and how this
// run was made. Both are built only from data the recap already has (the stored query results); no model is called.
import type { KeepsakeSnapshot, KeptItem, LedgerLine } from "../shared/types.ts";
import { esc, fmtCredits, fmtMs, juryChip, link, plural } from "./common.ts";
import { coverSvg, letterHtml } from "./keepsake.ts";
import type { YoursState } from "./yours.ts";

/** The snapshot a let-go would freeze now, keeping the top three picks. */
export function previewSnapshot(r: YoursState): KeepsakeSnapshot {
  const res = r.results as any;
  const hero = res.hero?.rows?.[0] ?? { saved: r.items.length, opened: 0 };
  const items = (res.pile?.rows ?? r.items) as any[];
  const jury = (res.jury_agreement?.rows ?? []) as any[];
  const topicRows = (res.topics?.rows ?? []) as any[];
  const topics = topicRows.length
    ? topicRows.map((t) => ({ name: String(t.name), saved: Number(t.saved) || 0, opened: Number(t.opened) || 0 }))
    : r.topics.map((t) => ({ name: t.name, saved: items.filter((i) => i.topic === t.slug).length, opened: 0 }));
  const kept: KeptItem[] = jury.slice(0, 3).map((j) => ({
    id: String(j.item_id),
    title: String(j.title ?? ""),
    url: j.url ?? null,
    domain: j.domain ?? null,
    reason: j.claude_reason ?? j.gpt_reason ?? null,
    verdict: j.verdict ?? "claude",
  }));
  return {
    kind: "paste",
    saved: Number(hero.saved) || 0,
    opened: Number(hero.opened) || 0,
    deleted: 0,
    topics,
    kept,
    ledger: (res.ledger?.rows ?? []) as LedgerLine[],
    letterSource: "template",
    createdAt: new Date().toISOString(),
  };
}

/** The plain letter the let-go prints when no model writes it (same wording as the server's template). */
export function previewLetter(s: KeepsakeSnapshot): string {
  const top = s.topics[0];
  const letGo = Math.max(0, s.saved - s.kept.length);
  return [
    "Dear January,",
    `You saved ${s.saved} things for later.${top ? ` ${top.name} took the most room, ${top.saved} of them.` : ""} Later turned out to be a busy month, every month.`,
    `Today I kept ${s.kept.length} and let the other ${letGo} go. They were good intentions, not debts. The ones I kept are the ones I still want to read.`,
    "December",
  ].join("\n\n");
}

export function renderKeepsakePreview(r: YoursState): string {
  const head = `<div class="section-head"><span class="kicker">Your keepsake</span><h2 id="y-keepsake-h">The front page your pile would print</h2></div>`;
  if (r.letGoAt && r.keepsake) {
    const no = String(r.keepsake.serial).padStart(4, "0");
    return `<section class="section yours-keepsake" aria-labelledby="y-keepsake-h">${head}
  <p class="plain">This is your keepsake: the page printed when you let the pile go.</p>
  <p><a class="btn accent" href="/k/${esc(r.keepsake.id)}">Open your keepsake, No. ${no}</a></p></section>`;
  }
  const s = previewSnapshot(r);
  const kept = s.kept
    .map(
      (k, i) =>
        `<li><span class="kn">${i + 1}</span><div><h3>${link(k.url, k.title)}</h3>${k.reason ? `<p>${esc(k.reason)}</p>` : ""}<div class="km">${juryChip(k.verdict, r.secondOpinion)}${k.domain ? `<span class="dom">${esc(k.domain)}</span>` : ""}</div></div></li>`,
    )
    .join("");
  const how =
    r.mode === "stored"
      ? `When you let the rest go below, the real one is numbered and kept at its own address, and its letter may be written by a model.`
      : `A real one needs the database, which this recap does not have.`;
  return `<section class="section yours-keepsake" aria-labelledby="y-keepsake-h">${head}
  <p class="plain">This is a preview of your keepsake, made from this recap: your top picks and a plain letter. ${how}</p>
  <div class="ed-grid yours-preview">
    <figure class="ed-cover">${coverSvg(s, 0)}</figure>
    <article class="ed-letter" aria-label="The letter, draft"><span class="caps">The letter, draft</span>${letterHtml(previewLetter(s))}</article>
  </div>
  <div class="ed-kept"><h3 class="caps">${s.kept.length === 3 ? "Three" : s.kept.length} you would keep</h3><ol>${kept || `<li class="empty">No picks came back.</li>`}</ol></div>
</section>`;
}

export function renderHowMadeYours(r: YoursState): string {
  const res = r.results as any;
  const hero = res.hero?.rows?.[0] ?? { saved: r.items.length };
  const ledger = (res.ledger?.rows ?? []) as LedgerLine[];
  const topics = (res.topics?.rows ?? r.topics) as any[];
  const jury = (res.jury_agreement?.rows ?? []) as any[];
  const credits = ledger.reduce((t, x) => t + Number(x.credits || 0), 0);
  const tin = ledger.reduce((t, x) => t + Number(x.tokens_in || 0), 0);
  const tout = ledger.reduce((t, x) => t + Number(x.tokens_out || 0), 0);
  const ms = ledger.reduce((t, x) => t + Number(x.ms || 0), 0);
  const failed = ledger.filter((x) => x.ok === false).length;
  const byTask = new Map<string, Set<string>>();
  for (const x of ledger) byTask.set(x.task, (byTask.get(x.task) ?? new Set()).add(x.model));
  const calls = [...byTask].map(([task, models]) => `${esc(task)} by ${[...models].map((m) => `<span class="mono">${esc(m)}</span>`).join(", ")}`).join("; ");
  const stored =
    r.mode === "stored"
      ? `Stored as ${plural(Number(hero.saved) || 0, "row")} in Netlify Database, under an unlisted address. The numbers on this page are SQL over those rows.`
      : r.mode === "recorded"
        ? `This is a recorded run: ten titles from the sample, sorted through the same code earlier and replayed here.`
        : `The database was resting, so nothing was stored; the numbers were worked out on this page.`;
  const steps = [
    `<li>Received <b>${plural(Number(hero.saved) || r.items.length, "link")}</b> from your bookmarks or your paste.</li>`,
    `<li>${stored}</li>`,
    ledger.length
      ? `<li>Sent through Netlify AI Gateway, no API keys: ${calls}. ${plural(topics.length, "topic")} and ${plural(jury.length, "ranked pick")} came back.${failed ? ` ${plural(failed, "call")} failed and ${failed === 1 ? "is" : "are"} counted anyway.` : ""}</li>`
      : `<li>No model calls are on record for this pile.</li>`,
    ledger.length
      ? `<li>Cost: <b>${plural(ledger.length, "call")}</b>, ${tin.toLocaleString("en-US")} tokens in, ${tout.toLocaleString("en-US")} out, <b>${fmtCredits(credits)} credits</b>, ${fmtMs(ms)} of model time. Every call is in the receipt above.</li>`
      : "",
    `<li>The models saw titles and links only; neither read the articles.</li>`,
  ].join("");
  return `<section class="section yours-how" aria-labelledby="y-how-h"><div class="section-head"><span class="kicker">How this was made</span><h2 id="y-how-h">The steps behind your recap</h2></div>
  <p class="plain">This is how your recap was made, step by step, from the receipts stored with it.</p>
  <ol class="how-steps">${steps}</ol></section>`;
}

import "../styles/app.css";
import { wirePdf } from "./pdf.ts";
import { PASTE_QUERIES, type QueryName } from "../queries.ts";
import { esc, word } from "../render/common.ts";
import { pickCard } from "../render/sample.ts";
import { pileTopics, renderYours, type YoursState } from "../render/yours.ts";
import { openHow, openQuery, wireDrawer } from "./drawer.ts";
import { closeRitual, runRitual, wireRitual } from "./ritual.ts";
import { $, copy, postOrGet } from "./util.ts";

wirePdf();

const root = $("#y-root");
const id = decodeURIComponent(location.pathname.split("/")[2] ?? "");
wireDrawer();
wireRitual();

function state(html: string) {
  root.innerHTML = `<main class="wrap"><div class="loading"><div>${html}</div></div></main>`;
}

async function load(): Promise<YoursState | null> {
  const cached = sessionStorage.getItem(`pile:${id}`);
  if (cached) return JSON.parse(cached);
  if (id === "local" || id === "recorded" || !/^[a-z0-9]{12}$/.test(id)) {
    state(`<h1 class="ed-title" style="font-size:2.4rem">Nothing to show here.</h1><p>This recap lived only on the page that made it.</p><p><a class="btn" href="/#strip">Paste a pile</a></p>`);
    return null;
  }
  state(`<p>Reading your pile from the database…</p><div class="sorting">${"<div class='chip'>&nbsp;</div>".repeat(6)}</div>`);
  try {
    const r = await postOrGet(`/api/db/pile/${id}`, undefined, 12000);
    if (r.mode === "stored") {
      const items = r.results.pile.rows;
      return { mode: "stored", libraryId: id, note: null, notes: [], secondOpinion: (r.results.jury_agreement.rows as any[]).some((j) => j.gpt_rank !== null), topics: [], items, results: r.results, letGoAt: r.letGoAt, keepsake: r.keepsake };
    }
    state(
      r.mode === "gone"
        ? `<h1 class="ed-title" style="font-size:2.4rem">This pile is not here.</h1><p>${esc(r.message)}</p><p><a class="btn" href="/#strip">Paste a new one</a></p>`
        : `<h1 class="ed-title" style="font-size:2.4rem">The database is resting.</h1><p>${esc(r.message ?? "")} Your pile is safe; nothing was changed.</p><p><a class="btn" href="/">Back to the sample</a></p>`,
    );
  } catch {
    state(`<h1 class="ed-title" style="font-size:2.4rem">The database did not answer.</h1><p>Your pile is safe. Try again in a minute.</p><p><a class="btn" href="/">Back to the sample</a></p>`);
  }
  return null;
}

const s = await load();
if (s) {
  document.title = `Your pile · The Year I Meant to Read`;
  root.innerHTML = renderYours(s);
  const lib = s.mode === "stored" ? id : null;
  const res = s.results as any;

  document.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-q], [data-open]");
    if (!t) return;
    if (t.dataset.q) openQuery(t.dataset.q as QueryName, res[t.dataset.q], lib);
    if (t.dataset.open === "how")
      openHow({ ledger: res.ledger?.rows ?? [], queries: PASTE_QUERIES.filter((q) => res[q]), onQuery: (q) => openQuery(q, res[q], lib), ledgerTitle: "Every model call behind your pile" });
  });

  // "not this one"
  const jury = (res.jury_agreement?.rows ?? []) as any[];
  const items = (res.pile?.rows ?? s.items) as any[];
  const topics = pileTopics(s);
  const shown = new Set(jury.slice(0, 3).map((j) => j.item_id));
  $("#seven-list")?.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-swap]");
    if (!b) return;
    const next = jury.find((j) => !shown.has(j.item_id));
    if (!next) {
      b.textContent = "no more picks";
      b.disabled = true;
      return;
    }
    shown.delete(b.dataset.swap!);
    shown.add(next.item_id);
    const tmp = document.createElement("div");
    tmp.innerHTML = pickCard(next, { swap: true, secondOpinion: s.secondOpinion, topicName: topics.find((t) => t.slug === items.find((i) => i.id === next.item_id)?.topic)?.name });
    (tmp.firstElementChild as HTMLElement).classList.add("swapped");
    b.closest("li")!.replaceWith(tmp.firstElementChild!);
  });

  // the ritual: a real DELETE
  $("#y-letgo")?.addEventListener("click", () => {
    const keep = [...shown];
    const lines = topics.map((t) => {
      const n = items.filter((i) => i.topic === t.slug && !shown.has(i.id)).length;
      return n ? `<b>${esc(t.name)}:</b> ${word(n)} ${n === 1 ? "thing" : "things"}, never opened. Goodbye.` : "";
    }).filter(Boolean);
    runRitual({
      kicker: "Letting go of your pile",
      lines: lines.length ? lines : ["Everything else. Goodbye."],
      end: async () => {
        const r = await postOrGet(`/api/db/letgo/${id}`, { keep }, 30000);
        if (r.mode !== "done" || !r.keepsakeId) {
          return `<h2>Not this time.</h2><p>${esc(r.message ?? r.error ?? "The database did not answer.")} Nothing was deleted.</p><div class="ritual-actions"><button class="btn" type="button" id="ritual-close">Back to your pile</button></div>`;
        }
        if (r.deleteToken) {
          s.letGoAt = new Date().toISOString();
          s.keepsake = { id: r.keepsakeId, serial: r.serial };
          sessionStorage.setItem(`pile:${id}`, JSON.stringify(s));
        }
        const delUrl = r.deleteToken ? `${location.origin}/k/${r.keepsakeId}/delete#${r.deleteToken}` : null;
        return `<h2>${r.kept?.length === 3 ? "Three" : word(r.kept?.length ?? 0)} left.</h2>
          <ol>${(r.kept ?? []).map((k: any) => `<li>${esc(k.title)}</li>`).join("")}</ol>
          ${r.deleted !== undefined ? `<p class="deleted"><b>${r.deleted} ${r.deleted === 1 ? "row" : "rows"} deleted.</b> This was a real DELETE, in one transaction with your keepsake's number.</p>` : `<p>${esc(r.message ?? "")}</p>`}
          <div class="ritual-actions"><a class="btn accent" href="/k/${esc(r.keepsakeId)}">Open your keepsake${r.serial ? `, No. ${String(r.serial).padStart(4, "0")}` : ""}</a><button class="linkish" type="button" id="ritual-close">Back to your pile</button></div>
          ${delUrl ? `<div class="savelink"><b>Save this link if you may want to remove the page later.</b> It is shown once.<code id="del-url">${esc(delUrl)}</code><button class="btn ghost small" type="button" id="del-copy">Copy the delete link</button> <span class="muted small" id="del-copied" aria-live="polite"></span></div>` : ""}`;
      },
      onEnd: (stage) => {
        stage.querySelector("#ritual-close")?.addEventListener("click", () => {
          closeRitual();
          if (s.letGoAt) root.innerHTML = renderYours(s);
        });
        stage.querySelector("#del-copy")?.addEventListener("click", async () => {
          const ok = await copy(stage.querySelector("#del-url")!.textContent!);
          stage.querySelector("#del-copied")!.textContent = ok ? "Copied." : "Select and copy it by hand.";
        });
      },
    });
  });
}

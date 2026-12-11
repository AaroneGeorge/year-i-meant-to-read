import "../styles/app.css";
import { SAMPLE_QUERIES, type QueryName } from "../queries.ts";
import type { SampleData } from "../shared/sample-types.ts";
import { esc, fmtDay, monthName, nameOf, word } from "../render/common.ts";
import { heroNumbers, monthAggs, pickCard, PILE_FIRST, pileRowsHtml, runColumns, tickerHtml } from "../render/sample.ts";
import { openHow, openQuery, wireDrawer } from "./drawer.ts";
import { wirePaste } from "./paste.ts";
import { runRitual, wireRitual, closeRitual } from "./ritual.ts";
import { $, $$, flip, onceVisible, postOrGet, reduceMotion } from "./util.ts";
import { wireExport } from "./reading-list.ts";

const data: SampleData = JSON.parse(document.getElementById("data")!.textContent!);

wireDrawer();
wireRitual();
const exp = document.querySelector<HTMLElement>("#seven [data-export-root]");
if (exp) wireExport(exp, "#seven-list", { file: "seven.csv", heading: "Seven for the last week of 2026" });
wirePaste({ tenTitles: data.tenTitles, recorded: data.recordedPaste });

/* ---------------------------------------------------------------- query buttons and "how" */
const openQ = (name: QueryName) => openQuery(name, data.results[name], "sample");
document.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-q], [data-open]");
  if (!t) return;
  if (t.dataset.q) openQ(t.dataset.q as QueryName);
  if (t.dataset.open === "how")
    openHow({ ledger: data.results.ledger.rows as any, queries: SAMPLE_QUERIES, onQuery: openQ, ledgerTitle: "Every model call behind the sample" });
});

/* ---------------------------------------------------------------- the recorded run, then live */
const cols = $("#run-cols");
const ticker = $("#run-ticker");
const badge = $("#run-badge");
const diff = $("#run-diff");
const liveBtn = $("#run-live") as HTMLButtonElement;

if (!reduceMotion()) {
  // Play the recorded run once, when it scrolls into view.
  onceVisible(cols, () => {
    cols.innerHTML = runColumns(data, data.proof.recorded.assign, { animate: true });
  });
}

/** Put the recorded run back (columns, ticker, badge), so a refused click after a live one never mixes the two. */
function showRecorded() {
  const r = data.proof.recorded;
  if (badge.classList.contains("live")) {
    flip(cols, () => {
      cols.innerHTML = runColumns(data, r.assign, { animate: false });
    });
  }
  ticker.innerHTML = tickerHtml(r, `recorded ${esc(fmtDay(r.at))} through Netlify AI Gateway, no API keys`);
  badge.textContent = `recorded ${fmtDay(r.at)}`;
  badge.classList.remove("live");
  diff.textContent = `This is the recorded run from ${fmtDay(r.at)}.`;
}

liveBtn.addEventListener("click", async () => {
  liveBtn.disabled = true;
  const label = liveBtn.innerHTML;
  const t0 = performance.now();
  const tick = setInterval(() => {
    liveBtn.innerHTML = `<span class="dot" aria-hidden="true"></span>Sorting live… ${((performance.now() - t0) / 1000).toFixed(1)} s`;
  }, 100);
  try {
    const r = await postOrGet("/api/ai/proof", {}, 25000);
    if (r.mode === "live") {
      flip(cols, () => {
        cols.innerHTML = runColumns(data, r.assign, { animate: false, moved: r.moved });
      });
      ticker.innerHTML = tickerHtml(r, "live, just now, through Netlify AI Gateway");
      badge.textContent = "live";
      badge.classList.add("live");
      const n = r.moved.length;
      diff.innerHTML =
        n === 0
          ? `Same columns as the recording, with new tokens and a new time: the model agreed with itself.`
          : `This time the model moved <b>${word(n)} ${n === 1 ? "title" : "titles"}</b>, highlighted. It is a live call, not a replay.`;
    } else {
      // Whatever the reason (budget, visitor limit, a model hiccup), the page only says what it is showing.
      showRecorded();
    }
  } catch {
    showRecorded();
  } finally {
    clearInterval(tick);
    liveBtn.disabled = false;
    liveBtn.innerHTML = label;
  }
});

/* ---------------------------------------------------------------- map tooltip */
const tip = $("#map-tip");
const wrap = $("#map-wrap");
const showTip = (el: Element) => {
  const [head, body] = (el.getAttribute("data-tip") ?? "").split("|");
  tip.innerHTML = `<b>${esc(head)}</b><br>${esc(body)}`;
  const r = el.getBoundingClientRect();
  const w = wrap.getBoundingClientRect();
  const left = Math.min(Math.max(0, r.left - w.left + r.width / 2 - 90), w.width - 190);
  tip.style.left = `${left}px`;
  tip.style.top = `${r.top - w.top - 58}px`;
  tip.classList.add("show");
};
wrap.addEventListener("mouseover", (e) => {
  const el = (e.target as Element).closest("[data-tip]");
  if (el) showTip(el);
});
wrap.addEventListener("focusin", (e) => {
  const el = (e.target as Element).closest("[data-tip]");
  if (el) showTip(el);
});
wrap.addEventListener("mouseleave", () => tip.classList.remove("show"));
wrap.addEventListener("focusout", () => tip.classList.remove("show"));

/* ---------------------------------------------------------------- the seven: "not this one" */
const jury = data.results.jury_agreement.rows as any[];
const pileRows = data.results.pile.rows as any[];
const topicOf = new Map(pileRows.map((p) => [p.id, p.topic]));
const shown = new Set(jury.slice(0, 7).map((j) => j.item_id));
const sevenList = $("#seven-list");
sevenList.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-swap]");
  if (!b) return;
  const next = jury.find((j) => !shown.has(j.item_id));
  const li = b.closest("li")!;
  if (!next) {
    b.textContent = "no more picks";
    b.disabled = true;
    return;
  }
  shown.delete(b.dataset.swap!);
  shown.add(next.item_id);
  const tmp = document.createElement("div");
  tmp.innerHTML = pickCard(next, { swap: true, topicName: nameOf(data.topics, topicOf.get(next.item_id)) });
  const nli = tmp.firstElementChild as HTMLElement;
  nli.classList.add("swapped");
  li.replaceWith(nli);
});

/* ---------------------------------------------------------------- the pile: filters */
const fMonth = $("#f-month") as HTMLSelectElement;
const fTopic = $("#f-topic") as HTMLSelectElement;
let fState = "";
let showAll = false;
const list = $("#pile-list");
const more = $("#pile-more") as HTMLButtonElement;
const countEl = $("#pile-count");
function renderPile() {
  const rows = pileRows.filter(
    (p) => (fMonth.value === "" || Number(p.month?.slice(5, 7)) - 1 === Number(fMonth.value)) && (!fTopic.value || p.topic === fTopic.value) && (!fState || p.state === fState),
  );
  const filtered = fMonth.value !== "" || fTopic.value || fState;
  const visible = showAll || filtered ? rows : rows.slice(0, PILE_FIRST);
  list.innerHTML = visible.length ? pileRowsHtml(visible, data.topics) : `<li class="empty">Nothing here: this filter is empty.</li>`;
  countEl.textContent = `${rows.length} ${rows.length === 1 ? "item" : "items"}`;
  more.parentElement!.hidden = showAll || Boolean(filtered) || rows.length <= PILE_FIRST;
}
fMonth.addEventListener("change", renderPile);
fTopic.addEventListener("change", renderPile);
$$("[data-state]").forEach((b) =>
  b.addEventListener("click", () => {
    fState = b.dataset.state ?? "";
    $$("[data-state]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    renderPile();
  }),
);
more.addEventListener("click", () => {
  showAll = true;
  renderPile();
});

/* ---------------------------------------------------------------- sticky bar, after the map */
const bar = $("#letgo-bar");
const map = $("#map");
const ritualOpen = () => $("#ritual").classList.contains("show");
let ticking = false;
const onScroll = () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    const past = map.getBoundingClientRect().bottom < window.innerHeight * 0.6;
    const nearEnd = document.documentElement.scrollHeight - (window.scrollY + window.innerHeight) < 160;
    bar.classList.toggle("show", past && !nearEnd && !ritualOpen());
    ticking = false;
  });
};
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();

/* ---------------------------------------------------------------- the ritual (sample: nothing is deleted) */
$("#letgo-open").addEventListener("click", () => {
  const h = heroNumbers(data);
  const aggs = monthAggs(data);
  const lines = aggs
    .filter((a) => a.saved > 0)
    .map((a) => {
      const top = [...a.segs].filter((s) => s.slug !== "other").sort((x, y) => y.saved - x.saved)[0];
      const line = data.monthLines.find((m) => m.month === a.month);
      const opened = a.opened === 0 ? "You opened none." : `You opened ${word(a.opened)}.`;
      return `<b>${monthName(a.month)}:</b> ${a.saved} things${top ? ` about ${esc(top.name.toLowerCase())}` : ""}. ${opened} ${esc(line?.goodbye ?? "Goodbye.")}`;
    });
  const seven = [...shown].map((id) => jury.find((j) => j.item_id === id)).filter(Boolean);
  bar.classList.remove("show");
  runRitual({
    kicker: "Letting go of 2026",
    lines,
    end: () => `<h2>Seven left.</h2>
      <ol>${seven.map((j) => `<li>${esc(j.title)}</li>`).join("")}</ol>
      <p class="notice">Nothing was deleted: this is the sample. The other ${h.unread - 7} stayed in the database. Paste your own pile to delete something real.</p>
      <div class="ritual-actions"><a class="btn accent" href="/k/sample">Open the keepsake</a><button class="btn ghost" type="button" id="ritual-paste">Paste your own pile</button><button class="linkish" type="button" id="ritual-close">Back to the year</button></div>`,
    onEnd: (stage) => {
      stage.querySelector("#ritual-close")?.addEventListener("click", closeRitual);
      stage.querySelector("#ritual-paste")?.addEventListener("click", () => {
        closeRitual();
        $("#strip").classList.add("open");
        window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
        setTimeout(() => ($("#paste-text") as HTMLElement).focus(), 400);
      });
    },
  });
});


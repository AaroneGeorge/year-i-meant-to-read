import { QUERIES, type QueryName, type QueryResult } from "../queries.ts";
import { esc, fmtCredits, fmtMs, fmtWhen, highlightSql } from "../render/common.ts";
import { $, postOrGet, reduceMotion } from "./util.ts";

const drawer = () => $("#drawer");
let lastFocus: HTMLElement | null = null;

export function openDrawer(kicker: string, title: string, bodyHtml: string) {
  lastFocus = document.activeElement as HTMLElement | null;
  $("#drawer-kicker").textContent = kicker;
  $("#drawer-title").textContent = title;
  $("#drawer-body").innerHTML = bodyHtml;
  $("#drawer-body").scrollTop = 0;
  drawer().classList.add("show");
  drawer().setAttribute("aria-hidden", "false");
  $("#scrim").classList.add("show");
  document.documentElement.style.overflow = "hidden";
  requestAnimationFrame(() => ($("#drawer-close") as HTMLElement).focus());
}

export function closeDrawer() {
  if (!drawer().classList.contains("show")) return;
  drawer().classList.remove("show");
  drawer().setAttribute("aria-hidden", "true");
  $("#scrim").classList.remove("show");
  document.documentElement.style.overflow = "";
  lastFocus?.focus?.();
}

export function wireDrawer() {
  $("#drawer-close").addEventListener("click", closeDrawer);
  $("#scrim").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
  });
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return '<span class="muted">null</span>';
  if (typeof v === "object") return esc(JSON.stringify(v));
  return esc(String(v));
}

export function rowsTable(rows: Record<string, unknown>[], limit = 14): string {
  if (!rows.length) return `<p class="muted small">No rows.</p>`;
  const cols = Object.keys(rows[0]);
  const body = rows
    .slice(0, limit)
    .map((r) => `<tr>${cols.map((c) => `<td class="${typeof r[c] === "number" ? "n" : ""}" title="${cell(r[c])}">${cell(r[c])}</td>`).join("")}</tr>`)
    .join("");
  return `<div class="table-scroll"><table class="rows"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>${
    rows.length > limit ? `<p class="muted small">…and ${rows.length - limit} more rows.</p>` : ""
  }`;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The query drawer: stored result first, then "Run it live". `lib` is "sample" or a pasted pile id; null = no live run. */
export function openQuery(name: QueryName, stored: QueryResult | undefined, lib: string | null) {
  const def = QUERIES[name];
  const storedMeta = stored
    ? (stored as any).stateless
      ? `<span>computed in the function (the database was resting)</span>`
      : (stored as any).build
        ? `<span>stored result, computed when the page was built from the same migrations and SQL</span><span><span class="mono">${stored.rows.length}</span> ${stored.rows.length === 1 ? "row" : "rows"}</span>`
        : `<span>stored result, <span class="mono">${esc(fmtWhen(stored.ranAt))}</span></span><span><span class="mono">${stored.rows.length}</span> ${stored.rows.length === 1 ? "row" : "rows"}</span><span><span class="mono">${fmtMs(stored.ms)}</span></span>`
    : "";
  const live =
    lib && def.live && !(stored as any)?.stateless
      ? `<div class="live-box"><p>Run the same SQL against Netlify Database now. If it has been idle, the first call wakes it up.</p>
      <button class="btn small" type="button" id="q-live">Run it live</button> <span class="timer" id="q-timer" aria-live="polite"></span>
      <div class="live-out" id="q-out" aria-live="polite"></div></div>`
      : "";
  openDrawer(
    `Query · ${name}`,
    def.title,
    `<h3>The SQL</h3><pre class="sql"><code>${highlightSql(def.sql)}</code></pre>
    <p class="muted small" style="margin-top:8px">$1 is this pile's id: <span class="mono">${esc(lib ?? "this pile")}</span>. Shown on the page as: ${esc(def.shownAs.toLowerCase())}.</p>
    <h3>The result</h3><div class="result-meta">${storedMeta}</div>${stored ? rowsTable(stored.rows as any) : ""}${live}`,
  );
  const btn = document.getElementById("q-live") as HTMLButtonElement | null;
  if (!btn || !lib) return;
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    const out = $("#q-out");
    const timer = $("#q-timer");
    out.innerHTML = "";
    const t0 = performance.now();
    const tick = setInterval(() => {
      timer.textContent = `running… ${((performance.now() - t0) / 1000).toFixed(1)} s (the database may be waking)`;
    }, 100);
    try {
      const r = await postOrGet(`/api/db/query/${encodeURIComponent(lib)}/${name}`, undefined, 8000);
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      if (r?.mode === "live") {
        const diff = stored && !same(stored.rows, r.rows);
        out.innerHTML = `<p><b>Live, just now.</b> The query took <span class="mono">${fmtMs(r.ms)}</span> in the database; the round trip took ${secs} s${
          r.wokeDb ? ", including waking the database" : ""
        }. Ran at <span class="mono">${esc(fmtWhen(r.ranAt))}</span>.</p>${
          diff ? `<p class="diffline">The live answer differs from the stored one. Both are shown.</p>${rowsTable(r.rows)}` : `<p class="muted">Same answer as the stored result.</p>`
        }`;
      } else {
        out.innerHTML = `<p>${esc(r?.message ?? "The database did not answer.")} The stored result above stays.</p>`;
      }
    } catch (e) {
      const timedOut = (e as Error).name === "AbortError";
      out.innerHTML = `<p>${timedOut ? "No answer within 8 seconds." : "The live run did not come back."} The stored result above stays.</p>`;
    } finally {
      clearInterval(tick);
      timer.textContent = "";
      btn.disabled = false;
      btn.textContent = "Run it again";
    }
  });
}

export interface HowData {
  ledger: Array<{ task: string; provider: string; model: string; tokens_in: number; tokens_out: number; credits: number; ms: number }>;
  queries: QueryName[];
  onQuery: (name: QueryName) => void;
  ledgerTitle: string;
}

const TASKS: Array<[string, string, string]> = [
  ["Name topics and sort every title", "claude-haiku-5-5", "Fast and cheap: sorting 250 titles costs a small fraction of one credit."],
  ["Pick what is worth the last week", "claude-haiku-5-5", "Ranks the unread pile from titles and the saving pattern."],
  ["Second opinion on the picks", "gpt-5.4-nano", "A different provider is a cheap check on the first. Where they agree, the chip says so."],
  ["What you learned, with citations", "claude-sonnet-5-5", "The one task that needs judgment. It ran once, on the sample; ideas without a highlight are dropped."],
  ["Month captions and goodbyes", "claude-haiku-5-5", "Words only. Every number beside them is printed from SQL."],
  ["The letter to January", "claude-haiku-5-5", "Written from the SQL numbers and nothing else."],
  ["The letter, deadpan (sample edition)", "gpt-5.4-nano", "The same letter retold by a second provider. A check refuses any number the letter does not already state."],
  ["The letter, bedtime (sample edition)", "gemini-3.1-flash-lite", "A third provider, same rule. Every take is in the ledger, including the ones not used."],
];

export function openHow(h: HowData) {
  const total = h.ledger.reduce((s, r) => s + Number(r.credits), 0);
  openDrawer(
    "How this was made",
    "Two Netlify primitives, doing different jobs",
    `<div class="prose">
    <p><b>Netlify Database</b> holds the pile (libraries, items, topics, picks, highlights, ideas and the sources they cite, keepsakes, and a ledger of every model call). The figures come from named SQL queries; open one from any number with a dotted underline, read it, and run it live.</p>
    <p><b>Netlify AI Gateway</b> runs the models with no API keys in the code: Anthropic, OpenAI and Google through their own SDKs, one model per task, each call recorded with its tokens, credits and time.</p>
    <p><b>Netlify Blobs</b> holds a small budget gate, so live runs cannot drain the free plan's credits: the database is only woken when a run is allowed. When the day's budget is spent you see the recorded run, labelled as recorded.</p>
    <p>The schema and the sample were applied as migrations before the production deploy. The sample page is static HTML built from the same migrations and SQL, so it loads without waking anything; after the deploy, each stored result was run again live against the production database and matched.</p></div>
    <h3>One model per task</h3>
    <table class="how-table"><thead><tr><th>Task</th><th>Model</th><th>Why</th></tr></thead><tbody>${TASKS.map(
      ([t, m, w]) => `<tr><td>${esc(t)}</td><td class="mono">${esc(m)}</td><td>${esc(w)}</td></tr>`,
    ).join("")}</tbody></table>
    <h3>${esc(h.ledgerTitle)}</h3>
    <div class="table-scroll"><table class="ledger"><thead><tr><th>Task</th><th>Model</th><th class="n">In</th><th class="n">Out</th><th class="n">Credits</th><th class="n">Time</th></tr></thead><tbody>${h.ledger
      .map(
        (r) =>
          `<tr><td>${esc(r.task)}</td><td>${esc(r.model)}</td><td class="n">${r.tokens_in}</td><td class="n">${r.tokens_out}</td><td class="n">${fmtCredits(Number(r.credits))}</td><td class="n">${fmtMs(r.ms)}</td></tr>`,
      )
      .join("")}</tbody><tfoot><tr><td colspan="4">${h.ledger.length} calls</td><td class="n">${fmtCredits(total)}</td><td></td></tr></tfoot></table></div>
    <p class="muted small">180 credits = $1 of model usage on Netlify.</p>
    <h3>Every query</h3>
    <ul class="qlist">${h.queries.map((q) => `<li><button type="button" data-howq="${q}"><span>${esc(QUERIES[q].title)}</span><span class="mono">${q}</span></button></li>`).join("")}</ul>`,
  );
  $("#drawer-body").querySelectorAll<HTMLButtonElement>("[data-howq]").forEach((b) =>
    b.addEventListener("click", () => h.onQuery(b.dataset.howq as QueryName)),
  );
}

export { reduceMotion };

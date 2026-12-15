import "../styles/app.css";
import { wirePdf } from "./pdf.ts";
import { openHow, wireDrawer } from "./drawer.ts";
import { $, copy, postOrGet } from "./util.ts";
import { wireExport } from "./reading-list.ts";

wirePdf();

if (document.getElementById("drawer")) wireDrawer();

const exp = document.querySelector<HTMLElement>(".ed-kept [data-export-root]");
if (exp) wireExport(exp, ".ed-kept ol", { file: exp.dataset.file ?? "kept.csv", heading: "Still worth reading, from The Year I Meant to Read" });

// The sample's letter in three voices: one shows at a time.
const voices = document.querySelector<HTMLElement>(".voices");
voices?.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-voice]");
  if (!b) return;
  for (const x of voices.querySelectorAll<HTMLButtonElement>("[data-voice]")) x.setAttribute("aria-pressed", String(x === b));
  for (const body of document.querySelectorAll<HTMLElement>("[data-voice-body]")) body.hidden = body.dataset.voiceBody !== b.dataset.voice;
});

document.getElementById("share")?.addEventListener("click", async () => {
  const out = $("#share-out");
  const url = location.href.split("#")[0];
  if (navigator.share) {
    try {
      await navigator.share({ title: document.title, url });
      return;
    } catch {
      /* fall through to copy */
    }
  }
  out.textContent = (await copy(url)) ? "Link copied." : url;
});

const del = document.getElementById("del");
if (del) {
  const id = del.dataset.id!;
  const token = location.hash.slice(1);
  const out = $("#del-out");
  const go = $("#del-go") as HTMLButtonElement;
  if (!token) {
    go.disabled = true;
    out.textContent = "This link is missing its key. Use the full delete link you saved.";
  }
  go.addEventListener("click", async () => {
    go.disabled = true;
    out.textContent = "Deleting…";
    try {
      const r = await postOrGet(`/api/db/keepsake/${id}/delete`, { token }, 12000);
      if (r.mode === "deleted") {
        history.replaceState(null, "", location.pathname);
        del.innerHTML = `<h2>Deleted.</h2><p>Edition No. ${String(r.serial).padStart(4, "0")} is gone, with the pile it came from. Only its number stays, marked deleted.</p><p><a class="btn" href="/">Back to the start</a></p>`;
      } else {
        out.textContent = r.error ?? r.message ?? "That did not work.";
        go.disabled = false;
      }
    } catch {
      out.textContent = "The database did not answer. Try again in a minute.";
      go.disabled = false;
    }
  });
}

document.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-open='how']");
  if (t && document.getElementById("drawer")) {
    const data = document.getElementById("data");
    const ledger = data ? JSON.parse(data.textContent!).ledger ?? [] : [];
    openHow({ ledger, queries: [], onQuery: () => {}, ledgerTitle: "Every model call behind this edition" });
  }
});

// The progress dash follows the scroll, then stops at the share of the pile that was opened, and says so.
const dash = document.querySelector<HTMLElement>(".dash");
if (dash) {
  const share = parseFloat(dash.style.getPropertyValue("--share")) || 0;
  let queued = false;
  let sayTimer: ReturnType<typeof setTimeout> | undefined;
  const update = () => {
    queued = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    const p = max > 0 ? (100 * scrollY) / max : 0;
    dash.style.setProperty("--p", `${p.toFixed(2)}%`);
    const stuck = p >= share && scrollY > 40;
    // Say so for a moment each time the line stops, then get out of the way of the page.
    if (stuck && !dash.classList.contains("stuck")) {
      dash.classList.add("say");
      clearTimeout(sayTimer);
      sayTimer = setTimeout(() => dash.classList.remove("say"), 3500);
    }
    dash.classList.toggle("stuck", stuck);
  };
  addEventListener("scroll", () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(update);
    }
  }, { passive: true });
  update();
}

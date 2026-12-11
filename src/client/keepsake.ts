import "../styles/app.css";
import { openHow, wireDrawer } from "./drawer.ts";
import { $, copy, postOrGet } from "./util.ts";

if (document.getElementById("drawer")) wireDrawer();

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

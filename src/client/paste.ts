import { looksLikeBookmarkFile, pickBookmarks, pickSummary } from "../shared/bookmarks.ts";
import { PASTE_MIN, parsePaste } from "../shared/parse.ts";
import type { PasteResponse } from "../shared/sample-types.ts";
import { $, postOrGet } from "./util.ts";

/** Wire a paste form. On success the result is kept in sessionStorage and the visitor lands on /y/<id>. */
export function wirePaste(opts: { tenTitles?: string; recorded?: PasteResponse }) {
  const form = document.getElementById("paste-form") as HTMLFormElement | null;
  if (!form) return;
  const ta = $("#paste-text") as HTMLTextAreaElement;
  const count = $("#paste-count");
  const err = $("#paste-error");
  const go = $("#paste-go") as HTMLButtonElement;

  const update = () => {
    const r = parsePaste(ta.value);
    const n = r.items.length;
    count.textContent = ta.value.trim() ? `${n} ${n === 1 ? "line" : "lines"}${n > 40 ? " (40 at most)" : ""}` : "";
  };
  ta.addEventListener("input", () => {
    update();
    err.hidden = true;
  });

  document.getElementById("paste-ten")?.addEventListener("click", () => {
    if (!opts.tenTitles) return;
    ta.value = opts.tenTitles;
    update();
    form.requestSubmit();
  });

  // Upload your bookmarks: read the export here, keep the 40 most recent links, and send them as a paste.
  const drop = document.getElementById("drop");
  const file = document.getElementById("bm-file") as HTMLInputElement | null;
  const status = document.getElementById("bm-status");
  const say = (text: string, bad = false) => {
    if (!status) return;
    status.textContent = text;
    status.classList.toggle("bad", bad);
  };
  const useFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 30 * 1024 * 1024) return say("That file is too big for a bookmarks export. Export bookmarks as HTML and try again.", true);
    let text = "";
    try {
      text = await f.text();
    } catch {
      return say("Could not read that file. Try exporting it again.", true);
    }
    if (!looksLikeBookmarkFile(text)) return say("That does not look like a bookmarks export. Export bookmarks as HTML (see above) and drop that file.", true);
    const pick = pickBookmarks(text);
    if (pick.lines.length < PASTE_MIN) return say(`That file has ${pick.lines.length} web link${pick.lines.length === 1 ? "" : "s"}; at least ${PASTE_MIN} are needed.`, true);
    say(`${pickSummary(pick)} Two models are reading them now.`);
    ta.value = pick.lines.join("\n");
    update();
    err.hidden = true;
    document.getElementById("strip")?.classList.add("open");
    form.requestSubmit();
  };
  file?.addEventListener("change", () => {
    void useFile(file.files?.[0]);
    file.value = "";
  });
  if (drop) {
    drop.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("over");
    });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      void useFile(e.dataTransfer?.files?.[0]);
    });
  }

  document.getElementById("try-yours")?.addEventListener("click", () => {
    $("#strip").classList.add("open");
    ta.focus();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const parsed = parsePaste(ta.value);
    if (parsed.errors.length) {
      err.textContent = parsed.errors[0];
      err.hidden = false;
      ta.focus();
      return;
    }
    go.disabled = true;
    const label = go.textContent;
    const t0 = performance.now();
    const tick = setInterval(() => {
      go.textContent = `Two models are reading… ${((performance.now() - t0) / 1000).toFixed(1)} s`;
    }, 100);
    try {
      const r = await postOrGet("/api/ai/paste", { text: ta.value }, 40000);
      if (r.error) {
        err.textContent = r.error;
        err.hidden = false;
        return;
      }
      if (r.mode === "recorded") {
        if (!opts.recorded) throw new Error(r.message);
        sessionStorage.setItem("pile:recorded", JSON.stringify({ ...opts.recorded, message: r.message }));
        location.href = "/y/recorded";
        return;
      }
      const key = r.libraryId ?? "local";
      sessionStorage.setItem(`pile:${key}`, JSON.stringify(r));
      location.href = `/y/${key}`;
    } catch (e2) {
      err.textContent = (e2 as Error).name === "AbortError" ? "That took too long. Nothing was saved. Try again." : "The sort did not come back. Nothing was saved. Try again.";
      err.hidden = false;
    } finally {
      clearInterval(tick);
      go.disabled = false;
      go.textContent = label;
    }
  });
  update();
}

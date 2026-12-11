import { parsePaste } from "../shared/parse.ts";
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

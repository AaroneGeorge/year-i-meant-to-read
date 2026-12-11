import { esc } from "../shared/escape.ts";
import { $, reduceMotion, sleep } from "./util.ts";

let skip = false;
let open = false;

export function wireRitual() {
  $("#ritual-skip").addEventListener("click", () => {
    skip = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open) closeRitual();
  });
}

export function closeRitual() {
  open = false;
  $("#ritual").classList.remove("show");
  $("#ritual").setAttribute("aria-hidden", "true");
  document.documentElement.style.overflow = "";
}

/**
 * The fold: each line appears, then they fold away one at a time (about six seconds). "Skip" is on screen from the
 * first frame. With reduced motion the lines simply appear as a list. Then `end()` provides the last screen; it may
 * be async (the real DELETE runs while the lines fold).
 */
export async function runRitual(opts: { kicker: string; lines: string[]; end: () => Promise<string> | string; onEnd?: (stage: HTMLElement) => void }) {
  skip = false;
  open = true;
  const r = $("#ritual");
  const stage = $("#ritual-stage");
  $("#ritual-kicker").textContent = opts.kicker;
  ($("#ritual-skip") as HTMLButtonElement).hidden = false;
  stage.innerHTML = `<ol class="fold-list" id="fold">${opts.lines.map((l) => `<li>${l}</li>`).join("")}</ol>`;
  r.classList.add("show");
  r.setAttribute("aria-hidden", "false");
  document.documentElement.style.overflow = "hidden";
  ($("#ritual-skip") as HTMLElement).focus();
  const endPromise = Promise.resolve().then(opts.end);

  if (!reduceMotion()) {
    const lis = [...stage.querySelectorAll("li")];
    lis.forEach((li, i) => ((li as HTMLElement).style.animation = `fadein .45s cubic-bezier(.2,.7,.2,1) ${i * 0.05}s both`));
    await waitOrSkip(900);
    for (const li of lis) {
      if (skip) break;
      li.classList.add("folding");
      await waitOrSkip(Math.max(260, 4600 / lis.length));
    }
    if (!skip) await waitOrSkip(500);
  } else {
    await waitOrSkip(1800);
  }
  const html = await endPromise.catch((e) => `<div class="ritual-end"><h2>Not this time.</h2><p>${esc(String(e?.message ?? e))}</p></div>`);
  ($("#ritual-skip") as HTMLButtonElement).hidden = true;
  stage.innerHTML = `<div class="ritual-end fade-in">${html}</div>`;
  opts.onEnd?.(stage);
  const first = stage.querySelector<HTMLElement>("a, button");
  first?.focus();
}

async function waitOrSkip(ms: number) {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    if (skip) return;
    await sleep(40);
  }
}

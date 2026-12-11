export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll(sel)] as T[];

export const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch JSON with a timeout; POST when a body is given. Non-2xx JSON bodies are returned, not thrown. */
export async function postOrGet(url: string, body?: unknown, timeoutMs = 25000): Promise<any> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ac.signal,
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (res.status === 429) return { mode: "resting", error: "Too many requests in a minute. Wait a moment and try again.", message: "Too many requests in a minute. Wait a moment and try again." };
    if (!data) throw new Error(`HTTP ${res.status}`);
    return { ...data, _status: res.status };
  } finally {
    clearTimeout(t);
  }
}

/** Animate elements from their old positions to their new ones (FLIP). */
export function flip(container: HTMLElement, mutate: () => void) {
  const before = new Map<string, DOMRect>();
  container.querySelectorAll<HTMLElement>("[data-id]").forEach((el) => before.set(el.dataset.id!, el.getBoundingClientRect()));
  mutate();
  if (reduceMotion()) return;
  container.querySelectorAll<HTMLElement>("[data-id]").forEach((el) => {
    const b = before.get(el.dataset.id!);
    if (!b) return;
    const a = el.getBoundingClientRect();
    const dx = b.left - a.left;
    const dy = b.top - a.top;
    if (!dx && !dy) return;
    el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 650, easing: "cubic-bezier(.2,.7,.2,1)" });
  });
}

export function onceVisible(el: Element, fn: () => void, threshold = 0.35) {
  if (!("IntersectionObserver" in window)) return fn();
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        fn();
      }
    },
    { threshold },
  );
  io.observe(el);
}

export function copy(text: string): Promise<boolean> {
  return navigator.clipboard?.writeText(text).then(
    () => true,
    () => false,
  ) ?? Promise.resolve(false);
}

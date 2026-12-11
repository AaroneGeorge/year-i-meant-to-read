const MAP: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escape text for HTML text and attribute positions. Every model or user string goes through this. */
export function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => MAP[c]);
}

/** Only http(s) links are ever rendered as hrefs. */
export function safeHref(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

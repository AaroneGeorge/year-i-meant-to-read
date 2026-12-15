// A browser bookmarks export (the Netscape bookmark file every browser writes: Chrome, Firefox, Safari, Edge) turned
// into paste lines. Runs in the browser, so the file never leaves the machine; only the lines are sent. A small tag
// scanner rather than DOMParser, so the same code is unit-tested in Node.

import { PASTE_MAX } from "./parse.ts";

export interface BookmarkPick {
  /** "Title https://link" lines, ready for the paste box. */
  lines: string[];
  /** Usable bookmarks in the file: http(s), duplicates removed. */
  total: number;
  /** True when at least one bookmark carried ADD_DATE, so "most recent" is real. */
  dated: boolean;
  skippedNonHttp: number;
  duplicates: number;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? "") : null;
}

/** Same link, written differently: http or https, no #fragment, no trailing slash, host lower-case. */
function linkKey(u: URL): string {
  return `${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
}

export function looksLikeBookmarkFile(text: string): boolean {
  return /<!DOCTYPE\s+NETSCAPE-Bookmark-file/i.test(text) || /<a\s[^>]*href\s*=/i.test(text);
}

export function pickBookmarks(html: string, max = PASTE_MAX): BookmarkPick {
  const found: Array<{ title: string; url: string; added: number; order: number }> = [];
  const seen = new Set<string>();
  let skippedNonHttp = 0;
  let duplicates = 0;
  let dated = false;
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  for (let m: RegExpExecArray | null, order = 0; (m = re.exec(html)); order++) {
    const href = attr(m[1], "href");
    let u: URL;
    try {
      u = new URL(String(href ?? "").trim());
    } catch {
      skippedNonHttp++;
      continue;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      skippedNonHttp++;
      continue;
    }
    const key = linkKey(u);
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    const raw = attr(m[1], "add_date");
    const added = raw && /^\d+$/.test(raw) ? Number(raw) : 0;
    if (added) dated = true;
    const title = decodeEntities(m[2].replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
    found.push({ title, url: u.href, added, order });
  }
  // Most recent first; undated ones keep their order in the file, after the dated ones.
  const chosen = [...found].sort((a, b) => b.added - a.added || a.order - b.order).slice(0, max);
  return {
    lines: chosen.map((b) => (b.title && b.title !== b.url ? `${b.title.slice(0, 180)} ${b.url}` : b.url)),
    total: found.length,
    dated,
    skippedNonHttp,
    duplicates,
  };
}

/** What the page says about the choice. */
export function pickSummary(p: BookmarkPick): string {
  if (p.total <= p.lines.length) return `Using all ${p.lines.length} of your bookmarks.`;
  return p.dated ? `Using your ${p.lines.length} most recent of ${p.total} bookmarks.` : `Using the first ${p.lines.length} of ${p.total} bookmarks (your file has no dates).`;
}

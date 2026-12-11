// Turns a pasted block of text into pile items. Runs in the browser (live count under the box) and on the server
// (the only place that decides). Never fetches anything.

export const PASTE_MIN = 5;
export const PASTE_MAX = 40;
export const TITLE_MAX = 200;
export const URL_MAX = 500;

export interface PastedItem {
  title: string;
  url: string | null;
  domain: string | null;
}

export interface ParseResult {
  items: PastedItem[];
  /** Blocking problems; the paste is refused while any exist. */
  errors: string[];
  /** Things we fixed quietly, shown in small print. */
  notes: string[];
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/i;
const BARE_DOMAIN_RE = /^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[^\s]*)?$/i;
const LIST_MARKER = /^\s*(?:(?:[-*•>]+|\d{1,3}[.)])\s+)?(?:\[[ x]\]\s+)?/i;
const EDGE_SEPARATORS = /^[\s\-–—|:·•]+|[\s\-–—|:·•(]+$/g;

function cleanTitle(s: string): string {
  return s.replace(/\s+/g, " ").replace(LIST_MARKER, "").replace(EDGE_SEPARATORS, "").replace(/\(\s*\)$/, "").trim();
}

export function domainOf(url: string): string | null {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** A readable title from a URL when the line had no words of its own. */
export function titleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const segs = u.pathname.split("/").filter(Boolean);
    for (let i = segs.length - 1; i >= 0; i--) {
      let s = segs[i];
      try {
        s = decodeURIComponent(s);
      } catch {
        /* keep raw */
      }
      s = s.replace(/\.(html?|php|aspx?|md|pdf)$/i, "").replace(/[-_+]+/g, " ").trim();
      if (/[a-z]{3,}/i.test(s) && !/^[0-9a-f]{8,}$/i.test(s.replace(/\s/g, ""))) {
        return s.charAt(0).toUpperCase() + s.slice(1);
      }
    }
    return u.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function trimUrl(u: string): string {
  return u.replace(/[),.;:!?\]]+$/, "");
}

export function parseLine(raw: string): PastedItem | null {
  const line = raw.trim();
  if (!line) return null;
  let url: string | null = null;
  let rest = line;
  const m = line.match(URL_RE);
  if (m) {
    url = trimUrl(m[0]);
    rest = (line.slice(0, m.index) + " " + line.slice((m.index ?? 0) + m[0].length)).trim();
  } else if (BARE_DOMAIN_RE.test(line)) {
    url = "https://" + line;
    rest = "";
  }
  if (url && url.length > URL_MAX) url = null;
  if (url && !domainOf(url)) url = null;
  let title = cleanTitle(rest);
  if (!title && url) title = titleFromUrl(url);
  if (!title) return null;
  if (title.length > TITLE_MAX) title = title.slice(0, TITLE_MAX - 1).trimEnd() + "…";
  return { title, url, domain: url ? domainOf(url) : null };
}

export function parsePaste(text: string): ParseResult {
  const errors: string[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  const items: PastedItem[] = [];
  let dupes = 0;
  let longUrls = 0;
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const m = raw.match(URL_RE);
    if (m && trimUrl(m[0]).length > URL_MAX) longUrls++;
    const it = parseLine(raw);
    if (!it) continue;
    const key = (it.url ?? it.title).toLowerCase();
    if (seen.has(key)) {
      dupes++;
      continue;
    }
    seen.add(key);
    items.push(it);
  }
  if (dupes) notes.push(`${dupes} duplicate line${dupes === 1 ? "" : "s"} skipped.`);
  if (longUrls) notes.push(`${longUrls} link${longUrls === 1 ? " was" : "s were"} too long to keep; the words stayed.`);
  if (items.length < PASTE_MIN) {
    errors.push(
      items.length === 0
        ? `Paste at least ${PASTE_MIN} things you saved, one per line.`
        : `That is ${items.length}. Paste at least ${PASTE_MIN}, one per line.`,
    );
  }
  if (items.length > PASTE_MAX) {
    errors.push(`That is ${items.length}. The limit is ${PASTE_MAX} for now; trim the list and try again.`);
  }
  return { items, errors, notes };
}

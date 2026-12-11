// The kept list as something to take away: a CSV file, or a Markdown reading list on the clipboard. Read from the
// list as it is on the page, so a swapped pick on the sample is exported as swapped.
import { copy } from "./util.ts";

export interface ListItem {
  title: string;
  url: string | null;
  domain: string | null;
  why: string | null;
}

export function itemsFrom(list: HTMLElement): ListItem[] {
  return [...list.querySelectorAll<HTMLElement>(":scope > li")].map((li) => {
    const h = li.querySelector("h3");
    const a = h?.querySelector<HTMLAnchorElement>("a[href]");
    return {
      title: (h?.textContent ?? "").trim(),
      url: a?.href ?? null,
      domain: li.querySelector(".dom")?.textContent?.trim() || null,
      why: li.querySelector("p")?.textContent?.trim() || null,
    };
  });
}

const cell = (v: string | number | null) => {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(items: ListItem[]): string {
  const rows = [["rank", "title", "url", "domain", "why"], ...items.map((it, i) => [i + 1, it.title, it.url, it.domain, it.why])];
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

const mdEsc = (s: string) => s.replace(/([\\`*_[\]<>])/g, "\\$1");

export function toMarkdown(items: ListItem[], heading: string): string {
  const lines = items.map((it, i) => {
    const t = it.url ? `[${mdEsc(it.title)}](${it.url.replace(/[()\s]/g, (c) => ({ "(": "%28", ")": "%29" })[c] ?? "%20")})` : mdEsc(it.title);
    return `${i + 1}. ${t}${it.domain ? ` (${mdEsc(it.domain)})` : ""}${it.why ? `  \n   ${mdEsc(it.why)}` : ""}`;
  });
  return `## ${heading}\n\n${lines.join("\n")}\n`;
}

/** Wire the two buttons inside `root` ([data-export="csv"], [data-export="md"]) to the list `listSel`. */
export function wireExport(root: HTMLElement, listSel: string, opts: { file: string; heading: string }) {
  const out = root.querySelector<HTMLElement>("[data-export-out]");
  root.addEventListener("click", async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-export]");
    const list = document.querySelector<HTMLElement>(listSel);
    if (!b || !list) return;
    const items = itemsFrom(list);
    if (b.dataset.export === "csv") {
      const url = URL.createObjectURL(new Blob([toCsv(items)], { type: "text/csv;charset=utf-8" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: opts.file });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (out) out.textContent = `${opts.file} downloaded.`;
    } else {
      const ok = await copy(toMarkdown(items, opts.heading));
      if (out) out.textContent = ok ? "Copied as a Markdown reading list." : "Could not reach the clipboard.";
    }
  });
}

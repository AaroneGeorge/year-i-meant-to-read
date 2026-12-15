import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { looksLikeBookmarkFile, pickBookmarks, pickSummary } from "../src/shared/bookmarks.ts";
import { parsePaste } from "../src/shared/parse.ts";

const file = (n: string) => readFileSync(`test/fixtures/${n}.html`, "utf8");

describe("bookmark files", () => {
  it("Chrome: nested folders, most recent first, non-http and duplicate links dropped, entities decoded", () => {
    const p = pickBookmarks(file("chrome"));
    expect(p.total).toBe(5);
    expect(p.skippedNonHttp).toBe(2);
    expect(p.duplicates).toBe(1); // the Rust book with and without the trailing slash
    expect(p.dated).toBe(true);
    expect(p.lines[0]).toBe("Passkeys Developer Resources https://passkeys.dev/");
    expect(p.lines[1]).toBe("How to do distributed locking https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html");
    expect(p.lines).toContain(`Tom & Jerry's "guide" https://example.com/a?x=1&y=2#top`);
    expect(p.lines.at(-1)).toBe("The Rust Programming Language https://doc.rust-lang.org/book/");
  });
  it("Firefox: place: links dropped, undated bookmarks after dated ones", () => {
    const p = pickBookmarks(file("firefox"));
    expect(p.total).toBe(4);
    expect(p.skippedNonHttp).toBe(1);
    expect(p.lines.map((l) => l.split(" ").at(-1))).toEqual([
      "https://lwn.net/",
      "https://www.postgresql.org/docs/current/explicit-locking.html",
      "https://support.mozilla.org/products/firefox",
      "https://undated.example.org/",
    ]);
  });
  it("Safari: no ADD_DATE anywhere, so file order, and the summary says so", () => {
    const p = pickBookmarks(file("safari"));
    expect(p.dated).toBe(false);
    expect(p.total).toBe(3); // http/https and #fragment variants of one link count once
    expect(p.lines[0]).toBe("Apple https://www.apple.com/");
    expect(pickSummary({ ...p, total: 90 })).toBe("Using the first 3 of 90 bookmarks (your file has no dates).");
  });
  it("keeps the 40 most recent and the lines pass the paste rules", () => {
    const rows = Array.from({ length: 120 }, (_, i) => `<DT><A HREF="https://site${i}.example.com/post" ADD_DATE="${1700000000 + i}">Post number ${i}</A>`);
    const p = pickBookmarks(`<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>${rows.join("\n")}</DL>`);
    expect(p.lines).toHaveLength(40);
    expect(p.lines[0]).toBe("Post number 119 https://site119.example.com/post");
    expect(pickSummary(p)).toBe("Using your 40 most recent of 120 bookmarks.");
    const parsed = parsePaste(p.lines.join("\n"));
    expect(parsed.errors).toEqual([]);
    expect(parsed.items).toHaveLength(40);
    expect(parsed.items[0]).toMatchObject({ title: "Post number 119", url: "https://site119.example.com/post" });
  });
  it("recognises a bookmark file", () => {
    expect(looksLikeBookmarkFile(file("safari"))).toBe(true);
    expect(looksLikeBookmarkFile("just some text")).toBe(false);
  });
});

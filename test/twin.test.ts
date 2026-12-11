import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keepsakeMarkdown } from "../src/render/keepsake-md.ts";
import { renderKeepsake } from "../src/render/keepsake.ts";
import { sampleSnapshot } from "../src/render/sample-keepsake.ts";
import { toCsv, toMarkdown } from "../src/client/reading-list.ts";
import type { SampleData } from "../src/shared/sample-types.ts";

const d: SampleData = JSON.parse(readFileSync("seed/sample.json", "utf8"));
const snap = sampleSnapshot(d);

describe("keepsake twin", () => {
  it("the Markdown carries the same seven, letter, voices and numbers as the page", () => {
    const md = keepsakeMarkdown({ snapshot: snap, letter: d.letter, serial: 1, isSample: true, createdAt: d.generatedAt, path: "/k/sample", voices: d.voices });
    expect(md).toMatch(/^# The Year I Meant to Read, No\. 0001/);
    expect(md).toContain("250 saved · 25 opened · 7 kept");
    for (const k of snap.kept) expect(md).toContain(k.url!);
    expect(md).toContain("Dear January,");
    expect(md).toContain("### The same letter, deadpan (gpt-5.4-nano");
    expect(md).toContain("### The same letter, bedtime (gemini-3.1-flash-lite");
    expect(md).toContain("| Rust language | 38 | 2 |");
    expect(md).toMatch(/22 calls/);
  });
  it("escapes Markdown in titles", () => {
    const md = keepsakeMarkdown({
      snapshot: { ...snap, months: undefined, kept: [{ id: "x", title: "a [b](c) | *d*", url: "https://e.com/(x)", domain: "e.com", reason: null, verdict: "both" }] },
      letter: "Dear January,\n\nHi.\n\nDecember",
      serial: 2,
      isSample: false,
      createdAt: d.generatedAt,
      path: "/k/abc",
    });
    expect(md).toContain("[a \\[b\\](c) \\| \\*d\\*](https://e.com/%28x%29)");
  });
  it("the page shows the voice switch only when there are voices", () => {
    const base = { snapshot: snap, letter: d.letter, serial: 1, isSample: true, createdAt: d.generatedAt };
    expect(renderKeepsake({ ...base, voices: d.voices })).toContain('data-voice="bedtime"');
    expect(renderKeepsake(base)).not.toContain("data-voice=");
  });
});

describe("reading list export", () => {
  const items = [
    { title: 'Say "hi", world', url: "https://a.com/x", domain: "a.com", why: "line one\nline two" },
    { title: "Plain", url: null, domain: null, why: null },
  ];
  it("CSV quotes what needs quoting", () => {
    expect(toCsv(items)).toBe('rank,title,url,domain,why\r\n1,"Say ""hi"", world",https://a.com/x,a.com,"line one\nline two"\r\n2,Plain,,,\r\n');
  });
  it("Markdown is a numbered list of links", () => {
    expect(toMarkdown(items, "Seven")).toBe('## Seven\n\n1. [Say "hi", world](https://a.com/x) (a.com)  \n   line one\nline two\n2. Plain\n');
  });
});

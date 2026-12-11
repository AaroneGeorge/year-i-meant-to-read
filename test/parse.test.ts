import { describe, expect, it } from "vitest";
import { parseLine, parsePaste, titleFromUrl, PASTE_MAX } from "../src/shared/parse.ts";
import { creditsFor } from "../src/shared/credits.ts";

describe("parseLine", () => {
  it("keeps a plain title", () => {
    expect(parseLine("  Designing Data-Intensive Applications  ")).toEqual({
      title: "Designing Data-Intensive Applications", url: null, domain: null,
    });
  });
  it("splits title and URL in either order", () => {
    expect(parseLine("Postgres locks explained - https://www.example.com/pg/locks?x=1")).toEqual({
      title: "Postgres locks explained", url: "https://www.example.com/pg/locks?x=1", domain: "example.com",
    });
    expect(parseLine("https://jvns.ca/blog/2016/11/30/a-few-sysadmin-tips | Julia's tips")?.title).toBe("Julia's tips");
  });
  it("derives a title from a bare URL", () => {
    expect(parseLine("https://brandur.org/postgres-queues")).toEqual({
      title: "Postgres queues", url: "https://brandur.org/postgres-queues", domain: "brandur.org",
    });
  });
  it("accepts a bare domain path", () => {
    expect(parseLine("staffeng.com/guides/staff-archetypes")?.url).toBe("https://staffeng.com/guides/staff-archetypes");
  });
  it("strips list markers but not leading numbers in titles", () => {
    expect(parseLine("- [ ] Read the Raft paper")?.title).toBe("Read the Raft paper");
    expect(parseLine("3. Read the Raft paper")?.title).toBe("Read the Raft paper");
    expect(parseLine("2026 in review: what we shipped")?.title).toBe("2026 in review: what we shipped");
  });
  it("drops trailing punctuation and wrapping parens from URLs", () => {
    const it2 = parseLine("A great post (https://example.org/post).");
    expect(it2?.url).toBe("https://example.org/post");
    expect(it2?.title).toBe("A great post");
  });
  it("caps long titles and refuses very long URLs", () => {
    expect(parseLine("x".repeat(300))?.title.length).toBe(200);
    const long = "https://example.com/" + "a".repeat(600);
    const r = parseLine("Long one " + long);
    expect(r?.url).toBeNull();
    expect(r?.title).toBe("Long one");
  });
  it("never accepts javascript: links", () => {
    expect(parseLine("javascript:alert(1)")?.url ?? null).toBeNull();
  });
  it("ignores blank lines", () => {
    expect(parseLine("   ")).toBeNull();
  });
});

describe("titleFromUrl", () => {
  it("skips hash-like segments", () => {
    expect(titleFromUrl("https://example.com/how-to-read-more/9f8e7d6c5b4a")).toBe("How to read more");
  });
  it("falls back to the host", () => {
    expect(titleFromUrl("https://www.rust-lang.org/")).toBe("rust-lang.org");
  });
});

describe("parsePaste", () => {
  const five = ["a one", "b two", "c three", "d four", "e five"].join("\n");
  it("accepts 5 lines", () => {
    const r = parsePaste(five);
    expect(r.errors).toEqual([]);
    expect(r.items).toHaveLength(5);
  });
  it("refuses fewer than 5", () => {
    expect(parsePaste("one\ntwo").errors[0]).toMatch(/at least 5/);
    expect(parsePaste("").errors[0]).toMatch(/at least 5/);
  });
  it("refuses more than the max", () => {
    const many = Array.from({ length: PASTE_MAX + 1 }, (_, i) => `Item number ${i}`).join("\n");
    expect(parsePaste(many).errors[0]).toMatch(/limit is 40/);
  });
  it("skips duplicates and says so", () => {
    const r = parsePaste(five + "\nA ONE\n");
    expect(r.items).toHaveLength(5);
    expect(r.notes[0]).toMatch(/1 duplicate line skipped/);
  });
  it("handles CRLF", () => {
    expect(parsePaste(five.replace(/\n/g, "\r\n")).items).toHaveLength(5);
  });
});

describe("creditsFor", () => {
  it("matches the live price list", () => {
    // 104 in / 47 out on Haiku 5.5 = $0.0000339 = 0.0061 credits (spike call, 11 Dec)
    expect(creditsFor("claude-haiku-5-5", 104, 47)).toBeCloseTo(0.0061, 4);
    expect(creditsFor("gpt-5.4-nano-2026-03-17", 1000, 1000)).toBeCloseTo(0.261, 3);
  });
  it("refuses unknown models", () => {
    expect(() => creditsFor("mystery", 1, 1)).toThrow();
  });
});

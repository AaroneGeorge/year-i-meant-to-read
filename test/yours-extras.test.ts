import { describe, expect, it } from "vitest";
import { previewLetter, previewSnapshot, renderHowMadeYours, renderKeepsakePreview } from "../src/render/yours-extras.ts";
import { renderYours } from "../src/render/yours.ts";

const jury = [1, 2, 3, 4].map((n) => ({ item_id: `i${n}`, title: `Title ${n}`, url: `https://ex${n}.com/a`, domain: `ex${n}.com`, claude_reason: `Reason ${n}`, gpt_reason: null, verdict: n === 1 ? "both" : "claude", claude_rank: n, gpt_rank: n }));
const ledger = [
  { task: "sort", provider: "anthropic", model: "claude-haiku-5-5", tokens_in: 1200, tokens_out: 300, credits: 0.4, ms: 1500, ok: true },
  { task: "pick", provider: "anthropic", model: "claude-sonnet-5-5", tokens_in: 800, tokens_out: 200, credits: 0.6, ms: 2500, ok: true },
  { task: "second opinion", provider: "openai", model: "gpt-5", tokens_in: 700, tokens_out: 100, credits: 0.2, ms: 1000, ok: false },
];
const state: any = {
  mode: "stored",
  libraryId: "abcdefabcdef",
  note: null,
  notes: [],
  secondOpinion: true,
  topics: [],
  items: [],
  results: {
    hero: { rows: [{ saved: 12, opened: 2 }] },
    topics: { rows: [{ slug: "ai", name: "AI tools", saved: 8, opened: 1 }, { slug: "rust", name: "Rust", saved: 4, opened: 1 }] },
    jury_agreement: { rows: jury },
    ledger: { rows: ledger },
    pile: { rows: [] },
  },
};

describe("your keepsake preview", () => {
  it("keeps the top three picks and the pile's numbers", () => {
    const s = previewSnapshot(state);
    expect(s.saved).toBe(12);
    expect(s.kept.map((k) => k.id)).toEqual(["i1", "i2", "i3"]);
    expect(s.topics[0]).toEqual({ name: "AI tools", saved: 8, opened: 1 });
    expect(previewLetter(s)).toContain("You saved 12 things for later. AI tools took the most room, 8 of them.");
    expect(previewLetter(s)).toContain("let the other 9 go");
  });
  it("starts with a plain line and shows cover, letter and picks", () => {
    const html = renderKeepsakePreview(state);
    expect(html).toContain('<p class="plain">This is a preview of your keepsake');
    expect(html).toContain('<svg class="cover"');
    expect(html).toContain("Dear January,");
    expect(html).toContain("Title 3");
    expect(html).not.toContain("Title 4");
  });
  it("links to the real keepsake once the pile was let go", () => {
    const html = renderKeepsakePreview({ ...state, letGoAt: "2026-12-15T07:00:00Z", keepsake: { id: "k123", serial: 42 } });
    expect(html).toContain('href="/k/k123"');
    expect(html).toContain("No. 0042");
    expect(html).not.toContain("<svg");
  });
});

describe("how your recap was made", () => {
  it("lists the steps from the stored receipts", () => {
    const html = renderHowMadeYours(state);
    expect(html).toContain('<p class="plain">This is how your recap was made');
    expect(html).toContain("12 links");
    expect(html).toContain("Netlify Database");
    expect(html).toContain("claude-sonnet-5-5");
    expect(html).toContain("3 calls</b>, 2,700 tokens in, 600 out");
    expect(html).toContain("5.0 s of model time");
    expect(html).toContain("1 call failed");
  });
  it("is part of the recap page, before the let-go section", () => {
    const html = renderYours(state);
    const how = html.indexOf("y-how-h");
    const keep = html.indexOf("y-keepsake-h");
    const letgo = html.indexOf("y-letgo-h");
    expect(how).toBeGreaterThan(0);
    expect(keep).toBeGreaterThan(how);
    expect(letgo).toBeGreaterThan(keep);
    expect(html).toContain('id="y-letgo"');
  });
});

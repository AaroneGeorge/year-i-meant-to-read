import { describe, expect, it } from "vitest";
import { assignColors, OTHER, PALETTE } from "../src/render/common.ts";

const t = (slug: string, saved: number, opened = 0) => ({ slug, name: slug, saved, opened });

describe("assignColors", () => {
  it("colours the seven biggest when nothing small was read", () => {
    const c = assignColors([t("a", 9), t("b", 8), t("c", 7), t("d", 6), t("e", 5), t("f", 4), t("g", 3), t("h", 2)]);
    expect(c.map((x) => x.slug).slice(0, 7)).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
    expect(c.find((x) => x.slug === "h")!.color).toBe(OTHER);
  });

  it("gives the seventh colour to the most-read topic outside the six biggest", () => {
    const c = assignColors([t("a", 9), t("b", 8), t("c", 7), t("d", 6), t("e", 5), t("f", 4), t("g", 3, 1), t("h", 2, 2)]);
    expect(c.find((x) => x.slug === "h")!.color).toBe(PALETTE[6]);
    expect(c.find((x) => x.slug === "g")!.color).toBe(OTHER);
  });

  it("keeps a colour fixed to its topic, not its rank", () => {
    const a = assignColors([t("x", 5), t("y", 3)]);
    const b = assignColors([t("y", 3), t("x", 5)]);
    expect(a).toEqual(b);
  });
});

import { renderKeepsake } from "../src/render/keepsake.ts";

describe("keepsake letter", () => {
  const snap: any = { kind: "paste", saved: 10, opened: 0, deleted: 7, topics: [{ name: "A", saved: 10, opened: 0 }], kept: [], ledger: [], letterSource: "model", createdAt: "2026-12-11T00:00:00Z" };
  it("styles a two-line closing as the sign-off", () => {
    const html = renderKeepsake({ snapshot: snap, letter: "Dear January,\n\nBody text here.\n\nWith affection and a little embarrassment,\nDecember", serial: 3, isSample: false, createdAt: snap.createdAt });
    expect(html).toContain('<p class="sign">With affection and a little embarrassment,<br>December</p>');
  });
});

import { numbersIn } from "../netlify/lib/tasks.ts";
describe("numbersIn", () => {
  it("reads digits and spelled numbers", () => {
    expect([...numbersIn("Thirty-eight saved, two opened; 218 let go, twenty one kept")].sort()).toEqual(["2", "21", "218", "38"].sort());
  });
});

import { describe, expect, it } from "vitest";
import { deleteToken, newId, validDeleteToken } from "../netlify/lib/ids.ts";

describe("keepsake delete keys", () => {
  it("only the key made for that keepsake passes, checked without the database", () => {
    const a = newId("k");
    const b = newId("k");
    const t = deleteToken(a);
    expect(t).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(validDeleteToken(a, t)).toBe(true);
    expect(validDeleteToken(b, t)).toBe(false);
    expect(validDeleteToken(a, t.slice(0, 23) + (t[23] === "A" ? "B" : "A"))).toBe(false);
    expect(validDeleteToken(a, "")).toBe(false);
    expect(validDeleteToken(a, "x".repeat(400))).toBe(false);
  });
});

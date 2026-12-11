import { describe, expect, it } from "vitest";
import { openGate, type GateStore } from "../netlify/lib/gate.ts";

/** An in-memory store with the same conditional-write rules as Netlify Blobs (etag per write). */
function memoryStore(): GateStore & { writes: number; conflicts: number } {
  const data = new Map<string, { v: string; etag: string }>();
  let n = 0;
  const s = {
    writes: 0,
    conflicts: 0,
    async getWithMetadata(key: string) {
      await tick();
      const e = data.get(key);
      return e ? { data: JSON.parse(e.v), etag: e.etag } : null;
    },
    async get(key: string) {
      await tick();
      const e = data.get(key);
      return e ? JSON.parse(e.v) : null;
    },
    async setJSON(key: string, value: unknown, opts: { onlyIfMatch?: string; onlyIfNew?: boolean } = {}) {
      await tick();
      const cur = data.get(key);
      if ((opts.onlyIfNew && cur) || (opts.onlyIfMatch && cur?.etag !== opts.onlyIfMatch)) {
        s.conflicts++;
        return { modified: false };
      }
      const etag = `e${++n}`;
      data.set(key, { v: JSON.stringify(value), etag });
      s.writes++;
      return { modified: true, etag };
    },
  };
  return s;
}
const tick = () => new Promise((r) => setTimeout(r, Math.random() * 5));
const clock = () => new Date("2026-12-16T12:00:00Z");

describe("gate store", () => {
  it("concurrent reservations all count (no last-writer-wins)", async () => {
    const store = memoryStore();
    // Twenty requests from different visitors, all opened before any of them saves.
    const gates = await Promise.all(Array.from({ length: 20 }, (_, i) => openGate({ ip: `10.0.0.${i}` }, store, clock)));
    await Promise.all(gates.map((g) => g.commit((c) => (c.countIp(g.ip, "paste"), c.chargeAi("public", 0.1)))));
    const check = await openGate({ ip: "x" }, store, clock);
    expect(check.core.day.ai.public).toBeCloseTo(2.0);
    expect(store.conflicts).toBeGreaterThan(0);
  });
  it("a reservation re-checks the cap against the freshest state", async () => {
    const store = memoryStore();
    const gates = await Promise.all(Array.from({ length: 30 }, (_, i) => openGate({ ip: `10.0.1.${i}` }, store, clock)));
    const ok = await Promise.all(
      gates.map((g) =>
        g.commit((c) => {
          const v = c.checkAi("public", g.ip, "paste", 0.25);
          if (v.ok) c.chargeAi("public", 0.25);
          return v.ok;
        }),
      ),
    );
    // The public cap on 16 Dec is 3 credits: exactly 12 reservations of 0.25 fit.
    expect(ok.filter(Boolean)).toHaveLength(12);
  });
  it("one visitor's paste limit holds under a burst", async () => {
    const store = memoryStore();
    const gates = await Promise.all(Array.from({ length: 10 }, () => openGate({ ip: "10.9.9.9" }, store, clock)));
    const ok = await Promise.all(
      gates.map((g) =>
        g.commit((c) => {
          const v = c.checkAi("public", g.ip, "paste", 0.01);
          if (v.ok) c.countIp(g.ip, "paste");
          return v.ok;
        }),
      ),
    );
    expect(ok.filter(Boolean)).toHaveLength(3);
  });
  it("starts from the older per-day and meta blobs on the first run", async () => {
    const store = memoryStore();
    await store.setJSON("day/2026-12-16", { date: "2026-12-16", ai: { proof: 0.2, public: 1.5 }, wakes: 4, ip: {} });
    await store.setJSON("meta", { lastDbTouch: 0, aiTotal: 9, wakesTotal: 20, pending: [] });
    const g = await openGate({ ip: "a" }, store, clock);
    expect(g.core.day.ai.public).toBe(1.5);
    expect(g.core.meta.windowStart).toBe(0);
    await g.commit((c) => c.chargeAi("public", 0.1));
    const again = await openGate({ ip: "a" }, store, clock);
    expect(again.core.day.ai.public).toBeCloseTo(1.6);
    expect(again.core.meta.aiTotal).toBeCloseTo(9.1);
  });
});

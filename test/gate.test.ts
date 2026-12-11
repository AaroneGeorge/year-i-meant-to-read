import { describe, expect, it } from "vitest";
import { emptyDay, emptyMeta, GateCore } from "../netlify/lib/gate-core.ts";
import { capsFor, AWAKE_MS, proofAllowance } from "../netlify/lib/schedule.ts";

const at = (iso: string) => new Date(iso);
const gate = (now: Date, override = {}) => new GateCore(emptyDay(now), emptyMeta(), capsFor(now, override), now);

describe("schedule", () => {
  it("is keyed by UTC date", () => {
    expect(capsFor(at("2026-12-12T10:00:00Z")).wakes).toBe(8);
    expect(capsFor(at("2026-12-15T00:00:00Z")).wakes).toBe(18);
    expect(capsFor(at("2026-12-18T23:59:00Z")).aiPublic).toBe(3);
    expect(capsFor(at("2026-12-19T00:00:00Z")).wakes).toBe(5);
    expect(capsFor(at("2027-01-03T00:00:00Z")).wakes).toBe(3);
  });
  it("settings override merges", () => {
    const c = capsFor(at("2026-12-16T00:00:00Z"), { wakes: 2, perIp: { paste: 9 } as any });
    expect(c.wakes).toBe(2);
    expect(c.perIp).toEqual({ proof: 6, paste: 9, live: 40, letgo: 3, wake: 6 });
  });
});

describe("AI lanes", () => {
  it("the proof lane opens by the hour, never below three runs", () => {
    const caps = capsFor(at("2026-12-16T00:10:00Z"));
    expect(proofAllowance(caps, at("2026-12-16T00:10:00Z"))).toBeCloseTo(0.09); // 1.2/24 = 0.05, floor 3 runs
    expect(proofAllowance(caps, at("2026-12-16T11:30:00Z"))).toBeCloseTo(0.6);
    expect(proofAllowance(caps, at("2026-12-16T23:59:00Z"))).toBeCloseTo(1.2);
    const g = gate(at("2026-12-16T01:00:00Z")); // 0.1 open
    g.chargeAi("proof", 0.09);
    expect(g.checkAi("proof", "ip", "proof", 0.03).reason).toBe("ai_budget");
    g.now = at("2026-12-16T02:00:00Z"); // 0.15 open
    expect(g.checkAi("proof", "ip", "proof", 0.03).ok).toBe(true);
  });
  it("reconciling a reservation never goes below zero", () => {
    const g = gate(at("2026-12-16T12:00:00Z"));
    g.chargeAi("public", 0.25);
    g.chargeAi("public", 0.05 - 0.25);
    expect(g.day.ai.public).toBeCloseTo(0.05);
    g.chargeAi("public", -1);
    expect(g.day.ai.public).toBe(0);
  });
  it("the proof lane is separate from the public lane", () => {
    const g = gate(at("2026-12-16T12:00:00Z"));
    g.chargeAi("public", 3); // public lane spent
    expect(g.checkAi("public", "ip1", "paste", 0.2).ok).toBe(false);
    expect(g.checkAi("proof", "ip1", "proof", 0.03).ok).toBe(true);
  });
  it("refuses when the estimate would cross the cap", () => {
    const g = gate(at("2026-12-16T12:00:00Z"));
    g.chargeAi("proof", 1.18);
    const v = g.checkAi("proof", "ip1", "proof", 0.03);
    expect(v).toMatchObject({ ok: false, reason: "ai_budget" });
    expect(v.message).toMatch(/resume at 00:00 UTC, in about 12 hours/);
    expect(v.message).not.toMatch(/today/i);
  });
  it("per-IP limits are per action", () => {
    const g = gate(at("2026-12-16T12:00:00Z"));
    for (let i = 0; i < 3; i++) g.countIp("ip1", "paste");
    expect(g.checkAi("public", "ip1", "paste", 0.2)).toMatchObject({ ok: false, reason: "ip_limit" });
    expect(g.checkAi("public", "ip2", "paste", 0.2).ok).toBe(true);
    expect(g.checkAi("proof", "ip1", "proof", 0.03).ok).toBe(true);
  });
  it("the lifetime ceiling stops everything", () => {
    const g = gate(at("2026-12-16T12:00:00Z"));
    g.meta.aiTotal = 39.99;
    expect(g.checkAi("proof", "ip1", "proof", 0.03).ok).toBe(false);
  });
  it("paused stops everything", () => {
    const g = gate(at("2026-12-16T12:00:00Z"), { paused: true });
    expect(g.checkAi("proof", "ip", "proof", 0.01).reason).toBe("paused");
    expect(g.checkDb(null, null).reason).toBe("paused");
    expect(g.status()).toMatchObject({ proof: false, public: false, db: false });
  });
});

describe("database wake windows", () => {
  it("a sleeping database costs a window, an awake one is free", () => {
    const now = at("2026-12-16T12:00:00Z");
    const g = gate(now);
    const v = g.checkDb("ip", "live");
    expect(v).toEqual({ ok: true, newWindow: true });
    g.touchDb(true);
    expect(g.day.wakes).toBe(1);
    expect(g.checkDb("ip", "live")).toEqual({ ok: true, newWindow: false });
    g.now = new Date(now.getTime() + AWAKE_MS + 1000);
    expect(g.checkDb("ip", "live").newWindow).toBe(true);
  });
  it("refuses a new window when the day's windows are spent, but not when awake", () => {
    const now = at("2026-12-16T12:00:00Z");
    const g = gate(now);
    g.day.wakes = 18;
    expect(g.checkDb(null, null)).toMatchObject({ ok: false, reason: "db_budget" });
    g.meta.windowStart = now.getTime() - 60_000;
    expect(g.checkDb(null, null)).toEqual({ ok: true, newWindow: false });
  });
  it("touches inside a window do not extend it: a poller pays a new window every AWAKE_MS", () => {
    const t0 = at("2026-12-16T12:00:00Z").getTime();
    const g = gate(new Date(t0));
    g.touchDb(g.checkDb(null, null).newWindow!);
    // Poll every minute for an hour.
    for (let m = 1; m <= 60; m++) {
      g.now = new Date(t0 + m * 60_000);
      const v = g.checkDb(null, null);
      if (!v.ok) break;
      g.touchDb(Boolean(v.newWindow));
    }
    // 4.5-minute windows: one hour of polling costs at least 12 windows, capped by the day's 18.
    expect(g.day.wakes).toBeGreaterThanOrEqual(12);
    expect(g.day.wakes).toBeLessThanOrEqual(18);
  });
  it("each visitor may open only a few windows a day", () => {
    const t0 = at("2026-12-16T12:00:00Z").getTime();
    const g = gate(new Date(t0));
    for (let i = 0; i < 6; i++) {
      g.now = new Date(t0 + i * (AWAKE_MS + 1000));
      const v = g.checkDb("ip1", null);
      expect(v.ok).toBe(true);
      g.touchDb(true, "ip1");
    }
    g.now = new Date(t0 + 6 * (AWAKE_MS + 1000));
    expect(g.checkDb("ip1", null)).toMatchObject({ ok: false, reason: "ip_limit" });
    expect(g.checkDb("ip2", null).ok).toBe(true);
    // Inside a window someone else opened, the visitor is not charged.
    g.touchDb(true, "ip2");
    expect(g.checkDb("ip1", null)).toEqual({ ok: true, newWindow: false });
  });
  it("a new UTC day starts fresh", () => {
    const day = emptyDay(at("2026-12-15T23:00:00Z"));
    day.wakes = 18;
    day.ai.public = 3;
    const now = at("2026-12-16T00:01:00Z");
    const g = new GateCore(day, emptyMeta(), capsFor(now), now);
    expect(g.day.wakes).toBe(0);
    expect(g.checkAi("public", "ip", "paste", 0.2).ok).toBe(true);
  });
});

describe("ledger queue", () => {
  it("queues and drains rows, capped", () => {
    const g = gate(at("2026-12-16T12:00:00Z"));
    const row = { task: "proof_sort", lane: "proof", provider: "anthropic", model: "claude-haiku-5-5", tokens_in: 1, tokens_out: 1, credits: 0, ms: 1, ok: true, library_id: null, created_at: "" };
    g.queueLedger(Array.from({ length: 250 }, () => row));
    expect(g.meta.pending).toHaveLength(200);
    expect(g.takePending()).toHaveLength(200);
    expect(g.meta.pending).toHaveLength(0);
  });
});

// The budget gate's decisions, with no I/O, so they can be tested. gate.ts loads and saves the state in Blobs.

import { AWAKE_MS, type Caps, proofAllowance, utcDate } from "./schedule.ts";

export type Lane = "proof" | "public";
export type IpAction = keyof Caps["perIp"];

export interface LedgerRow {
  task: string;
  lane: string;
  provider: string;
  model: string;
  tokens_in: number;
  tokens_out: number;
  credits: number;
  ms: number;
  ok: boolean;
  library_id: string | null;
  created_at: string;
}

export interface DayState {
  date: string;
  ai: { proof: number; public: number };
  wakes: number;
  ip: Record<string, Partial<Record<IpAction, number>>>;
}

export interface MetaState {
  lastDbTouch: number;
  /** When the current wake window opened. The database counts as awake only until windowStart + AWAKE_MS. */
  windowStart: number;
  aiTotal: number;
  wakesTotal: number;
  /** Ledger rows from calls made while the database was not touched; written by the next database request. */
  pending: LedgerRow[];
}

export const emptyDay = (now: Date): DayState => ({ date: utcDate(now), ai: { proof: 0, public: 0 }, wakes: 0, ip: {} });
export const emptyMeta = (): MetaState => ({ lastDbTouch: 0, windowStart: 0, aiTotal: 0, wakesTotal: 0, pending: [] });

export type Refusal = "paused" | "ip_limit" | "ai_budget" | "db_budget";

export interface Verdict {
  ok: boolean;
  reason?: Refusal;
  /** Human line for the page, never "today". */
  message?: string;
  /** For database calls: true if this call opens a new wake window. */
  newWindow?: boolean;
}

const nextUtcMidnight = (now: Date) => {
  const d = new Date(now);
  d.setUTCHours(24, 0, 0, 0);
  return d;
};

export function resumeLine(now: Date): string {
  const hrs = Math.max(1, Math.round((nextUtcMidnight(now).getTime() - now.getTime()) / 3_600_000));
  return `Live runs resume at 00:00 UTC, in about ${hrs} hour${hrs === 1 ? "" : "s"}.`;
}

export class GateCore {
  constructor(
    public day: DayState,
    public meta: MetaState,
    public caps: Caps,
    public now: Date,
  ) {
    if (day.date !== utcDate(now)) this.day = emptyDay(now);
  }

  private ipCount(ip: string, action: IpAction) {
    return this.day.ip[ip]?.[action] ?? 0;
  }

  /** May this visitor start a model call in this lane, expected to cost about `estimate` credits? The proof lane
   * opens by the hour (proofAllowance), so it is never refused for the rest of a day by an early burst. */
  checkAi(lane: Lane, ip: string, action: IpAction, estimate: number): Verdict {
    if (this.caps.paused) return { ok: false, reason: "paused", message: "Live runs are paused for now." };
    if (this.ipCount(ip, action) >= this.caps.perIp[action]) {
      return { ok: false, reason: "ip_limit", message: "You have used your live runs for now. " + resumeLine(this.now) };
    }
    const cap = lane === "proof" ? proofAllowance(this.caps, this.now) : this.caps.aiPublic;
    if (this.day.ai[lane] + estimate > cap || this.meta.aiTotal + estimate > this.caps.lifetime.ai) {
      return { ok: false, reason: "ai_budget", message: resumeLine(this.now) };
    }
    return { ok: true };
  }

  /** May this request touch the database? Free inside the current wake window; otherwise it opens a new window,
   * which counts against the day's windows and against the visitor's own `wake` allowance. */
  checkDb(ip: string | null, action: IpAction | null): Verdict {
    if (this.caps.paused) return { ok: false, reason: "paused", message: "The database is resting." };
    if (ip && action && this.ipCount(ip, action) >= this.caps.perIp[action]) {
      return { ok: false, reason: "ip_limit", message: "You have used your live runs for now. " + resumeLine(this.now) };
    }
    if (this.isAwake()) return { ok: true, newWindow: false };
    if (ip && this.ipCount(ip, "wake") >= this.caps.perIp.wake) {
      return { ok: false, reason: "ip_limit", message: "The database is resting for you for now. " + resumeLine(this.now) };
    }
    if (this.day.wakes >= this.caps.wakes || this.meta.wakesTotal >= this.caps.lifetime.wakes) {
      return { ok: false, reason: "db_budget", message: "The database is resting. " + resumeLine(this.now) };
    }
    return { ok: true, newWindow: true };
  }

  /** Awake only within AWAKE_MS of the window's start, not of the last touch: touches do not extend a window. */
  isAwake(): boolean {
    return this.meta.windowStart > 0 && this.now.getTime() - this.meta.windowStart < AWAKE_MS;
  }

  /** Record a database touch (call after checkDb said ok). A new window is charged to the day and to the visitor. */
  touchDb(newWindow: boolean, ip: string | null = null) {
    if (newWindow) {
      this.day.wakes += 1;
      this.meta.wakesTotal += 1;
      this.meta.windowStart = this.now.getTime();
      if (ip) this.countIp(ip, "wake");
    }
    this.meta.lastDbTouch = this.now.getTime();
  }

  countIp(ip: string, action: IpAction) {
    const slot = (this.day.ip[ip] ??= {});
    slot[action] = (slot[action] ?? 0) + 1;
  }

  /** Add (or, when reconciling a reservation, subtract) credits. Never below zero. */
  chargeAi(lane: Lane, credits: number) {
    this.day.ai[lane] = Math.max(0, round(this.day.ai[lane] + credits));
    this.meta.aiTotal = Math.max(0, round(this.meta.aiTotal + credits));
  }

  queueLedger(rows: LedgerRow[]) {
    this.meta.pending = [...this.meta.pending, ...rows].slice(-200);
  }

  takePending(): LedgerRow[] {
    const rows = this.meta.pending;
    this.meta.pending = [];
    return rows;
  }

  /** What the page may say about live availability right now. */
  status() {
    return {
      proof: this.caps.paused ? false : this.day.ai.proof + 0.05 <= proofAllowance(this.caps, this.now) && this.meta.aiTotal + 0.05 <= this.caps.lifetime.ai,
      public: this.caps.paused ? false : this.day.ai.public + 0.3 <= this.caps.aiPublic && this.meta.aiTotal + 0.3 <= this.caps.lifetime.ai,
      db: this.caps.paused ? false : this.isAwake() || (this.day.wakes < this.caps.wakes && this.meta.wakesTotal < this.caps.lifetime.wakes),
      awake: this.isAwake(),
      resume: resumeLine(this.now),
    };
  }
}

const round = (n: number) => Math.round(n * 100000) / 100000;

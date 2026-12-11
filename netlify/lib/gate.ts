import { getStore } from "@netlify/blobs";
import type { Context } from "@netlify/functions";
import { createHash } from "node:crypto";
import { capsFor, utcDate, type Caps } from "./schedule.ts";
import { emptyDay, emptyMeta, GateCore, type DayState, type MetaState } from "./gate-core.ts";

/** The whole gate lives in one blob, so one conditional write covers every counter a decision touches. */
interface GateState {
  day: DayState;
  meta: MetaState;
}

/** The parts of a Blobs store the gate uses (a real store, or an in-memory one in tests). */
export interface GateStore {
  getWithMetadata(key: string, opts: { type: "json" }): Promise<{ data: any; etag?: string } | null>;
  get(key: string, opts: { type: "json" }): Promise<any>;
  setJSON(key: string, value: unknown, opts?: { onlyIfMatch?: string; onlyIfNew?: boolean }): Promise<{ modified: boolean; etag?: string }>;
}

export interface Gate {
  ip: string;
  /** The state as last read; for read-only questions such as status(). */
  core: GateCore;
  /**
   * Run a decision against the freshest state and save it with a conditional write. On a conflict (another request
   * saved in between) it re-reads and runs `fn` again, so `fn` must only decide and mutate the core it is given.
   * Callers reserve (count the visitor, charge an estimate, open a wake window) in one commit before a model or
   * database call, and reconcile the real cost in a second commit after it.
   */
  commit<T>(fn: (core: GateCore) => T): Promise<T>;
}

const STATE_KEY = "state";
const MAX_TRIES = 6;

const defaultStore = (): GateStore => getStore({ name: "gate", consistency: "strong" }) as unknown as GateStore;

export function hashIp(ip: string | undefined): string {
  const salt = process.env.ID_SECRET ?? "dev";
  return createHash("sha256").update(`${salt}:${ip ?? "unknown"}`).digest("base64url").slice(0, 16);
}

async function read(s: GateStore, now: Date): Promise<{ state: GateState; etag?: string }> {
  const got = await s.getWithMetadata(STATE_KEY, { type: "json" });
  if (got?.data) return { state: got.data as GateState, etag: got.etag };
  // First run after the move to one blob: start from the older per-day and meta blobs if they exist.
  const [day, meta] = await Promise.all([
    s.get(`day/${utcDate(now)}`, { type: "json" }).catch(() => null) as Promise<DayState | null>,
    s.get("meta", { type: "json" }).catch(() => null) as Promise<MetaState | null>,
  ]);
  return { state: { day: day ?? emptyDay(now), meta: { ...emptyMeta(), ...(meta ?? {}) } } };
}

/** Load the gate. Nothing here wakes the database. */
export async function openGate(context: Pick<Context, "ip">, s: GateStore = defaultStore(), clock: () => Date = () => new Date()): Promise<Gate> {
  const now = clock();
  const settings = (await s.get("settings", { type: "json" }).catch(() => null)) as Partial<Caps> | null;
  const caps = capsFor(now, settings ?? {});
  const build = (st: GateState) => new GateCore(structuredClone(st.day), { ...emptyMeta(), ...structuredClone(st.meta) }, caps, clock());

  let current = await read(s, now);
  const gate: Gate = {
    ip: hashIp(context.ip),
    core: build(current.state),
    async commit<T>(fn: (core: GateCore) => T): Promise<T> {
      for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
        const core = build(current.state);
        const out = fn(core);
        const next: GateState = { day: core.day, meta: core.meta };
        const w = await s.setJSON(STATE_KEY, next, current.etag ? { onlyIfMatch: current.etag } : { onlyIfNew: true });
        if (w.modified) {
          current = { state: next, etag: w.etag };
          gate.core = core;
          return out;
        }
        // Someone else saved first: read their state and decide again.
        await new Promise((r) => setTimeout(r, 15 + Math.random() * 40 * (attempt + 1)));
        current = await read(s, clock());
      }
      throw new Error("gate: too many concurrent writes");
    },
  };
  return gate;
}

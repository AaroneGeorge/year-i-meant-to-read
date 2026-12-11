import { getStore } from "@netlify/blobs";
import type { Context } from "@netlify/functions";
import { createHash } from "node:crypto";
import { capsFor, utcDate, type Caps } from "./schedule.ts";
import { emptyDay, emptyMeta, GateCore, type DayState, type MetaState } from "./gate-core.ts";

export interface Gate {
  core: GateCore;
  ip: string;
  save(): Promise<void>;
}

const store = () => getStore({ name: "gate", consistency: "strong" });

export function hashIp(ip: string | undefined): string {
  const salt = process.env.ID_SECRET ?? "dev";
  return createHash("sha256").update(`${salt}:${ip ?? "unknown"}`).digest("base64url").slice(0, 16);
}

/** Load today's counters. One small JSON per UTC day plus one `meta` JSON; the database is never woken to decide. */
export async function openGate(context: Pick<Context, "ip">): Promise<Gate> {
  const s = store();
  const now = new Date();
  const dayKey = `day/${utcDate(now)}`;
  const [day, meta, settings] = await Promise.all([
    s.get(dayKey, { type: "json" }) as Promise<DayState | null>,
    s.get("meta", { type: "json" }) as Promise<MetaState | null>,
    s.get("settings", { type: "json" }).catch(() => null) as Promise<Partial<Caps> | null>,
  ]);
  const core = new GateCore(day ?? emptyDay(now), { ...emptyMeta(), ...(meta ?? {}) }, capsFor(now, settings ?? {}), now);
  return {
    core,
    ip: hashIp(context.ip),
    async save() {
      await Promise.all([s.setJSON(dayKey, core.day), s.setJSON("meta", core.meta)]);
    },
  };
}

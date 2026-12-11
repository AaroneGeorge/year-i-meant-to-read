// Every allowance in one place, keyed by UTC date, because no production deploy is allowed after the hackathon
// deadline. A `settings` blob (written with `netlify blobs:set gate settings '{...}'`) can override any field
// without a deploy.

export interface Caps {
  /** AI credits a day for pastes, letters and anything else visitors start. */
  aiPublic: number;
  /** AI credits a day reserved for "Run it again, live". Never shared with the public lane. Released by the hour
   * (see proofAllowance), so the lane is never empty for the rest of a UTC day. */
  aiProof: number;
  /** Database wake windows a day (each one keeps the database up at least 5 minutes). */
  wakes: number;
  /** Per visitor (hashed IP), per day. `wake` counts the database wake windows a visitor's requests opened. */
  perIp: { proof: number; paste: number; live: number; letgo: number; wake: number };
  /** Lifetime ceilings across the whole month, a backstop for the 300-credit Free plan. */
  lifetime: { ai: number; wakes: number };
  /** Set true to stop every live call at once (the static site keeps working). */
  paused: boolean;
}

const PER_IP = { proof: 6, paste: 3, live: 40, letgo: 3, wake: 6 };
const LIFETIME = { ai: 40, wakes: 140 };

export const SCHEDULE: Array<{ from: string; caps: Omit<Caps, "perIp" | "lifetime" | "paused"> }> = [
  // Build days and early visitors.
  { from: "2026-12-01", caps: { aiPublic: 1.5, aiProof: 0.6, wakes: 8 } },
  // Judging (15 to 17 Dec) and the finale stream (18 Dec, US time).
  { from: "2026-12-15", caps: { aiPublic: 3, aiProof: 1.2, wakes: 18 } },
  // The rest of December: the app must stay live and free.
  { from: "2026-12-19", caps: { aiPublic: 0.8, aiProof: 0.4, wakes: 5 } },
  { from: "2027-01-01", caps: { aiPublic: 0.4, aiProof: 0.2, wakes: 3 } },
];

/** Pessimistic credit cost of one wake window (5 minutes at 1 compute unit, 10 credits a unit-hour). */
export const WAKE_CREDITS = 0.84;
/** A wake window lasts this long from the moment it opened, however many requests land in it. A request after that
 * opens (and pays for) a new window, so a client polling every few minutes cannot keep the database up for free. */
export const AWAKE_MS = 4.5 * 60 * 1000;

/** A proof run costs about this much; the hourly release never drops below PROOF_FLOOR_RUNS of them. */
export const PROOF_RUN_CREDITS = 0.03;
const PROOF_FLOOR_RUNS = 3;

/** How much of the day's proof lane is open by this UTC hour: cap * (hour + 1) / 24, never under three runs. */
export function proofAllowance(caps: Caps, now: Date): number {
  const released = (caps.aiProof * (now.getUTCHours() + 1)) / 24;
  return Math.min(caps.aiProof, Math.max(released, PROOF_FLOOR_RUNS * PROOF_RUN_CREDITS));
}

export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function capsFor(now: Date, override: Partial<Caps> = {}): Caps {
  const day = utcDate(now);
  let base = SCHEDULE[0].caps;
  for (const s of SCHEDULE) if (day >= s.from) base = s.caps;
  return {
    ...base,
    perIp: { ...PER_IP },
    lifetime: { ...LIFETIME },
    paused: false,
    ...override,
    ...(override.perIp ? { perIp: { ...PER_IP, ...override.perIp } } : {}),
    ...(override.lifetime ? { lifetime: { ...LIFETIME, ...override.lifetime } } : {}),
  };
}

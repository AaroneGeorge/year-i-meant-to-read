// Every allowance in one place, keyed by UTC date, because no production deploy is allowed after the hackathon
// deadline. A `settings` blob (written with `netlify blobs:set gate settings '{...}'`) can override any field
// without a deploy.

export interface Caps {
  /** AI credits a day for pastes, letters and anything else visitors start. */
  aiPublic: number;
  /** AI credits a day reserved for "Run it again, live". Never shared with the public lane. */
  aiProof: number;
  /** Database wake windows a day (each one keeps the database up at least 5 minutes). */
  wakes: number;
  /** Per visitor (hashed IP), per day. */
  perIp: { proof: number; paste: number; live: number; letgo: number };
  /** Lifetime ceilings across the whole month, a backstop for the 300-credit Free plan. */
  lifetime: { ai: number; wakes: number };
  /** Set true to stop every live call at once (the static site keeps working). */
  paused: boolean;
}

const PER_IP = { proof: 6, paste: 3, live: 40, letgo: 3 };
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
/** A database touched less than this long ago is still awake, so a call costs no new window. */
export const AWAKE_MS = 4.5 * 60 * 1000;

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

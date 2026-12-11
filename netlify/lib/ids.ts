import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i

function secret(): string {
  const s = process.env.ID_SECRET;
  if (!s && process.env.NETLIFY_DEV !== "true" && process.env.VITEST !== "true") throw new Error("ID_SECRET is not set");
  return s ?? "dev-secret";
}

function randomChars(n: number): string {
  const bytes = randomBytes(n);
  let out = "";
  for (let i = 0; i < n; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

function check(kind: string, body: string): string {
  const mac = createHmac("sha256", secret()).update(`${kind}:${body}`).digest();
  return ALPHABET[mac[0] % ALPHABET.length] + ALPHABET[mac[1] % ALPHABET.length];
}

/** An unlisted id: 10 random characters and 2 check characters. */
export function newId(kind: "y" | "k"): string {
  const body = randomChars(10);
  return body + check(kind, body);
}

/** Refuse made-up ids before touching the database. */
export function validId(kind: "y" | "k", id: string): boolean {
  if (!/^[a-z0-9]{12}$/.test(id)) return false;
  return check(kind, id.slice(0, 10)) === id.slice(10);
}

/**
 * The one-time delete key for a keepsake: an HMAC of its id under the site secret. The database still stores only
 * its hash and checks it, but a made-up key can be refused here, before anything wakes the database.
 */
export function deleteToken(keepsakeId: string): string {
  return createHmac("sha256", secret()).update(`del:${keepsakeId}`).digest("base64url").slice(0, 24);
}

export function validDeleteToken(keepsakeId: string, token: string): boolean {
  const want = Buffer.from(deleteToken(keepsakeId));
  const got = Buffer.from(token);
  return got.length === want.length && timingSafeEqual(got, want);
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

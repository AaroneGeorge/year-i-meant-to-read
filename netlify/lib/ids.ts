import { createHash, createHmac, randomBytes } from "node:crypto";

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

export function newToken(): string {
  return randomBytes(18).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

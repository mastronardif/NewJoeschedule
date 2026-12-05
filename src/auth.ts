// Passwords, sign-in sessions and setup links. Passwords are kept only as scrypt hashes, and
// session and setup tokens only as SHA-256 hashes, so the database alone can't sign anyone in.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 200;
export const SESSION_DAYS = 30;
export const INVITE_DAYS = 7;
export const SESSION_COOKIE = "joeschedule_session";

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

// A made-up hash, checked when there's no such user, so a wrong email takes as long as a wrong password.
const NOBODY = await hashPassword(randomBytes(16).toString("hex"));

export async function checkPassword(password: string, stored: string | null) {
  const [kind, salt, hash] = (stored ?? NOBODY).split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scryptAsync(password, Buffer.from(salt, "base64"), expected.length);
  return timingSafeEqual(actual, expected) && stored !== null;
}

// A random token for a cookie or link, and the hash the database keeps of it.
export const newToken = () => randomBytes(32).toString("base64url");
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

export function readCookie(header: string | undefined, name: string) {
  for (const part of (header ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }
  return null;
}

// Wrong passwords: after 5 for one email, that email waits 15 minutes. Kept in memory, so a
// restart clears it, which is fine for a site this size.
export function loginLimiter(most = 5, minutes = 15) {
  const failures = new Map<string, { count: number; until: number }>();
  return {
    blocked(email: string) {
      const entry = failures.get(email);
      if (!entry) return false;
      if (Date.now() > entry.until) {
        failures.delete(email);
        return false;
      }
      return entry.count >= most;
    },
    failed(email: string) {
      const entry = failures.get(email);
      const fresh = !entry || Date.now() > entry.until;
      failures.set(email, { count: fresh ? 1 : entry.count + 1, until: Date.now() + minutes * 60_000 });
    },
    succeeded(email: string) {
      failures.delete(email);
    },
  };
}

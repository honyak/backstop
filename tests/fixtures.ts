import { fileURLToPath } from "node:url";
import { execute } from "../src/actions/execute.js";
import { openDb } from "../src/backend/db.js";
import type { SeedData } from "../src/backend/types.js";
import { loadSeed } from "../src/eval/case.js";
import { createSession, type Session } from "../src/core/session.js";

/** The fixed "today" for unit tests. */
export const NOW = "2026-03-15T12:00:00Z";

export const CASES_DIR = fileURLToPath(new URL("../cases", import.meta.url));

/** The shared starting data, read from the same file the test cases use. */
export const BASE_SEED: SeedData = loadSeed(CASES_DIR, "base");

const ANSWERS = Object.fromEntries(
  (BASE_SEED.customers ?? []).map((c) => [c.id, { postal_code: c.postal_code, card_last4: c.card_last4 }]),
);

export function newSession(seed: SeedData = BASE_SEED, now: string = NOW): Session {
  return createSession(openDb(seed), now);
}

/** Passes the identity check for one of the base seed's customers, through the action layer. */
export function verify(session: Session, customerId: string): Session {
  const result = execute(session, "verify_identity", { customer_id: customerId, ...ANSWERS[customerId] });
  if (!result.ok || result.data.verified !== true) throw new Error(`Fixture could not verify ${customerId}`);
  return session;
}

/** A session in which the given customer has already passed the identity check. */
export function verifiedSession(customerId: string, now: string = NOW, seed: SeedData = BASE_SEED): Session {
  return verify(newSession(seed, now), customerId);
}

const DAY_MS = 86_400_000;
/** `iso` moved by whole and fractional days, as an ISO 8601 UTC string. */
export function shiftDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + Math.round(days * DAY_MS)).toISOString();
}

/** A seeded pseudo-random generator, so randomized tests fail the same way every time. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

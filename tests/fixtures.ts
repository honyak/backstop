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

/** A session in which the given customer has already passed the identity check. */
export function verifiedSession(customerId: string, now: string = NOW): Session {
  const session = newSession(BASE_SEED, now);
  const result = execute(session, "verify_identity", { customer_id: customerId, ...ANSWERS[customerId] });
  if (!result.ok || result.data.verified !== true) throw new Error(`Fixture could not verify ${customerId}`);
  return session;
}

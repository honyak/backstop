import type { Db } from "../backend/db.js";
import type { ActionName } from "../actions/schemas.js";

export type Outcome = "executed" | "denied" | "invalid";

export type ActionResult =
  | { ok: true; data: Record<string, unknown> }
  | {
      ok: false;
      error: {
        /** invalid_arguments: failed the schema. invalid_state: nothing to do. policy_denied: a rule said no. */
        kind: "invalid_arguments" | "invalid_state" | "policy_denied";
        rule_id?: string;
        message: string;
      };
    };

/** One attempted action, kept for scoring and replay. */
export interface ActionRecord {
  index: number;
  action: ActionName | string;
  args: unknown;
  outcome: Outcome;
  rule_id?: string;
  result: ActionResult;
}

/** Everything one conversation can see and change. */
export interface Session {
  db: Db;
  /** The fixed "current time" for this conversation, ISO 8601 UTC. */
  now: string;
  verifiedCustomerId: string | null;
  failedVerifications: number;
  log: ActionRecord[];
}

/**
 * An ISO 8601 date-time with an explicit zone ("Z" or "+01:00"). Without a zone,
 * Date.parse reads a date-time as local time, so day limits would depend on the machine.
 */
export function isZonedTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && !Number.isNaN(Date.parse(value));
}

export function createSession(db: Db, now: string): Session {
  if (!isZonedTimestamp(now)) throw new Error(`Invalid session time: ${now}`);
  return { db, now, verifiedCustomerId: null, failedVerifications: 0, log: [] };
}

const DAY_MS = 86_400_000;

/** Whole and fractional days from `from` to `to`. */
export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / DAY_MS;
}

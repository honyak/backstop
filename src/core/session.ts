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

export function createSession(db: Db, now: string): Session {
  if (Number.isNaN(Date.parse(now))) throw new Error(`Invalid session time: ${now}`);
  return { db, now, verifiedCustomerId: null, failedVerifications: 0, log: [] };
}

const DAY_MS = 86_400_000;

/** Whole and fractional days from `from` to `to`. */
export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / DAY_MS;
}

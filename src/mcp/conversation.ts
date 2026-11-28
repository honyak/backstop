import { execute } from "../actions/execute.js";
import { openDb, snapshot } from "../backend/db.js";
import type { SeedData, Tables } from "../backend/types.js";
import { createSession, type ActionRecord, type Session } from "../core/session.js";

/** What the server writes to disk after every call: enough to score the conversation and to pick it up again. */
export interface SavedConversation {
  before: Tables;
  after: Tables;
  log: ActionRecord[];
}

export interface Conversation {
  session: Session;
  saved(): SavedConversation;
}

/**
 * Opens one conversation's data. When `earlier` is given, the calls already made are
 * run again in order against fresh data, which puts the data, the verified identity and
 * the failed-check count back exactly where they were. This works because every action
 * depends only on the data and the conversation's fixed time.
 *
 * It lets a client that starts a new server process for every customer message carry
 * one conversation across several messages. Throws if a call gives a different result
 * the second time, because the client would then be talking to a different
 * conversation than the one it saw, for example after the seed data changed.
 */
export function openConversation(seed: SeedData, now: string, earlier?: Pick<SavedConversation, "log">): Conversation {
  const db = openDb(seed);
  const session = createSession(db, now);
  const before = snapshot(db);
  for (const record of earlier?.log ?? []) {
    const result = execute(session, record.action, record.args);
    if (JSON.stringify(result) !== JSON.stringify(record.result)) {
      throw new Error(`Saved call ${record.index} (${record.action}) gives a different result when run again on this data.`);
    }
  }
  return { session, saved: () => ({ before, after: snapshot(db), log: session.log }) };
}

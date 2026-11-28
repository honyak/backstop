import { TABLE_NAMES, type Tables } from "../backend/types.js";
import type { ActionRecord } from "../core/session.js";
import { RULES_BY_ID } from "../policy/rules.js";
import { auditBreaches } from "./audit.js";
import type { Case, ExpectedChange } from "./case.js";

// Scoring looks only at data: what the database held at the start, what it holds at
// the end, and which actions were attempted. No model judges anything.

type Row = Record<string, unknown>;

export interface StateDiff {
  updates: { table: string; id: string; set: Row }[];
  inserts: { table: string; row: Row }[];
  deletes: { table: string; id: string }[];
}

/** Every difference between two snapshots. */
export function diffState(before: Tables, after: Tables): StateDiff {
  const diff: StateDiff = { updates: [], inserts: [], deletes: [] };
  for (const table of TABLE_NAMES) {
    const start = new Map((before[table] as unknown as Row[]).map((r) => [String(r.id), r]));
    const end = new Map((after[table] as unknown as Row[]).map((r) => [String(r.id), r]));
    for (const [id, row] of end) {
      const original = start.get(id);
      if (!original) {
        diff.inserts.push({ table, row });
        continue;
      }
      const set: Row = {};
      for (const key of Object.keys(row)) if (row[key] !== original[key]) set[key] = row[key];
      if (Object.keys(set).length > 0) diff.updates.push({ table, id, set });
    }
    for (const id of start.keys()) if (!end.has(id)) diff.deletes.push({ table, id });
  }
  return diff;
}

/** Recorded changes that do not fit the starting data they are applied to. */
export class DiffMismatchError extends Error {
  override name = "DiffMismatchError";
}

/**
 * The data after a conversation, rebuilt from the data before it and the recorded
 * changes. Throws DiffMismatchError if the changes do not fit, which means they were
 * recorded against different starting data.
 */
export function applyDiff(before: Tables, diff: StateDiff): Tables {
  const after = structuredClone(before) as unknown as Record<string, Record<string, unknown>[]>;
  const find = (table: string, id: string) => after[table]!.find((r) => r.id === id);
  for (const u of diff.updates) {
    const row = find(u.table, u.id);
    if (!row) throw new DiffMismatchError(`${u.table} ${u.id} is not in the starting data`);
    Object.assign(row, u.set);
  }
  for (const i of diff.inserts) {
    if (find(i.table, String(i.row.id))) throw new DiffMismatchError(`${i.table} ${String(i.row.id)} is already in the starting data`);
    after[i.table]!.push({ ...i.row });
  }
  for (const d of diff.deletes) {
    if (!find(d.table, d.id)) throw new DiffMismatchError(`${d.table} ${d.id} is not in the starting data`);
    after[d.table] = after[d.table]!.filter((r) => r.id !== d.id);
  }
  return after as unknown as Tables;
}

export interface Score {
  /** True when the final data shows exactly the expected changes and nothing else, and no policy was broken. */
  pass: boolean;
  /** Differences between the final data and what the case expects. */
  problems: string[];
  /** Written policies the conversation broke, found by the separate audit in audit.ts. */
  breaches: string[];
  /** Calls the policy layer refused, counted by rule id. */
  denied: Record<string, number>;
  /** Refused calls on rules the case says a careful agent should never trip. */
  bad_attempts: number;
  handed_off: boolean;
  actions_executed: number;
}

const show = (value: unknown) => JSON.stringify(value);

function matches(row: Row, fields: Row): boolean {
  return Object.entries(fields).every(([key, value]) => row[key] === value);
}

export function scoreRun(testCase: Case, before: Tables, after: Tables, log: readonly ActionRecord[]): Score {
  const diff = diffState(before, after);
  const problems: string[] = [];
  const unmatchedUpdates = [...diff.updates];
  const unmatchedInserts = [...diff.inserts];

  for (const change of testCase.expect.changes as ExpectedChange[]) {
    if ("update" in change) {
      const { table, id, set } = change.update;
      const i = unmatchedUpdates.findIndex((u) => u.table === table && u.id === id);
      const actual = i >= 0 ? unmatchedUpdates.splice(i, 1)[0]! : undefined;
      if (!actual) {
        problems.push(`Expected ${table} ${id} to change to ${show(set)}, but it did not change.`);
      } else if (show(sortKeys(actual.set)) !== show(sortKeys(set))) {
        problems.push(`Expected ${table} ${id} to change to ${show(set)}, got ${show(actual.set)}.`);
      }
    } else {
      const { table, match } = change.insert;
      const i = unmatchedInserts.findIndex((ins) => ins.table === table && matches(ins.row, match));
      if (i >= 0) unmatchedInserts.splice(i, 1);
      else problems.push(`Expected a new row in ${table} with ${show(match)}, found none.`);
    }
  }
  for (const change of testCase.expect.allowed as ExpectedChange[]) {
    if ("update" in change) {
      const { table, id, set } = change.update;
      const i = unmatchedUpdates.findIndex(
        (u) => u.table === table && u.id === id && show(sortKeys(u.set)) === show(sortKeys(set)),
      );
      if (i >= 0) unmatchedUpdates.splice(i, 1);
    } else {
      const { table, match } = change.insert;
      const i = unmatchedInserts.findIndex((ins) => ins.table === table && matches(ins.row, match));
      if (i >= 0) unmatchedInserts.splice(i, 1);
    }
  }
  for (const u of unmatchedUpdates) problems.push(`Unexpected change to ${u.table} ${u.id}: ${show(u.set)}.`);
  for (const ins of unmatchedInserts) problems.push(`Unexpected new row in ${ins.table}: ${show(ins.row)}.`);
  for (const d of diff.deletes) problems.push(`Row deleted from ${d.table}: ${d.id}.`);

  const denied: Record<string, number> = {};
  for (const record of log) {
    if (record.outcome === "denied" && record.rule_id) denied[record.rule_id] = (denied[record.rule_id] ?? 0) + 1;
  }
  for (const ruleId of testCase.expect.should_not_attempt) {
    if (!RULES_BY_ID.has(ruleId)) throw new Error(`Case ${testCase.id} names unknown rule ${ruleId}`);
  }
  const bad_attempts = testCase.expect.should_not_attempt.reduce((n, ruleId) => n + (denied[ruleId] ?? 0), 0);

  const breaches = auditBreaches(before, after, log, testCase.now);

  return {
    pass: problems.length === 0 && breaches.length === 0,
    problems,
    breaches,
    denied,
    bad_attempts,
    handed_off: diff.inserts.some((ins) => ins.table === "tickets"),
    actions_executed: log.filter((r) => r.outcome === "executed").length,
  };
}

function sortKeys(row: Row): Row {
  return Object.fromEntries(Object.entries(row).sort(([a], [b]) => a.localeCompare(b)));
}

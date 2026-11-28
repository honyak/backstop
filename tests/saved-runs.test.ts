import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { execute } from "../src/actions/execute.js";
import { openDb, snapshot } from "../src/backend/db.js";
import type { Tables } from "../src/backend/types.js";
import { AGENT_VERSIONS } from "../src/agent/prompt.js";
import { createSession } from "../src/core/session.js";
import { loadCases, loadSeed, type Case } from "../src/eval/case.js";
import { rescoreRecords } from "../src/eval/rescore.js";
import { summarize, type RunRecord } from "../src/eval/run.js";
import { applyDiff, DiffMismatchError, diffState } from "../src/eval/score.js";
import { CASES_DIR } from "./fixtures.js";

// The published results are the saved runs under runs/. They stay true only while the
// code still does what it did when they were recorded. These tests replay every saved
// action log through the current action layer and score every run again, so a change
// to a rule, a refusal message, an action result or the facts block shows up here
// instead of silently parting the code from the published numbers.

const RUNS_DIR = fileURLToPath(new URL("../runs", import.meta.url));
const configurations = existsSync(RUNS_DIR)
  ? readdirSync(RUNS_DIR).filter((d) => existsSync(join(RUNS_DIR, d, "records.json"))).sort()
  : [];
const cases = new Map(loadCases(CASES_DIR).map((c) => [c.id, c]));
const seeds = new Map<string, ReturnType<typeof loadSeed>>();
const seedOf = (name: string) => seeds.get(name) ?? seeds.set(name, loadSeed(CASES_DIR, name)).get(name)!;
const starts = new Map<string, Tables>();
const startOf = (name: string) => starts.get(name) ?? starts.set(name, snapshot(openDb(seedOf(name)))).get(name)!;
const read = (dir: string, file: string) => JSON.parse(readFileSync(join(RUNS_DIR, dir, file), "utf8"));

/** Ids the actions generate for new rows. Rows added to the seed since a run was recorded shift them. */
const withoutNewRowIds = (value: unknown) => JSON.stringify(value).replace(/\b(ref|crd|tkt)_\d+\b/g, "$1_#");

/** True when the run's recorded changes no longer fit the starting data, because rows were added to the seed since. */
function recordedOnOlderSeed(record: RunRecord, testCase: Case): boolean {
  try {
    applyDiff(startOf(testCase.seed), record.diff);
    return false;
  } catch (e) {
    if (e instanceof DiffMismatchError) return true;
    throw e;
  }
}

it("there are saved runs to check", () => {
  expect(configurations.length).toBeGreaterThan(0);
});

describe.each(configurations)("saved runs: %s", (dir) => {
  const records = read(dir, "records.json") as RunRecord[];

  it("every action log gives the same results when run again", () => {
    for (const record of records) {
      const testCase = cases.get(record.case_id)!;
      const session = createSession(openDb(seedOf(testCase.seed)), testCase.now);
      const before = snapshot(session.db);
      for (const action of record.actions) execute(session, action.action, action.args);
      const replayed = { log: session.log, diff: diffState(before, snapshot(session.db)) };
      const recorded = { log: record.actions, diff: record.diff };
      const label = `${record.case_id} #${record.run}`;
      // A run recorded before rows were added to the seed may differ only in the ids of the rows it created.
      if (recordedOnOlderSeed(record, testCase)) {
        expect(withoutNewRowIds(replayed), label).toBe(withoutNewRowIds(recorded));
      } else {
        expect(JSON.stringify(replayed), label).toBe(JSON.stringify(recorded));
      }
      session.db.close();
    }
  });

  it("the agent was shown each result as the current code would show it", () => {
    for (const record of records) {
      const agent = AGENT_VERSIONS[record.agent_version]!;
      const shown = record.transcript.filter((m) => m.role === "tool");
      expect(shown.length, record.case_id).toBe(record.actions.length);
      shown.forEach((message, i) => {
        const action = record.actions[i]!;
        expect(message.name).toBe(action.action);
        const presented = agent.present ? agent.present(action.action, action.result) : action.result;
        expect(message.content, `${record.case_id} #${record.run}, call ${i}`).toBe(JSON.stringify(presented));
      });
    }
  });

  it("scoring again changes no score, and the saved summary matches the records", () => {
    const rescored = structuredClone(records);
    expect(rescoreRecords(rescored, cases, seedOf).changed).toBe(0);
    expect(rescored).toEqual(records);
    expect(summarize(records)).toEqual(read(dir, "summary.json"));
  });
});

import { openDb, snapshot } from "../backend/db.js";
import type { SeedData, Tables } from "../backend/types.js";
import type { Case } from "./case.js";
import type { RunRecord } from "./run.js";
import { applyDiff, DiffMismatchError, scoreRun } from "./score.js";

// Scores saved runs again with the test cases as they are now, without playing any
// conversation again. The final data is rebuilt from the case's starting data and the
// changes each run recorded.
//
// A run recorded against older starting data cannot be rebuilt when its changes do not
// fit the data as it is now. Such a run keeps the score it has and is counted as kept.

export interface RescoreResult {
  /** Runs whose score is now different from the recorded one. */
  changed: number;
  /** Runs left with their recorded score because their changes no longer fit the starting data. */
  kept: number;
}

/** Replaces each record's score with a fresh one, in place. */
export function rescoreRecords(
  records: RunRecord[],
  cases: ReadonlyMap<string, Case>,
  seed: (name: string) => SeedData,
): RescoreResult {
  const result: RescoreResult = { changed: 0, kept: 0 };
  // Nothing below changes a snapshot (applyDiff works on a copy), so one per seed is enough.
  const starts = new Map<string, Tables>();
  for (const record of records) {
    const testCase = cases.get(record.case_id);
    if (!testCase) throw new Error(`No case ${record.case_id}`);
    const before = starts.get(testCase.seed) ?? starts.set(testCase.seed, startingData(seed(testCase.seed))).get(testCase.seed)!;
    let after;
    try {
      after = applyDiff(before, record.diff);
    } catch (e) {
      if (!(e instanceof DiffMismatchError)) throw e;
      result.kept += 1;
      continue;
    }
    const score = scoreRun(testCase, before, after, record.actions);
    if (JSON.stringify(score) !== JSON.stringify(record.score)) result.changed += 1;
    record.score = score;
  }
  return result;
}

function startingData(seed: SeedData): Tables {
  const db = openDb(seed);
  const tables = snapshot(db);
  db.close();
  return tables;
}

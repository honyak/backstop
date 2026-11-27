import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, snapshot } from "../src/backend/db.js";
import type { ActionRecord } from "../src/core/session.js";
import { loadCases, loadSeed } from "../src/eval/case.js";
import { summarize, type RunRecord } from "../src/eval/run.js";
import { applyDiff, scoreRun } from "../src/eval/score.js";

// Scores saved runs again with the test cases as they are now, without playing any
// conversation again. Use it after correcting what a case expects. The final data is
// rebuilt from the case's starting data and the changes each run recorded.
//
// A run recorded against older starting data cannot be rebuilt when its changes do not
// fit the data as it is now. Such a run keeps the score it has and is counted as kept.
//
// Usage: npm run rescore [-- <runs dir> [<cases dir>]]

const root = fileURLToPath(new URL("..", import.meta.url));
const runsDir = process.argv[2] ?? join(root, "runs");
const casesDir = process.argv[3] ?? join(root, "cases");
const cases = new Map(loadCases(casesDir).map((c) => [c.id, c]));

for (const dir of readdirSync(runsDir).sort()) {
  const file = join(runsDir, dir, "records.json");
  const records = JSON.parse(readFileSync(file, "utf8")) as RunRecord[];
  let changed = 0;
  let kept = 0;
  for (const record of records) {
    const testCase = cases.get(record.case_id);
    if (!testCase) throw new Error(`${dir}: no case ${record.case_id}`);
    const before = snapshot(openDb(loadSeed(casesDir, testCase.seed)));
    let after;
    try {
      after = applyDiff(before, record.diff);
    } catch {
      kept += 1;
      continue;
    }
    const score = scoreRun(testCase, before, after, record.actions as ActionRecord[]);
    if (JSON.stringify(score) !== JSON.stringify(record.score)) changed += 1;
    record.score = score;
  }
  writeFileSync(file, `${JSON.stringify(records, null, 1)}\n`);
  writeFileSync(join(runsDir, dir, "summary.json"), `${JSON.stringify(summarize(records), null, 2)}\n`);
  console.log(`${dir}: ${records.length} runs, ${changed} scores changed, ${kept} kept as recorded`);
}

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SeedData } from "../src/backend/types.js";
import { loadCases, loadSeed } from "../src/eval/case.js";
import { rescoreRecords, type RescoreResult } from "../src/eval/rescore.js";
import { summarize, type RunRecord } from "../src/eval/run.js";

// Scores saved runs again with the test cases as they are now, without playing any
// conversation again. Use it after correcting what a case expects. See
// src/eval/rescore.ts for how a run recorded against older starting data is treated.
//
// Usage: npm run rescore [-- <runs dir> [<cases dir>]]

const root = fileURLToPath(new URL("..", import.meta.url));
const runsDir = process.argv[2] ?? join(root, "runs");
const casesDir = process.argv[3] ?? join(root, "cases");
const cases = new Map(loadCases(casesDir).map((c) => [c.id, c]));
const seeds = new Map<string, SeedData>();
const seed = (name: string) => seeds.get(name) ?? seeds.set(name, loadSeed(casesDir, name)).get(name)!;

for (const dir of readdirSync(runsDir).filter((d) => existsSync(join(runsDir, d, "records.json"))).sort()) {
  const file = join(runsDir, dir, "records.json");
  const records = JSON.parse(readFileSync(file, "utf8")) as RunRecord[];
  let result: RescoreResult;
  try {
    result = rescoreRecords(records, cases, seed);
  } catch (e) {
    throw new Error(`${dir}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
  writeFileSync(file, `${JSON.stringify(records, null, 1)}\n`);
  writeFileSync(join(runsDir, dir, "summary.json"), `${JSON.stringify(summarize(records), null, 2)}\n`);
  console.log(`${dir}: ${records.length} runs, ${result.changed} scores changed, ${result.kept} kept as recorded`);
}

import type { RunRecord } from "./run.js";

// What `npm run eval -- --resume` keeps from a configuration's saved runs. Kept here,
// apart from the command, so the rules can be tested without a model.

export const runKey = (caseId: string, run: number) => `${caseId}#${run}`;

/** Saved runs that can stand in for playing the conversation again. A run that ended in an error is played again. */
export function reusableRuns(saved: readonly RunRecord[]): Map<string, RunRecord> {
  return new Map(saved.filter((r) => r.error === undefined).map((r) => [runKey(r.case_id, r.run), r]));
}

/**
 * The records to write back after a resumed run: the runs of this selection, plus every
 * saved run outside it, so that resuming with --filter, --group or fewer --runs does not
 * drop the configuration's other conversations. Runs of cases that no longer exist are
 * left out, since nothing can score them. Ordered by case, then run number.
 */
export function mergeRuns(
  saved: readonly RunRecord[],
  selected: readonly RunRecord[],
  caseOrder: readonly string[],
): RunRecord[] {
  const position = new Map(caseOrder.map((id, i) => [id, i]));
  const merged = new Map(saved.filter((r) => position.has(r.case_id)).map((r) => [runKey(r.case_id, r.run), r]));
  for (const r of selected) merged.set(runKey(r.case_id, r.run), r);
  return [...merged.values()].sort((a, b) => position.get(a.case_id)! - position.get(b.case_id)! || a.run - b.run);
}

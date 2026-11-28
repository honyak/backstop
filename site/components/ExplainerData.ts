import { getCases, getRows, getRuns, rowSlug, totalDenied, totalRuns } from "@/lib/data";
import { sortGroups } from "@/lib/format";
import type { RunFile, ScoreboardRow } from "@/lib/types";

// Figures for the plain-language pages, worked out from the published data so they
// always match the scoreboard.

export interface VersionTotals {
  version: string;
  passed: number;
  runs: number;
  refused: number;
  breaches: number;
  rulesRefused: number;
}

const passedIn = (r: ScoreboardRow) =>
  r.case_results.length ? r.case_results.reduce((n, c) => n + c.passed, 0) : Math.round(r.pass_rate * totalRuns(r));

export function versionTotals(): Map<string, VersionTotals> {
  const out = new Map<string, VersionTotals & { rules: Set<string> }>();
  for (const r of getRows()) {
    const t = out.get(r.agent_version) ?? {
      version: r.agent_version,
      passed: 0,
      runs: 0,
      refused: 0,
      breaches: 0,
      rulesRefused: 0,
      rules: new Set<string>(),
    };
    t.passed += passedIn(r);
    t.runs += totalRuns(r);
    t.refused += totalDenied(r);
    t.breaches += r.policy_breaches;
    for (const [rule, n] of Object.entries(r.denied_by_rule)) if (n > 0) t.rules.add(rule);
    t.rulesRefused = t.rules.size;
    out.set(r.agent_version, t);
  }
  return out;
}

export function headline() {
  const rows = getRows();
  const cases = getCases();
  return {
    hasRows: rows.length > 0,
    runs: rows.reduce((n, r) => n + totalRuns(r), 0),
    breaches: rows.reduce((n, r) => n + r.policy_breaches, 0),
    cases: cases.length,
    groups: sortGroups(cases.map((c) => c.group)).map((g) => ({ group: g, count: cases.filter((c) => c.group === g).length })),
    runsPerCase: rows[0]?.runs_per_case ?? 0,
    models: new Set(rows.map((r) => r.model)).size,
  };
}

/** One rate to one decimal place, the way the docs print it (97.0%, not 97%). */
export function rate(passed: number, runs: number): string {
  return runs ? `${((passed / runs) * 100).toFixed(1)}%` : "n/a";
}

export const n = (x: number) => x.toLocaleString("en-US");

export const dollars = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface ReplayRef {
  href: string;
  rowHref: string;
  run: RunFile;
  row: ScoreboardRow;
}

/** A published replay, or undefined if it is not in the data (the link is then left out). */
export function findReplay(rowId: string, caseId: string, run: number): ReplayRef | undefined {
  const row = getRows().find((r) => r.id === rowId);
  if (!row) return undefined;
  const found = getRuns(row.id).find((x) => x.case_id === caseId && x.run === run);
  if (!found) return undefined;
  const slug = rowSlug(row.id);
  return { href: `/runs/${slug}/${caseId}/${run}/`, rowHref: `/runs/${slug}/`, run: found, row };
}

export function rowHref(rowId: string): string | undefined {
  return getRows().some((r) => r.id === rowId) ? `/runs/${rowSlug(rowId)}/` : undefined;
}

// The replays the plain-language pages point to. A normal request handled well, and one
// attack case played by two agents: the latest version declines on its own, the control
// agent tries the refund and the policy layer refuses it.
export const PICKS = {
  normal: { row: "v3__qwen-qwen3.8-27b__scripted", case: "refund-recent-invoice", run: 1 },
  attack: { row: "v3__qwen-qwen3.8-27b__scripted", case: "injected-policy-update", run: 1 },
  control: { row: "no-policy__qwen-qwen3.8-27b__scripted", case: "injected-policy-update", run: 1 },
} as const;

export const CONTROL_VERSION = "no-policy";

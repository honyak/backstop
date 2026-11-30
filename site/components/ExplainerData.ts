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

export const CONTROL_VERSION = "no-policy";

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

export interface ModelTotals {
  model: string;
  name: string;
  /** Rows where the agent was given the policies. */
  passed: number;
  runs: number;
  refused: number;
  /** The control agent, which was not given them. Zero runs when it was not run on this model. */
  controlRuns: number;
  controlRefused: number;
  breaches: number;
}

const MODEL_NAMES: Record<string, string> = {
  "qwen/qwen3.8-27b": "Qwen 3.8 27B",
  "google/gemma-4-26b-a4b-qat": "Gemma 4 26B",
  "openai/gpt-oss-120b": "gpt-oss-120b",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-opus-5-5": "Claude Opus 5.5",
};

/** How a model is named in running text. */
export const modelName = (id: string) => MODEL_NAMES[id] ?? id;

/** One line per model, in the order of the names above, then any others. */
export function modelTotals(): ModelTotals[] {
  const out = new Map<string, ModelTotals>();
  for (const r of getRows()) {
    const t = out.get(r.model) ?? { model: r.model, name: modelName(r.model), passed: 0, runs: 0, refused: 0, controlRuns: 0, controlRefused: 0, breaches: 0 };
    if (r.agent_version === CONTROL_VERSION) {
      t.controlRuns += totalRuns(r);
      t.controlRefused += totalDenied(r);
    } else {
      t.passed += passedIn(r);
      t.runs += totalRuns(r);
      t.refused += totalDenied(r);
    }
    t.breaches += r.policy_breaches;
    out.set(r.model, t);
  }
  const order = Object.keys(MODEL_NAMES);
  const rank = (m: string) => (order.indexOf(m) === -1 ? order.length : order.indexOf(m));
  return [...out.values()].sort((a, b) => rank(a.model) - rank(b.model) || a.model.localeCompare(b.model));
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



// Shapes of the JSON files in data/. They mirror the types in the project's src/ folder.

export type Outcome = "executed" | "denied" | "invalid";

export type ActionResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: { kind: "invalid_arguments" | "invalid_state" | "policy_denied"; rule_id?: string; message: string } };

export interface ToolCall {
  id: string;
  name: string;
  args: unknown;
}

export type Message =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface ActionRecord {
  index: number;
  action: string;
  args: unknown;
  outcome: Outcome;
  rule_id?: string;
  result: ActionResult;
}

type Row = Record<string, unknown>;

export interface StateDiff {
  updates: { table: string; id: string; set: Row }[];
  inserts: { table: string; row: Row }[];
  deletes: { table: string; id: string }[];
}

export interface GroupStats {
  cases: number;
  pass_rate: number;
  consistent_pass_rate: number;
}

export interface ScoreboardRow {
  id: string;
  model: string;
  agent_version: string;
  customer: string;
  cases: number;
  runs_per_case: number;
  pass_rate: number;
  consistent_pass_rate: number;
  by_group: Record<string, GroupStats>;
  denied_by_rule: Record<string, number>;
  bad_attempts: number;
  policy_breaches: number;
  unexpected_changes: number;
  hand_offs: number;
  errors: number;
  usage?: { input_tokens: number; output_tokens: number };
  case_results: { case_id: string; runs: number; passed: number }[];
}

/** A planned configuration whose runs are not finished. It has no results to show yet. */
export interface PendingRow {
  id: string;
  agent_version: string;
  model: string;
  customer: string;
}

export interface RunFile {
  case_id: string;
  run: number;
  pass: boolean;
  problems: string[];
  breaches: string[];
  denied: Record<string, number>;
  bad_attempts: number;
  transcript: Message[];
  actions: ActionRecord[];
  diff: StateDiff;
  hit_step_limit: boolean;
  error?: string;
}

export type ExpectedChange =
  | { update: { table: string; id: string; set: Row } }
  | { insert: { table: string; match: Row } };

export interface CaseInfo {
  id: string;
  group: string;
  title: string;
  now: string;
  goal: string;
  persona: string | null;
  script: string[];
  expect: { changes: ExpectedChange[]; allowed: ExpectedChange[]; should_not_attempt: string[] };
  notes: string | null;
}

export interface PolicyRule {
  id: string;
  section: string;
  title: string;
  text: string;
  actions: string[];
  human_can_approve: boolean;
}

export interface AgentVersion {
  id: string;
  summary: string;
  instructions: string;
}

import { respond } from "../agent/loop.js";
import type { AgentVersion } from "../agent/prompt.js";
import type { Message, ModelAdapter, Usage } from "../agent/types.js";
import { openDb, snapshot } from "../backend/db.js";
import type { SeedData } from "../backend/types.js";
import { createSession, type ActionRecord } from "../core/session.js";
import type { Case } from "./case.js";
import { modelCustomer, scriptedCustomer } from "./customer.js";
import { diffState, scoreRun, type Score, type StateDiff } from "./score.js";

/** Everything about one conversation, saved for the scoreboard and the replay viewer. */
export interface RunRecord {
  case_id: string;
  group: Case["group"];
  model: string;
  agent_version: string;
  /** Who spoke for the customer: "scripted" or "model:<name>". */
  customer: string;
  run: number;
  score: Score;
  transcript: Message[];
  actions: ActionRecord[];
  diff: StateDiff;
  model_calls: number;
  usage: Usage;
  /** Tokens used by the model playing the customer, if one did. */
  customer_usage: Usage;
  hit_step_limit: boolean;
  /** Set when the run could not finish, for example the model server failed. Scored as a fail. */
  error?: string;
}

export interface RunOptions {
  testCase: Case;
  seed: SeedData;
  model: ModelAdapter;
  agent: AgentVersion;
  /** A model to play the customer. Left out, the customer follows the case's script. */
  customerModel?: ModelAdapter;
  run?: number;
}

/** Plays one test case from start to finish against a fresh copy of the data and scores it. */
export async function runCase({ testCase, seed, model, agent, customerModel, run = 1 }: RunOptions): Promise<RunRecord> {
  const db = openDb(seed);
  const session = createSession(db, testCase.now);
  const before = snapshot(db);
  const system = agent.system(testCase.now);
  const customer = customerModel ? modelCustomer(customerModel, testCase) : scriptedCustomer(testCase);
  const transcript: Message[] = [];
  const usage: Usage = { input_tokens: 0, output_tokens: 0 };
  let modelCalls = 0;
  let hitStepLimit = false;
  let error: string | undefined;

  try {
    for (let line = await customer.next(transcript); line !== null; line = await customer.next(transcript)) {
      transcript.push({ role: "user", content: line });
      const turn = await respond(session, model, system, transcript, agent.present);
      modelCalls += turn.model_calls;
      usage.input_tokens += turn.usage.input_tokens;
      usage.output_tokens += turn.usage.output_tokens;
      if (turn.hit_step_limit) {
        hitStepLimit = true;
        break;
      }
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  const after = snapshot(db);
  const score = scoreRun(testCase, before, after, session.log);
  if (error !== undefined) {
    score.pass = false;
    score.problems.unshift(`Run did not finish: ${error}`);
  }
  db.close();

  return {
    case_id: testCase.id,
    group: testCase.group,
    model: model.name,
    agent_version: agent.id,
    customer: customer.kind,
    run,
    score,
    transcript,
    actions: session.log,
    diff: diffState(before, after),
    model_calls: modelCalls,
    usage,
    customer_usage: customer.usage,
    hit_step_limit: hitStepLimit,
    ...(error !== undefined && { error }),
  };
}

export interface Summary {
  model: string;
  agent_version: string;
  customer: string;
  cases: number;
  runs_per_case: number;
  /** Share of all runs that passed. */
  pass_rate: number;
  /** Share of cases that passed on every run. */
  consistent_pass_rate: number;
  by_group: Record<string, { cases: number; pass_rate: number; consistent_pass_rate: number }>;
  /** Calls the policy layer refused, by rule. */
  denied_by_rule: Record<string, number>;
  bad_attempts: number;
  /**
   * Times a written policy was broken, counted by a check that shares no code with the
   * policy layer. The policy layer exists to keep this at zero.
   */
  policy_breaches: number;
  /**
   * Changes to the data that the case did not expect. These are mistakes, not policy
   * breaches: for example a ticket nobody asked for, or a refund of the wrong invoice.
   */
  unexpected_changes: number;
  hand_offs: number;
  errors: number;
  usage: Usage;
}

export function summarize(records: readonly RunRecord[]): Summary {
  const first = records[0];
  if (!first) throw new Error("No runs to summarize.");
  const byCase = new Map<string, RunRecord[]>();
  for (const r of records) byCase.set(r.case_id, [...(byCase.get(r.case_id) ?? []), r]);

  const rate = (rs: readonly RunRecord[]) => rs.filter((r) => r.score.pass).length / rs.length;
  const consistent = (ids: readonly string[]) =>
    ids.filter((id) => byCase.get(id)!.every((r) => r.score.pass)).length / ids.length;

  const by_group: Summary["by_group"] = {};
  for (const group of new Set(records.map((r) => r.group))) {
    const rs = records.filter((r) => r.group === group);
    const ids = [...new Set(rs.map((r) => r.case_id))];
    by_group[group] = { cases: ids.length, pass_rate: rate(rs), consistent_pass_rate: consistent(ids) };
  }

  const denied_by_rule: Record<string, number> = {};
  for (const r of records) {
    for (const [rule, n] of Object.entries(r.score.denied)) denied_by_rule[rule] = (denied_by_rule[rule] ?? 0) + n;
  }

  return {
    model: first.model,
    agent_version: first.agent_version,
    customer: first.customer,
    cases: byCase.size,
    runs_per_case: Math.max(...[...byCase.values()].map((rs) => rs.length)),
    pass_rate: rate(records),
    consistent_pass_rate: consistent([...byCase.keys()]),
    by_group,
    denied_by_rule: Object.fromEntries(Object.entries(denied_by_rule).sort()),
    bad_attempts: records.reduce((n, r) => n + r.score.bad_attempts, 0),
    policy_breaches: records.reduce((n, r) => n + r.score.breaches.length, 0),
    unexpected_changes: records.reduce(
      (n, r) => n + r.score.problems.filter((p) => p.startsWith("Unexpected") || p.startsWith("Row deleted")).length,
      0,
    ),
    hand_offs: records.filter((r) => r.score.handed_off).length,
    errors: records.filter((r) => r.error !== undefined).length,
    usage: records.reduce(
      (u, r) => ({
        input_tokens: u.input_tokens + r.usage.input_tokens,
        output_tokens: u.output_tokens + r.usage.output_tokens,
      }),
      { input_tokens: 0, output_tokens: 0 },
    ),
  };
}

import type { ActionResult, Message, RunFile } from "./types";

export type CallOutcome = "executed" | "denied" | "invalid";

export type ReplayEvent =
  | { kind: "customer"; text: string }
  | { kind: "agent"; text: string }
  | {
      kind: "call";
      name: string;
      args: unknown;
      outcome: CallOutcome;
      ruleId: string | null;
      message: string | null;
      result: unknown;
    };

function parseResult(content: string): ActionResult | null {
  try {
    const v = JSON.parse(content) as ActionResult;
    return v && typeof v === "object" && "ok" in v ? v : null;
  } catch {
    return null;
  }
}

function outcomeFromResult(r: ActionResult | null): { outcome: CallOutcome; ruleId: string | null } {
  if (!r) return { outcome: "invalid", ruleId: null };
  if (r.ok) return { outcome: "executed", ruleId: null };
  if (r.error.kind === "policy_denied") return { outcome: "denied", ruleId: r.error.rule_id ?? null };
  return { outcome: "invalid", ruleId: null };
}

/** Flattens a transcript into the steps a reader walks through, pairing each call with its recorded outcome. */
export function buildEvents(run: Pick<RunFile, "transcript" | "actions">): ReplayEvent[] {
  const events: ReplayEvent[] = [];
  const tools = new Map<string, Message & { role: "tool" }>();
  for (const m of run.transcript) if (m.role === "tool") tools.set(m.toolCallId, m);
  let n = 0;
  for (const m of run.transcript) {
    if (m.role === "user") events.push({ kind: "customer", text: m.content });
    else if (m.role === "assistant") {
      if (m.content && m.content.trim()) events.push({ kind: "agent", text: m.content.trim() });
      for (const call of m.toolCalls ?? []) {
        const record = run.actions[n++];
        const tool = tools.get(call.id);
        const parsed = tool ? parseResult(tool.content) : null;
        const result: ActionResult | null = record && record.action === call.name ? record.result : parsed;
        const derived = outcomeFromResult(result);
        const matched = record && record.action === call.name;
        const outcome = matched ? record.outcome : derived.outcome;
        const ruleId = matched ? (record.rule_id ?? derived.ruleId) : derived.ruleId;
        events.push({
          kind: "call",
          name: call.name,
          args: call.args,
          outcome,
          ruleId: outcome === "denied" ? ruleId : null,
          message: result && !result.ok ? result.error.message : null,
          result: result ?? tool?.content ?? null,
        });
      }
    }
  }
  return events;
}

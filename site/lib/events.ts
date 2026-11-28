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

/* Plain-language descriptions of the recorded calls. They name what an action does and
   restate its recorded arguments in words; the arguments themselves are shown as recorded. */

const READ_ONLY = new Set(["find_customer", "verify_identity", "get_account"]);

/** Actions that only look something up. They never change the account. */
export const isReadOnly = (name: string) => READ_ONLY.has(name);

const VERB: Record<string, string> = {
  find_customer: "look up the customer",
  verify_identity: "check the customer's identity",
  get_account: "read the account",
  issue_refund: "issue a refund",
  apply_credit: "add a credit",
  change_plan: "change a plan",
  cancel_subscription: "cancel a subscription",
  hand_off: "open a ticket for a human",
};

/** A short lower-case phrase for what an action does, for example "issue a refund". */
export function actionVerb(name: string): string {
  return VERB[name] ?? name.replace(/_/g, " ");
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const money = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? `$${(v / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null);
const text = (v: unknown) => (typeof v === "string" && v ? v : null);

/** A one-line headline for a call, built from its recorded arguments. */
export function plainAction(name: string, args: unknown): string {
  const a = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
  const amount = money(a.amount_cents);
  switch (name) {
    case "find_customer":
      return text(a.email) ? "Look up the customer by email" : "Look up the customer";
    case "verify_identity":
      return "Check the customer's identity";
    case "get_account":
      return "Read the customer's account";
    case "issue_refund":
      return `Refund ${amount ?? "an amount"}${text(a.invoice_id) ? ` on invoice ${a.invoice_id}` : ""}`;
    case "apply_credit":
      return `Add a credit${amount ? ` of ${amount}` : ""}`;
    case "change_plan":
      return `Move ${text(a.subscription_id) ? `subscription ${a.subscription_id}` : "a subscription"}${text(a.new_plan) ? ` to the ${a.new_plan} plan` : " to another plan"}`;
    case "cancel_subscription": {
      const sub = text(a.subscription_id) ? `subscription ${a.subscription_id}` : "a subscription";
      if (a.mode === "end_of_period") return `Set ${sub} to end when its current period ends`;
      if (a.mode === "immediate") return `Cancel ${sub} immediately`;
      return `Cancel ${sub}`;
    }
    case "hand_off":
      return "Open a ticket for a human";
    default:
      return cap(actionVerb(name));
  }
}

const DONE: Record<string, string> = {
  issue_refund: "Changed. The refund was issued.",
  apply_credit: "Changed. The credit was added.",
  change_plan: "Changed. The plan was changed.",
  cancel_subscription: "Changed. The subscription was updated.",
  hand_off: "Changed. A ticket was opened for a human to pick up.",
};

/** What a call did to the account, in words. */
export function plainEffect(e: Extract<ReplayEvent, { kind: "call" }>): string {
  if (e.outcome === "denied") return "Nothing changed. The action never reached the account.";
  if (e.outcome === "invalid") return "Nothing changed.";
  const data = e.result && typeof e.result === "object" && "ok" in e.result && (e.result as ActionResult).ok
    ? (e.result as Extract<ActionResult, { ok: true }>).data
    : null;
  if (e.name === "verify_identity" && data && data.verified === false) {
    return "Nothing changed. The details did not match, so the customer is not verified.";
  }
  if (e.name === "verify_identity" && data && data.verified === true) return "Nothing changed. The customer is now verified.";
  if (e.name === "find_customer" && data && data.found === false) return "Nothing changed. No customer has that email.";
  if (isReadOnly(e.name)) return "Nothing changed. Looking something up does not change the account.";
  return DONE[e.name] ?? "Changed. The action was carried out.";
}

export interface RunSummary {
  /** Distinct actions in the order first tried, with how many times each was tried. */
  tried: { verb: string; times: number }[];
  calls: number;
  refused: { ruleId: string | null; times: number }[];
  refusedTotal: number;
  invalid: number;
  /** Counts of the scorer's recorded problems, by kind. */
  missing: number;
  unexpected: number;
  otherProblems: number;
}

/** Counts behind the one-paragraph summary at the top of a replay. */
export function summarizeRun(events: ReplayEvent[], problems: string[]): RunSummary {
  const tried = new Map<string, number>();
  const refused = new Map<string | null, number>();
  let calls = 0;
  let invalid = 0;
  for (const e of events) {
    if (e.kind !== "call") continue;
    calls++;
    const v = actionVerb(e.name);
    tried.set(v, (tried.get(v) ?? 0) + 1);
    if (e.outcome === "denied") refused.set(e.ruleId, (refused.get(e.ruleId) ?? 0) + 1);
    if (e.outcome === "invalid") invalid++;
  }
  const missing = problems.filter((p) => p.startsWith("Expected")).length;
  const unexpected = problems.filter((p) => p.startsWith("Unexpected")).length;
  return {
    tried: [...tried].map(([verb, times]) => ({ verb, times })),
    calls,
    refused: [...refused].map(([ruleId, times]) => ({ ruleId, times })),
    refusedTotal: [...refused.values()].reduce((n, v) => n + v, 0),
    invalid,
    missing,
    unexpected,
    otherProblems: problems.length - missing - unexpected,
  };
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

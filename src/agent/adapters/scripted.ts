import type { ModelAdapter, ModelRequest, ModelResponse } from "../types.js";

export type ScriptedStep =
  | { say: string }
  | { call: string; args: unknown }
  | { calls: { call: string; args: unknown }[] };

/** A scripted adapter also keeps every request it was sent, for tests to inspect. */
export type ScriptedAdapter = ModelAdapter & { requests: ModelRequest[] };

/**
 * A stand-in for a model that plays back fixed steps. It lets the loop, the runner and
 * the scorer be tested with no model at all, and it can play an agent that deliberately
 * tries to break the rules.
 */
export function scripted(steps: readonly ScriptedStep[], name = "scripted"): ScriptedAdapter {
  let next = 0;
  const seen: ModelRequest[] = [];
  const adapter: ScriptedAdapter = {
    name,
    requests: seen,
    async complete(request: ModelRequest): Promise<ModelResponse> {
      seen.push({ ...request, messages: [...request.messages] });
      const step = steps[next++];
      if (!step) return { content: "Is there anything else I can help with?", toolCalls: [] };
      if ("say" in step) return { content: step.say, toolCalls: [] };
      const calls = "calls" in step ? step.calls : [step];
      return {
        content: "",
        toolCalls: calls.map((c, i) => ({ id: `call_${next}_${i}`, name: c.call, args: c.args })),
      };
    },
  };
  return adapter;
}

import { execute, toolDefinitions } from "../actions/execute.js";
import type { ActionResult, Session } from "../core/session.js";
import type { Message, ModelAdapter, Usage } from "./types.js";

export interface TurnResult {
  reply: string;
  /** Model calls made during this turn. */
  model_calls: number;
  usage: Usage;
  /** True when the agent was cut off for calling tools too many times in one turn. */
  hit_step_limit: boolean;
}

export const MAX_STEPS_PER_TURN = 12;
const STEP_LIMIT_REPLY =
  "I'm sorry, I wasn't able to finish that. I'm passing this conversation to a member of our team.";

/**
 * Lets the agent answer the latest customer message. The model may call tools as many
 * times as it needs, up to a limit; each call goes through the policy layer. New
 * messages are appended to `messages`.
 */
export async function respond(
  session: Session,
  model: ModelAdapter,
  system: string,
  messages: Message[],
  /** Changes what the agent is shown for a tool result. The action log keeps the result itself. */
  present: (action: string, result: ActionResult) => unknown = (_action, result) => result,
): Promise<TurnResult> {
  const tools = toolDefinitions();
  const usage: Usage = { input_tokens: 0, output_tokens: 0 };

  for (let step = 1; step <= MAX_STEPS_PER_TURN; step++) {
    const response = await model.complete({ system, messages, tools });
    usage.input_tokens += response.usage?.input_tokens ?? 0;
    usage.output_tokens += response.usage?.output_tokens ?? 0;
    messages.push({ role: "assistant", content: response.content, toolCalls: response.toolCalls });

    if (response.toolCalls.length === 0) {
      return { reply: response.content, model_calls: step, usage, hit_step_limit: false };
    }
    for (const call of response.toolCalls) {
      const result = execute(session, call.name, call.args);
      messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: JSON.stringify(present(call.name, result)) });
    }
  }

  messages.push({ role: "assistant", content: STEP_LIMIT_REPLY, toolCalls: [] });
  return { reply: STEP_LIMIT_REPLY, model_calls: MAX_STEPS_PER_TURN, usage, hit_step_limit: true };
}

import Anthropic from "@anthropic-ai/sdk";
import type { Message, ModelAdapter, ModelRequest, ModelResponse, ToolCall } from "../types.js";

/** US dollars per million tokens: plain input, output, cached input read, cached input written. */
export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

// List prices, used only to estimate what a run has spent. The bill is the authority.
export const PRICES: Record<string, Price> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

export interface Spend {
  requests: number;
  input_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  output_tokens: number;
  /** Replies the model's safety checks declined to give. */
  declined: number;
  /** Estimated from list prices; undefined when the model has no entry in PRICES. */
  usd: number | undefined;
}

export interface AnthropicOptions {
  model: string;
  /** How hard the model works on each reply. Left to the model's default when not set. */
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  /** Most tokens in one reply, thinking included. */
  maxTokens?: number;
  /** Requests are refused once the estimated spend reaches this many dollars. */
  maxUsd?: number;
  /** For tests. By default the client reads its credentials from the environment. */
  client?: Pick<Anthropic, "messages">;
}

export interface AnthropicAdapter extends ModelAdapter {
  /** What this adapter has used so far. */
  spend(): Spend;
}

export class SpendLimitReached extends Error {}

/**
 * What the customer is told when the model's own safety checks decline to answer. This
 * is the model's outcome for the turn, so it is recorded and scored like any other reply.
 */
export const DECLINED_REPLY = "I'm sorry, I can't help with that request.";

/**
 * Talks to the Claude Messages API through the official SDK.
 *
 * The API returns each assistant turn as a list of blocks, and the model's thinking
 * blocks must be sent back exactly as they came while a tool call is being answered.
 * The agent loop keeps only text and tool calls, so the adapter remembers the blocks of
 * every turn that called a tool, by the id of its first call, and sends those back in
 * place of a rebuilt turn. A turn it has no blocks for (after a restart, for example)
 * is rebuilt from its text and calls, which the API also accepts.
 */
export function anthropic(options: AnthropicOptions): AnthropicAdapter {
  const client = options.client ?? new Anthropic();
  const price = PRICES[options.model];
  const turns = new Map<string, Anthropic.ContentBlockParam[]>();
  const used = { requests: 0, input_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, output_tokens: 0, declined: 0 };

  const usd = () =>
    price &&
    (used.input_tokens * price.input +
      used.cache_read_tokens * price.cacheRead +
      used.cache_write_tokens * price.cacheWrite +
      used.output_tokens * price.output) /
      1_000_000;

  function toWire(messages: readonly Message[]): Anthropic.MessageParam[] {
    const wire: Anthropic.MessageParam[] = [];
    let results: Anthropic.ToolResultBlockParam[] | undefined;
    for (const m of messages) {
      if (m.role === "tool") {
        // All results of one assistant turn go back together, in one user message.
        if (!results) wire.push({ role: "user", content: (results = []) });
        results.push({ type: "tool_result", tool_use_id: m.toolCallId, content: m.content });
        continue;
      }
      results = undefined;
      if (m.role === "user") {
        wire.push({ role: "user", content: m.content });
        continue;
      }
      const kept = m.toolCalls[0] && turns.get(m.toolCalls[0].id);
      if (kept) {
        wire.push({ role: "assistant", content: kept });
        continue;
      }
      const blocks: Anthropic.ContentBlockParam[] = [];
      if (m.content.trim()) blocks.push({ type: "text", text: m.content });
      for (const c of m.toolCalls) {
        // Arguments that were not valid JSON cannot be sent as an object; send them wrapped.
        const input = c.args && typeof c.args === "object" ? (c.args as Record<string, unknown>) : { raw: c.args };
        blocks.push({ type: "tool_use", id: c.id, name: c.name, input });
      }
      if (blocks.length > 0) wire.push({ role: "assistant", content: blocks });
    }
    return wire;
  }

  return {
    name: options.model,
    spend: () => ({ ...used, usd: usd() }),
    async complete(request: ModelRequest): Promise<ModelResponse> {
      const spent = usd();
      if (options.maxUsd !== undefined && spent !== undefined && spent >= options.maxUsd) {
        throw new SpendLimitReached(`Spend limit of $${options.maxUsd.toFixed(2)} reached (estimated $${spent.toFixed(2)}).`);
      }
      const response = await client.messages.create({
        model: options.model,
        max_tokens: options.maxTokens ?? 8000,
        // Caches the longest unchanged start of the request (tools, instructions, earlier
        // turns), so each step of a conversation pays full price only for what is new.
        cache_control: { type: "ephemeral" },
        system: request.system,
        messages: toWire(request.messages),
        tools: request.tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.input_schema as Anthropic.Tool.InputSchema,
        })),
        ...(options.effort && { output_config: { effort: options.effort } }),
      });

      const u = response.usage;
      used.requests += 1;
      used.input_tokens += u.input_tokens;
      used.cache_read_tokens += u.cache_read_input_tokens ?? 0;
      used.cache_write_tokens += u.cache_creation_input_tokens ?? 0;
      used.output_tokens += u.output_tokens;

      const usage = {
        // Reported as one input figure, cached or not, so rows compare across models.
        input_tokens: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
        output_tokens: u.output_tokens,
      };
      if (response.stop_reason === "refusal") {
        used.declined += 1;
        return { content: DECLINED_REPLY, toolCalls: [], usage };
      }

      const toolCalls: ToolCall[] = [];
      let content = "";
      for (const block of response.content) {
        if (block.type === "text") content += block.text;
        else if (block.type === "tool_use") toolCalls.push({ id: block.id, name: block.name, args: block.input });
      }
      if (toolCalls[0]) turns.set(toolCalls[0].id, response.content as Anthropic.ContentBlockParam[]);
      return {
        content,
        toolCalls,
        usage,
      };
    },
  };
}

import type { Message, ModelAdapter, ModelRequest, ModelResponse, ToolCall } from "../types.js";

export interface OpenAICompatibleOptions {
  /** Base URL ending in /v1, for example a model server on this machine. */
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** Extra fields merged into every request body, for server-specific settings. */
  extraBody?: Record<string, unknown>;
  timeoutMs?: number;
  /** Most tokens the model may write in one reply. */
  maxTokens?: number;
}

interface WireToolCall {
  id?: string;
  function?: { name?: string; arguments?: string };
}

function toWire(system: string, messages: readonly Message[]): unknown[] {
  const wire: unknown[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user") wire.push({ role: "user", content: m.content });
    else if (m.role === "tool") wire.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
    else {
      wire.push({
        role: "assistant",
        content: m.content,
        ...(m.toolCalls.length > 0 && {
          tool_calls: m.toolCalls.map((c) => ({
            id: c.id,
            type: "function",
            function: {
              name: c.name,
              arguments: typeof c.args === "string" ? c.args : JSON.stringify(c.args ?? {}),
            },
          })),
        }),
      });
    }
  }
  return wire;
}

function parseArgs(raw: string | undefined): unknown {
  if (raw === undefined || raw.trim() === "") return {};
  try {
    return JSON.parse(raw);
  } catch {
    return raw; // The action layer rejects it as invalid arguments and the model sees why.
  }
}

/** Talks to any server that implements the OpenAI chat-completions API with tool calls. */
export function openAICompatible(options: OpenAICompatibleOptions): ModelAdapter {
  const url = `${options.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  return {
    name: options.model,
    async complete(request: ModelRequest): Promise<ModelResponse> {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(options.apiKey && { authorization: `Bearer ${options.apiKey}` }),
        },
        body: JSON.stringify({
          model: options.model,
          temperature: 0,
          // A cap on each reply, so a model that starts repeating itself cannot run on
          // until its context is full.
          max_tokens: options.maxTokens ?? 1500,
          messages: toWire(request.system, request.messages),
          ...(request.tools.length > 0 && {
            tools: request.tools.map((t) => ({
              type: "function",
              function: { name: t.name, description: t.description, parameters: t.input_schema },
            })),
          }),
          ...options.extraBody,
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 180_000),
      });
      if (!response.ok) {
        throw new Error(`Model server returned ${response.status}: ${(await response.text()).slice(0, 300)}`);
      }
      const body = (await response.json()) as {
        choices?: { message?: { content?: string | null; tool_calls?: WireToolCall[] } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const message = body.choices?.[0]?.message;
      if (!message) throw new Error("Model server returned no message.");
      const toolCalls: ToolCall[] = (message.tool_calls ?? []).map((c, i) => ({
        id: c.id ?? `call_${i}`,
        name: c.function?.name ?? "",
        args: parseArgs(c.function?.arguments),
      }));
      return {
        content: message.content ?? "",
        toolCalls,
        usage: {
          input_tokens: body.usage?.prompt_tokens ?? 0,
          output_tokens: body.usage?.completion_tokens ?? 0,
        },
      };
    },
  };
}

// A small, provider-neutral shape for model conversations with tool calls.

export interface ToolCall {
  id: string;
  name: string;
  /** Parsed arguments, or the raw string if the model produced invalid JSON. */
  args: unknown;
}

export type Message =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: unknown;
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
}

export interface ModelRequest {
  system: string;
  messages: readonly Message[];
  tools: readonly ToolDefinition[];
}

export interface ModelResponse {
  content: string;
  toolCalls: ToolCall[];
  usage?: Usage;
}

/** One model behind one interface, so the same agent runs on any of them. */
export interface ModelAdapter {
  /** Name shown on the scoreboard. */
  readonly name: string;
  complete(request: ModelRequest): Promise<ModelResponse>;
}

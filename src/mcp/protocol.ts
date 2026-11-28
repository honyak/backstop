import { execute, toolDefinitions } from "../actions/execute.js";
import type { Session } from "../core/session.js";

// The JSON-RPC side of the MCP server: one line in, at most one line out. Kept apart
// from the process wiring in server.ts so it can be tested without starting a process.

type Request = { jsonrpc: "2.0"; id?: number | string | null; method: string; params?: Record<string, unknown> };

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;

class RpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

function isRequest(value: unknown): value is Request {
  return typeof value === "object" && value !== null && typeof (value as { method?: unknown }).method === "string";
}

function handle(session: Session, request: Request, afterCall: () => void): unknown {
  switch (request.method) {
    case "initialize":
      return {
        protocolVersion: request.params?.protocolVersion ?? "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "backstop", version: "0.1.0" },
      };
    case "ping":
      return {};
    case "tools/list":
      return {
        tools: toolDefinitions().map((t) => ({ name: t.name, description: t.description, inputSchema: t.input_schema })),
      };
    case "tools/call": {
      const result = execute(session, String(request.params?.name), request.params?.arguments ?? {});
      afterCall();
      return { content: [{ type: "text", text: JSON.stringify(result) }], isError: !result.ok };
    }
    default:
      throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${request.method}`);
  }
}

/**
 * Answers one line from the client. Returns the response line, or null for a blank line
 * or a notification, which gets no response. `afterCall` runs after every tool call, so
 * the server can save the conversation.
 */
export function respondToLine(session: Session, line: string, afterCall: () => void = () => {}): string | null {
  if (!line.trim()) return null;
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return reply(null, { error: { code: PARSE_ERROR, message: "Parse error" } });
  }
  if (!isRequest(message)) {
    const id = (message as { id?: unknown } | null)?.id;
    const echoed = typeof id === "string" || typeof id === "number" ? id : null;
    return reply(echoed, { error: { code: INVALID_REQUEST, message: "Invalid request" } });
  }
  if (message.id === undefined) return null;
  try {
    return reply(message.id, { result: handle(session, message, afterCall) });
  } catch (e) {
    const code = e instanceof RpcError ? e.code : INTERNAL_ERROR;
    return reply(message.id, { error: { code, message: e instanceof Error ? e.message : String(e) } });
  }
}

function reply(id: number | string | null, body: { result: unknown } | { error: { code: number; message: string } }): string {
  return JSON.stringify({ jsonrpc: "2.0", id, ...body });
}

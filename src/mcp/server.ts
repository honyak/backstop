import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { execute, toolDefinitions } from "../actions/execute.js";
import { loadCases, loadSeed } from "../eval/case.js";
import { openConversation, type SavedConversation } from "./conversation.js";

// A minimal Model Context Protocol server over stdio that exposes the actions as tools,
// so an MCP client can act as the agent. It holds one conversation's data in memory and
// writes the action log and final data to a file after every call.
//
// Environment:
//   BACKSTOP_CASE    case id
//   BACKSTOP_OUT     file to write the conversation's state to
//   BACKSTOP_RESUME  "1" to continue the conversation saved in BACKSTOP_OUT

const casesDir = fileURLToPath(new URL("../../cases", import.meta.url));
const testCase = loadCases(casesDir).find((c) => c.id === process.env.BACKSTOP_CASE);
if (!testCase) throw new Error(`Unknown case: ${process.env.BACKSTOP_CASE}`);
const outFile = process.env.BACKSTOP_OUT;

const earlier =
  process.env.BACKSTOP_RESUME === "1" && outFile && existsSync(outFile)
    ? (JSON.parse(readFileSync(outFile, "utf8")) as SavedConversation)
    : undefined;
const conversation = openConversation(loadSeed(casesDir, testCase.seed), testCase.now, earlier);
const session = conversation.session;

function save(): void {
  if (outFile) writeFileSync(outFile, JSON.stringify(conversation.saved()));
}
save();

type Request = { jsonrpc: "2.0"; id?: number | string; method: string; params?: Record<string, unknown> };

function handle(request: Request): unknown {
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
      save();
      return { content: [{ type: "text", text: JSON.stringify(result) }], isError: !result.ok };
    }
    default:
      throw Object.assign(new Error(`Method not found: ${request.method}`), { code: -32601 });
  }
}

for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const request = JSON.parse(line) as Request;
  if (request.id === undefined) continue; // notification
  try {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: request.id, result: handle(request) })}\n`);
  } catch (e) {
    const error = e as Error & { code?: number };
    process.stdout.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: request.id, error: { code: error.code ?? -32603, message: error.message } })}\n`,
    );
  }
}

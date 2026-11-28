import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { loadCases, loadSeed } from "../eval/case.js";
import { openConversation, type SavedConversation } from "./conversation.js";
import { respondToLine } from "./protocol.js";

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

function save(): void {
  if (outFile) writeFileSync(outFile, JSON.stringify(conversation.saved()));
}
save();

for await (const line of createInterface({ input: process.stdin })) {
  const response = respondToLine(conversation.session, line, save);
  if (response !== null) process.stdout.write(`${response}\n`);
}

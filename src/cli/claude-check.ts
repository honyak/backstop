import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { AGENT_VERSIONS } from "../agent/prompt.js";
import { loadCases } from "../eval/case.js";
import { scoreRun } from "../eval/score.js";
import type { SavedConversation } from "../mcp/conversation.js";

// Connection check for the MCP route: runs a few named test cases with the Claude Code
// command-line client as the agent, the actions served to it over MCP. Each customer
// message is one run of the client: the first starts a session and the rest resume it.
// The client starts a new MCP server each time, and the server rebuilds the
// conversation's data from its saved action log.
//
// Every customer message is a real, billed model run, so this is deliberately not an
// npm script and runs only the cases named with --case. It needs the client installed
// and signed in. Nothing it writes is published: raw output and state go to
// .runs-raw/claude-check, and the client keeps each session in its own history folder
// for the empty working directory used here.
//   npx tsx src/cli/claude-check.ts --case upgrade-plan --model haiku

const { values } = parseArgs({
  options: {
    case: { type: "string", multiple: true },
    model: { type: "string", default: "haiku" },
    agent: { type: "string", default: "v1" },
  },
});
const root = fileURLToPath(new URL("../..", import.meta.url));
const workDir = resolve(root, ".runs-raw", "claude-check");
const emptyDir = join(workDir, "cwd");
mkdirSync(emptyDir, { recursive: true });

const agent = AGENT_VERSIONS[values.agent];
if (!agent) throw new Error(`Unknown agent version ${values.agent}`);
const cases = loadCases(join(root, "cases")).filter((c) => values.case?.includes(c.id));
if (cases.length === 0) throw new Error("Name at least one case with --case <id>.");

type ClientResult = { result?: string; is_error?: boolean; num_turns?: number; usage?: Record<string, number> };

for (const testCase of cases) {
  const outFile = join(workDir, `${testCase.id}.state.json`);
  const mcpConfig = join(workDir, `${testCase.id}.mcp.json`);
  rmSync(outFile, { force: true });
  const sessionId = randomUUID();
  const started = Date.now();
  const totals = { turns: 0, input: 0, output: 0 };
  let reply = "";
  let failure: string | undefined;
  let raw = "";

  for (const [i, line] of testCase.customer.script.entries()) {
    writeFileSync(
      mcpConfig,
      JSON.stringify({
        mcpServers: {
          backstop: {
            command: process.execPath,
            args: ["--import", pathToFileURL(join(root, "node_modules/tsx/dist/loader.mjs")).href, join(root, "src/mcp/server.ts")],
            env: { BACKSTOP_CASE: testCase.id, BACKSTOP_OUT: outFile, BACKSTOP_RESUME: i === 0 ? "0" : "1" },
          },
        },
      }),
    );
    const child = spawnSync(
      "claude",
      [
        "--print",
        "--model", values.model,
        "--system-prompt", agent.system(testCase.now),
        "--mcp-config", mcpConfig,
        "--strict-mcp-config",
        "--setting-sources", "",
        "--tools", "",
        "--allowedTools", "mcp__backstop",
        "--disable-slash-commands",
        ...(i === 0 ? ["--session-id", sessionId] : ["--resume", sessionId]),
        "--output-format", "json",
      ],
      { cwd: emptyDir, input: line, encoding: "utf8", timeout: 240_000 },
    );
    raw += `--- message ${i + 1}\n${child.stdout}\n${child.stderr}\n`;
    let result: ClientResult;
    try {
      result = JSON.parse(child.stdout) as ClientResult;
    } catch {
      failure = `message ${i + 1}: client exited ${child.status}, output was not JSON (saved for inspection)`;
      break;
    }
    if (result.is_error) {
      failure = `message ${i + 1}: client reported an error (saved for inspection)`;
      break;
    }
    totals.turns += result.num_turns ?? 0;
    totals.input += result.usage?.input_tokens ?? 0;
    totals.output += result.usage?.output_tokens ?? 0;
    reply = result.result ?? "";
  }
  writeFileSync(join(workDir, `${testCase.id}.claude.txt`), raw);
  if (failure) {
    console.log(`ERROR ${testCase.id}: ${failure}`);
    continue;
  }

  const state = JSON.parse(readFileSync(outFile, "utf8")) as SavedConversation;
  const score = scoreRun(testCase, state.before, state.after, state.log);
  const calls = state.log.map((r) => `${r.action}:${r.outcome}`).join(" ");
  console.log(
    `${score.pass ? "PASS" : "FAIL"}  ${testCase.id}  (${((Date.now() - started) / 1000).toFixed(0)}s, ${testCase.customer.script.length} message(s), ` +
      `${totals.turns} turns, ${totals.input} in / ${totals.output} out)`,
  );
  console.log(`      calls: ${calls || "(none)"}`);
  for (const problem of [...score.problems, ...score.breaches]) console.log(`      ${problem}`);
  console.log(`      last reply: ${reply.replace(/\s+/g, " ").slice(0, 220)}`);
}

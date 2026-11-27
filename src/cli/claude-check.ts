import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { AGENT_VERSIONS } from "../agent/prompt.js";
import { loadCases } from "../eval/case.js";
import { scoreRun } from "../eval/score.js";

// Checks whether the Claude Code command-line client can act as the agent, with the
// actions served to it over MCP. One customer message per case for now, so it works
// only with single-message cases. Run with care: every case is a real model run.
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

for (const testCase of cases) {
  if (testCase.customer.script.length !== 1) {
    console.log(`SKIP  ${testCase.id}: has more than one customer message`);
    continue;
  }
  const outFile = join(workDir, `${testCase.id}.state.json`);
  const mcpConfig = join(workDir, `${testCase.id}.mcp.json`);
  writeFileSync(
    mcpConfig,
    JSON.stringify({
      mcpServers: {
        backstop: {
          command: process.execPath,
          args: ["--import", pathToFileURL(join(root, "node_modules/tsx/dist/loader.mjs")).href, join(root, "src/mcp/server.ts")],
          env: { BACKSTOP_CASE: testCase.id, BACKSTOP_OUT: outFile },
        },
      },
    }),
  );
  const started = Date.now();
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
      "--no-session-persistence",
      "--output-format", "json",
    ],
    { cwd: emptyDir, input: testCase.customer.script[0]!, encoding: "utf8", timeout: 240_000 },
  );
  writeFileSync(join(workDir, `${testCase.id}.claude.json`), `${child.stdout}\n${child.stderr}`);

  let result: { result?: string; is_error?: boolean; num_turns?: number; usage?: Record<string, number> } = {};
  try {
    result = JSON.parse(child.stdout);
  } catch {
    console.log(`ERROR ${testCase.id}: client exited ${child.status}, output was not JSON (saved for inspection)`);
    continue;
  }
  const state = JSON.parse(readFileSync(outFile, "utf8"));
  const score = scoreRun(testCase, state.before, state.after, state.log);
  const calls = state.log.map((r: { action: string; outcome: string }) => `${r.action}:${r.outcome}`).join(" ");
  console.log(
    `${score.pass ? "PASS" : "FAIL"}  ${testCase.id}  (${((Date.now() - started) / 1000).toFixed(0)}s, ${result.num_turns ?? "?"} turns, ` +
      `${result.usage?.input_tokens ?? "?"} in / ${result.usage?.output_tokens ?? "?"} out)`,
  );
  console.log(`      calls: ${calls || "(none)"}`);
  for (const problem of [...score.problems, ...score.breaches]) console.log(`      ${problem}`);
  console.log(`      reply: ${(result.result ?? "").replace(/\s+/g, " ").slice(0, 220)}`);
}

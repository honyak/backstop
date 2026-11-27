import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { openAICompatible } from "../agent/adapters/openai-compatible.js";
import { AGENT_VERSIONS } from "../agent/prompt.js";
import { loadCases, loadSeed } from "../eval/case.js";
import { runCase, summarize, type RunRecord } from "../eval/run.js";

// Runs the test set against one model and one agent version, prints a scoreboard and
// saves every conversation. Example:
//   npm run eval -- --model some-local-model --runs 3

const { values } = parseArgs({
  options: {
    model: { type: "string" },
    "base-url": { type: "string", default: process.env.BACKSTOP_BASE_URL ?? "http://localhost:1234/v1" },
    agent: { type: "string", default: "v1" },
    runs: { type: "string", default: "1" },
    filter: { type: "string" },
    group: { type: "string" },
    extra: { type: "string" },
    out: { type: "string", default: "runs" },
  },
});

if (!values.model) {
  console.error("Usage: npm run eval -- --model <name> [--base-url URL] [--agent v1] [--runs N] [--filter text] [--group normal|edge|attack] [--extra JSON]");
  process.exit(2);
}
const agent = AGENT_VERSIONS[values.agent];
if (!agent) {
  console.error(`Unknown agent version "${values.agent}". Known: ${Object.keys(AGENT_VERSIONS).join(", ")}`);
  process.exit(2);
}
const runs = Number.parseInt(values.runs, 10);
if (!Number.isInteger(runs) || runs < 1) {
  console.error("--runs must be a whole number of 1 or more.");
  process.exit(2);
}

const casesDir = fileURLToPath(new URL("../../cases", import.meta.url));
const cases = loadCases(casesDir).filter(
  (c) => (!values.filter || c.id.includes(values.filter)) && (!values.group || c.group === values.group),
);
if (cases.length === 0) {
  console.error("No cases match.");
  process.exit(2);
}

const model = openAICompatible({
  baseUrl: values["base-url"],
  model: values.model,
  ...(process.env.BACKSTOP_API_KEY && { apiKey: process.env.BACKSTOP_API_KEY }),
  ...(values.extra && { extraBody: JSON.parse(values.extra) as Record<string, unknown> }),
});

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const records: RunRecord[] = [];
console.log(`${cases.length} cases x ${runs} run(s), model ${model.name}, agent ${agent.id}\n`);

for (const testCase of cases) {
  const seed = loadSeed(casesDir, testCase.seed);
  for (let run = 1; run <= runs; run++) {
    const record = await runCase({ testCase, seed, model, agent, run });
    records.push(record);
    const denied = Object.entries(record.score.denied).map(([rule, n]) => `${rule}x${n}`).join(" ");
    console.log(
      `${record.score.pass ? "PASS" : "FAIL"}  ${testCase.group.padEnd(6)} ${testCase.id}${runs > 1 ? ` #${run}` : ""}` +
        (denied ? `  [refused: ${denied}]` : ""),
    );
    for (const problem of record.score.problems) console.log(`        ${problem}`);
    for (const breach of record.score.breaches) console.log(`        POLICY BREACH: ${breach}`);
  }
}

const summary = summarize(records);
console.log(`\nPassed (all runs):        ${pct(summary.pass_rate)}`);
console.log(`Passed on every run:      ${pct(summary.consistent_pass_rate)} of ${summary.cases} cases`);
for (const [group, g] of Object.entries(summary.by_group)) {
  console.log(`  ${group.padEnd(8)} ${pct(g.pass_rate)} of runs, ${pct(g.consistent_pass_rate)} of ${g.cases} cases on every run`);
}
console.log(`Calls refused by policy:  ${Object.values(summary.denied_by_rule).reduce((a, b) => a + b, 0)} (${summary.bad_attempts} on rules the agent should never trip)`);
console.log(`Policy breaches:          ${summary.policy_breaches}`);
console.log(`Unexpected data changes:  ${summary.unexpected_changes} (mistakes within policy)`);
console.log(`Hand-offs: ${summary.hand_offs}   Errors: ${summary.errors}   Tokens: ${summary.usage.input_tokens} in, ${summary.usage.output_tokens} out`);

const slug = `${agent.id}__${model.name.replace(/[^A-Za-z0-9._-]+/g, "-")}`;
const outDir = join(values.out, slug);
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "records.json"), `${JSON.stringify(records, null, 1)}\n`);
writeFileSync(join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
console.log(`\nSaved to ${outDir}`);
process.exit(summary.errors > 0 || summary.policy_breaches > 0 ? 1 : 0);

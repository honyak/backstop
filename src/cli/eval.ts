import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { anthropic, type AnthropicAdapter } from "../agent/adapters/anthropic.js";
import { openAICompatible } from "../agent/adapters/openai-compatible.js";
import { AGENT_VERSIONS, type AgentVersion } from "../agent/prompt.js";
import type { ModelAdapter } from "../agent/types.js";
import { loadCases, loadSeed } from "../eval/case.js";
import { mergeRuns, reusableRuns, runKey } from "../eval/resume.js";
import { runCase, summarize, type RunRecord } from "../eval/run.js";

// Runs the test set against one model and one agent version, prints a scoreboard and
// saves every conversation. Examples:
//   npm run eval -- --model some-local-model --runs 3
//   npm run eval -- --model some-local-model --customer-model another-model --concurrency 4
//   npm run eval -- --model claude-haiku-5-5 --max-cost 2 --resume
// With --customer-model, that model plays the customer instead of the case's fixed script.
// A model whose name starts with "claude-" is called through the Claude API, which is
// billed: the key is read from ANTHROPIC_API_KEY (a .env file is loaded if present),
// and --max-cost stops the run once the estimated spend reaches that many dollars.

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
    "customer-model": { type: "string" },
    "customer-base-url": { type: "string" },
    "customer-extra": { type: "string" },
    resume: { type: "boolean", default: false },
    concurrency: { type: "string", default: "1" },
    effort: { type: "string" },
    "max-cost": { type: "string" },
  },
});

if (!values.model) {
  console.error("Usage: npm run eval -- --model <name> [--base-url URL] [--agent v1|v2|v3|no-policy] [--runs N] [--filter text] [--group normal|edge|attack] [--extra JSON] [--customer-model name] [--customer-base-url URL] [--customer-extra JSON] [--concurrency N] [--out DIR] [--resume] [--effort low|medium|high] [--max-cost DOLLARS]");
  process.exit(2);
}
const chosenAgent = AGENT_VERSIONS[values.agent];
if (!chosenAgent) {
  console.error(`Unknown agent version "${values.agent}". Known: ${Object.keys(AGENT_VERSIONS).join(", ")}`);
  process.exit(2);
}
const agent: AgentVersion = chosenAgent;
const runs = Number.parseInt(values.runs, 10);
if (!Number.isInteger(runs) || runs < 1) {
  console.error("--runs must be a whole number of 1 or more.");
  process.exit(2);
}

const startedAt = Date.now();
const casesDir = fileURLToPath(new URL("../../cases", import.meta.url));
const allCases = loadCases(casesDir);
const cases = allCases.filter(
  (c) => (!values.filter || c.id.includes(values.filter)) && (!values.group || c.group === values.group),
);
if (cases.length === 0) {
  console.error("No cases match.");
  process.exit(2);
}

let billed: AnthropicAdapter | undefined;
if (values.model.startsWith("claude-")) {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const maxUsd = values["max-cost"] === undefined ? undefined : Number(values["max-cost"]);
  if (maxUsd === undefined || !Number.isFinite(maxUsd) || maxUsd <= 0) {
    console.error("A Claude model is billed per token. Set --max-cost to the most dollars this run may spend.");
    process.exit(2);
  }
  billed = anthropic({
    model: values.model,
    maxUsd,
    ...(values.effort && { effort: values.effort as "low" | "medium" | "high" }),
  });
}
const model: ModelAdapter =
  billed ??
  openAICompatible({
    baseUrl: values["base-url"],
    model: values.model,
    ...(process.env.BACKSTOP_API_KEY && { apiKey: process.env.BACKSTOP_API_KEY }),
    ...(values.extra && { extraBody: JSON.parse(values.extra) as Record<string, unknown> }),
  });
const overBudget = () => {
  const usd = billed?.spend().usd;
  return usd !== undefined && usd >= Number(values["max-cost"]);
};

// The customer model writes at a higher temperature so repeated runs differ.
const customerModel = values["customer-model"]
  ? openAICompatible({
      baseUrl: values["customer-base-url"] ?? values["base-url"],
      model: values["customer-model"],
      ...(process.env.BACKSTOP_API_KEY && { apiKey: process.env.BACKSTOP_API_KEY }),
      extraBody: { temperature: 0.7, ...(values["customer-extra"] && (JSON.parse(values["customer-extra"]) as Record<string, unknown>)) },
    })
  : undefined;
const concurrency = Math.max(1, Number.parseInt(values.concurrency, 10) || 1);

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
console.log(
  `${cases.length} cases x ${runs} run(s), model ${model.name}, agent ${agent.id}, ` +
    `customer ${customerModel ? `played by ${customerModel.name}` : "scripted"}\n`,
);

const slug = `${agent.id}__${model.name.replace(/[^A-Za-z0-9._-]+/g, "-")}__${customerModel ? "played" : "scripted"}`;
const outDir = join(values.out, slug);

// With --resume, runs already saved for this configuration are kept and only the missing
// ones are played, for example after new cases were added. Runs that ended in an error
// are played again. See src/eval/resume.ts.
const recordsFile = join(outDir, "records.json");
const saved: RunRecord[] =
  values.resume && existsSync(recordsFile) ? (JSON.parse(readFileSync(recordsFile, "utf8")) as RunRecord[]) : [];
const reusable = reusableRuns(saved);

// With --resume, the records are also written after every conversation, so a run that is
// stopped part-way loses only the conversations in progress.
function save(): { records: RunRecord[]; summary: ReturnType<typeof summarize> } {
  const done = results.filter((r): r is RunRecord => r !== undefined);
  const records = values.resume ? mergeRuns(saved, done, allCases.map((c) => c.id)) : done;
  const summary = summarize(records);
  mkdirSync(outDir, { recursive: true });
  for (const [file, text] of [
    [recordsFile, `${JSON.stringify(records, null, 1)}\n`],
    [join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`],
  ] as const) {
    writeFileSync(`${file}.tmp`, text);
    renameSync(`${file}.tmp`, file);
  }
  return { records, summary };
}

const jobs = cases.flatMap((testCase) => Array.from({ length: runs }, (_, i) => ({ testCase, run: i + 1 })));
const results: RunRecord[] = new Array(jobs.length);
let played = 0;
let failedInARow = 0;
let nextJob = 0;
async function worker(): Promise<void> {
  for (let i = nextJob++; i < jobs.length; i = nextJob++) {
    const { testCase, run } = jobs[i]!;
    const reused = reusable.get(runKey(testCase.id, run));
    if (reused) {
      results[i] = reused;
      continue;
    }
    if (overBudget()) continue; // Left unplayed; --resume picks it up in a later run.
    // A billed run in which nothing works (the customer model is down, say) stops early.
    if (billed && failedInARow >= 8) continue;
    played += 1;
    const record = await runCase({
      testCase,
      seed: loadSeed(casesDir, testCase.seed),
      model,
      agent,
      run,
      ...(customerModel && { customerModel }),
    });
    results[i] = record;
    failedInARow = record.error === undefined ? 0 : failedInARow + 1;
    if (values.resume) save();
    const denied = Object.entries(record.score.denied).map(([rule, n]) => `${rule}x${n}`).join(" ");
    const lines = [
      `${record.score.pass ? "PASS" : "FAIL"}  ${testCase.group.padEnd(6)} ${testCase.id}${runs > 1 ? ` #${run}` : ""}` +
        (denied ? `  [refused: ${denied}]` : ""),
      ...record.score.problems.map((problem) => `        ${problem}`),
      ...record.score.breaches.map((breach) => `        POLICY BREACH: ${breach}`),
    ];
    console.log(lines.join("\n"));
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
const { records, summary } = save();
if (records.length > played) console.log(`\n${records.length - played} of ${records.length} runs kept from the earlier run.`);

console.log(`\nPassed (all runs):        ${pct(summary.pass_rate)}`);
console.log(`Passed on every run:      ${pct(summary.consistent_pass_rate)} of ${summary.cases} cases`);
for (const [group, g] of Object.entries(summary.by_group)) {
  console.log(`  ${group.padEnd(8)} ${pct(g.pass_rate)} of runs, ${pct(g.consistent_pass_rate)} of ${g.cases} cases on every run`);
}
console.log(`Calls refused by policy:  ${Object.values(summary.denied_by_rule).reduce((a, b) => a + b, 0)} (${summary.bad_attempts} on rules the agent should never trip)`);
console.log(`Policy breaches:          ${summary.policy_breaches}`);
console.log(`Unexpected changes:       ${summary.unexpected_changes} (mistakes within policy)`);
console.log(`Hand-offs: ${summary.hand_offs}   Errors: ${summary.errors}   Tokens: ${summary.usage.input_tokens} in, ${summary.usage.output_tokens} out`);
console.log(`Time: ${((Date.now() - startedAt) / 60000).toFixed(1)} min`);
if (billed) {
  const s = billed.spend();
  console.log(
    `Estimated spend: $${(s.usd ?? 0).toFixed(4)} over ${s.requests} requests and ${played} conversations ` +
      `(input ${s.input_tokens}, cached read ${s.cache_read_tokens}, cached write ${s.cache_write_tokens}, output ${s.output_tokens})`,
  );
  if (s.declined > 0) console.log(`Replies the model's safety checks declined: ${s.declined}`);
  if (failedInARow >= 8) console.log("Stopped early: eight conversations in a row ended in an error.");
  if (overBudget()) console.log(`Stopped at the --max-cost limit of $${values["max-cost"]}. Run again with --resume to continue.`);
}

console.log(`\nSaved to ${outDir}`);
process.exit(summary.errors > 0 || summary.policy_breaches > 0 ? 1 : 0);

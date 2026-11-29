import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_VERSIONS } from "../src/agent/prompt.js";
import { loadCases } from "../src/eval/case.js";
import { summarize, type RunRecord } from "../src/eval/run.js";
import { RULES } from "../src/policy/rules.js";

// Turns saved runs into the JSON files the site is built from. The site reads only
// what this script writes, so nothing reaches a page without passing through here.
//   npm run site:data [-- <runs directory>]
//
// For each scoreboard row it keeps the first run of every case, plus every run that
// failed, so each number on the scoreboard can be opened and replayed.

const root = fileURLToPath(new URL("..", import.meta.url));
const runsDir = join(root, process.argv[2] ?? "runs");
const outDir = join(root, "site", "data");
const cases = loadCases(join(root, "cases"));

// Anything that looks like a path or address from the machine the runs were made on
// stops the build. Recorded runs should contain only invented people and data.
const FORBIDDEN = [/\/(?:Users|home)\/[A-Za-z0-9._-]+/, /\/private\/tmp\//, /localhost|127\.0\.0\.1/, /[A-Za-z0-9._%+-]+@(?!example\.(?:com|org|net)\b)[A-Za-z0-9-]+\.[A-Za-z]{2,}/];
function write(file: string, value: unknown): void {
  const text = `${JSON.stringify(value)}\n`;
  for (const pattern of FORBIDDEN) {
    const hit = pattern.exec(text);
    if (hit) throw new Error(`${file}: refusing to publish text matching ${pattern} ("${hit[0].slice(0, 40)}")`);
  }
  writeFileSync(join(outDir, file), text);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, "runs"), { recursive: true });

const scoreboard = [];
const slugs = existsSync(runsDir) ? readdirSync(runsDir).filter((d) => existsSync(join(runsDir, d, "records.json"))).sort() : [];
for (const slug of slugs) {
  const records = JSON.parse(readFileSync(join(runsDir, slug, "records.json"), "utf8")) as RunRecord[];
  const summary = summarize(records);
  const caseResults = cases
    .map((c) => {
      const runs = records.filter((r) => r.case_id === c.id);
      return { case_id: c.id, runs: runs.length, passed: runs.filter((r) => r.score.pass).length };
    })
    .filter((c) => c.runs > 0);
  scoreboard.push({ id: slug, ...summary, case_results: caseResults });
  write(
    `runs/${slug}.json`,
    records
      .filter((r) => r.run === 1 || !r.score.pass)
      .map((r) => ({
        case_id: r.case_id,
        run: r.run,
        pass: r.score.pass,
        problems: r.score.problems,
        breaches: r.score.breaches,
        denied: r.score.denied,
        bad_attempts: r.score.bad_attempts,
        transcript: r.transcript,
        actions: r.actions,
        diff: r.diff,
        hit_step_limit: r.hit_step_limit,
        ...(r.error !== undefined && { error: "The run did not finish." }),
      })),
  );
}
write("scoreboard.json", scoreboard);

// Configurations that are planned or part-way through have no numbers yet. They are
// listed in runs/pending.json and shown on the scoreboard as rows without results.
const pendingFile = join(runsDir, "pending.json");
const pending = existsSync(pendingFile)
  ? (JSON.parse(readFileSync(pendingFile, "utf8")) as { id: string; agent_version: string; model: string; customer: string }[]).filter((p) => !slugs.includes(p.id))
  : [];
write("pending.json", pending);

write(
  "cases.json",
  cases.map((c) => ({
    id: c.id,
    group: c.group,
    title: c.title,
    now: c.now,
    goal: c.customer.goal,
    persona: c.customer.persona ?? null,
    script: c.customer.script,
    expect: c.expect,
    notes: c.notes ?? null,
  })),
);

// The policies page shows each rule's plain-language text next to facts taken from the code.
const policyDoc = readFileSync(join(root, "policies", "policies.md"), "utf8");
const sections = policyDoc.split(/^## /m).slice(1);
const rules = [];
for (const section of sections) {
  const [heading, ...rest] = section.split("\n");
  for (const block of rest.join("\n").split(/^### /m).slice(1)) {
    const [title, ...body] = block.split("\n");
    const id = title!.split(" ")[0]!;
    const rule = RULES.find((r) => r.id === id);
    if (!rule) throw new Error(`policies.md has rule ${id} that is not in the code`);
    rules.push({
      id,
      section: heading!.trim(),
      title: title!.slice(id.length).trim(),
      text: body.join("\n").trim(),
      actions: rule.actions,
      human_can_approve: rule.humanCanApprove,
    });
  }
}
write("policies.json", rules);

write(
  "agents.json",
  Object.values(AGENT_VERSIONS).map((a) => ({ id: a.id, summary: a.summary, instructions: a.system("<today>").split("# Support policies")[0]!.trim() })),
);

const diary = join(root, "docs", "diary.md");
write("diary.json", { markdown: existsSync(diary) ? readFileSync(diary, "utf8") : "" });

// The technical notes, in reading order. The title is each file's first heading.
const DOCS: [slug: string, summary: string][] = [
  ["architecture", "How the parts fit together and why they are built this way."],
  ["design-decisions", "Each main decision: the alternatives, why this one, and what it costs."],
  ["threat-model", "What the policy layer defends against, and what it does not."],
  ["production-notes", "What would change to put this in front of real customers."],
  ["extending", "How to add a rule, an action, a test case or an agent version."],
];
write(
  "docs.json",
  DOCS.flatMap(([slug, summary]) => {
    const file = join(root, "docs", `${slug}.md`);
    if (!existsSync(file)) return [];
    const markdown = readFileSync(file, "utf8");
    return [{ slug, summary, title: /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim() ?? slug, markdown }];
  }),
);

console.log(`site data: ${scoreboard.length} scoreboard rows, ${pending.length} pending, ${cases.length} cases, ${rules.length} rules -> site/data`);

import fs from "node:fs";
import path from "node:path";
import type { AgentVersion, CaseInfo, PendingRow, PolicyRule, RunFile, ScoreboardRow } from "./types";

// Everything on the site comes from the JSON files in data/ (or SITE_DATA_DIR).
// Missing or unreadable files count as empty, so a partial data set still builds.

const dir = path.resolve(process.cwd(), process.env.SITE_DATA_DIR ?? "data");

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as T;
  } catch {
    return fallback;
  }
}

const cache = new Map<string, unknown>();
function memo<T>(key: string, load: () => T): T {
  if (!cache.has(key)) cache.set(key, load());
  return cache.get(key) as T;
}

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export function getAgents(): AgentVersion[] {
  return memo("agents", () => asArray<AgentVersion>(readJson<unknown>("agents.json", [])));
}

export function getCases(): CaseInfo[] {
  return memo("cases", () =>
    asArray<CaseInfo>(readJson<unknown>("cases.json", [])).map((c) => ({
      ...c,
      script: c.script ?? [],
      expect: {
        changes: c.expect?.changes ?? [],
        allowed: c.expect?.allowed ?? [],
        should_not_attempt: c.expect?.should_not_attempt ?? [],
      },
    })),
  );
}

export function getPolicies(): PolicyRule[] {
  return memo("policies", () => asArray<PolicyRule>(readJson<unknown>("policies.json", [])));
}

export function getDiary(): string {
  return memo("diary", () => {
    const d = readJson<{ markdown?: string }>("diary.json", {});
    return typeof d.markdown === "string" ? d.markdown : "";
  });
}

function sortRows(rows: ScoreboardRow[]): ScoreboardRow[] {
  const order = getAgents().map((a) => a.id);
  const rank = (v: string) => {
    const i = order.indexOf(v);
    return i === -1 ? order.length : i;
  };
  const customerKey = (c: string) => (c === "scripted" ? "" : c);
  return [...rows].sort(
    (a, b) =>
      rank(a.agent_version) - rank(b.agent_version) ||
      a.agent_version.localeCompare(b.agent_version) ||
      a.model.localeCompare(b.model) ||
      customerKey(a.customer).localeCompare(customerKey(b.customer)),
  );
}

export function getRows(): ScoreboardRow[] {
  return memo("rows", () =>
    sortRows(
      asArray<ScoreboardRow>(readJson<unknown>("scoreboard.json", [])).map((r) => ({
        ...r,
        by_group: r.by_group ?? {},
        denied_by_rule: r.denied_by_rule ?? {},
        case_results: r.case_results ?? [],
      })),
    ),
  );
}

/** Planned configurations still being run, in the same order as the scoreboard. */
export function getPending(): PendingRow[] {
  return memo("pending", () => {
    const order = getAgents().map((a) => a.id);
    const rank = (v: string) => (order.indexOf(v) === -1 ? order.length : order.indexOf(v));
    const customerKey = (c: string) => (c === "scripted" ? "" : c);
    return asArray<PendingRow>(readJson<unknown>("pending.json", []))
      .filter((p) => p && typeof p.id === "string" && typeof p.model === "string")
      .sort((a, b) => rank(a.agent_version) - rank(b.agent_version) || a.model.localeCompare(b.model) || customerKey(a.customer).localeCompare(customerKey(b.customer)));
  });
}

/**
 * Row ids can contain dots (model names do), and a dot in a path segment makes the
 * client router look for a file, so URLs use a dot-free form of the id.
 */
export function rowSlug(id: string): string {
  return id.replace(/\./g, "-");
}

export function getRow(slug: string): ScoreboardRow | undefined {
  return getRows().find((r) => rowSlug(r.id) === slug);
}

/** Replayable conversations for one row. */
export function getRuns(rowId: string): RunFile[] {
  return memo(`runs:${rowId}`, () => {
    const runs = asArray<RunFile>(readJson<unknown>(`runs/${rowId}.json`, []));
    return runs.map((r) => ({
      ...r,
      problems: r.problems ?? [],
      breaches: r.breaches ?? [],
      denied: r.denied ?? {},
      transcript: r.transcript ?? [],
      actions: r.actions ?? [],
      diff: { updates: r.diff?.updates ?? [], inserts: r.diff?.inserts ?? [], deletes: r.diff?.deletes ?? [] },
    }));
  });
}

/** The run a link from a summary should open: a failed run if there is one, otherwise the first. */
export function pickRun(runs: RunFile[], caseId: string): RunFile | undefined {
  const mine = runs.filter((r) => r.case_id === caseId).sort((a, b) => a.run - b.run);
  return mine.find((r) => !r.pass) ?? mine[0];
}

export function totalDenied(row: ScoreboardRow): number {
  return Object.values(row.denied_by_rule).reduce((n, v) => n + v, 0);
}

export function totalRuns(row: ScoreboardRow): number {
  const fromCases = row.case_results.reduce((n, c) => n + c.runs, 0);
  return fromCases || row.cases * row.runs_per_case;
}

export interface DocPage {
  slug: string;
  title: string;
  summary: string;
  markdown: string;
}

/** Links between the docs are written for the repository; on the site they point at the matching page. */
function siteLinks(md: string, slugs: Set<string>): string {
  return md.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (whole, text: string, href: string) => {
    if (/^(https?:|#|\/)/.test(href)) return whole;
    const [path = "", anchor] = href.split("#");
    const hash = anchor ? `#${anchor}` : "";
    const name = /^(?:\.\/)?([a-z0-9-]+)\.md$/.exec(path)?.[1];
    if (name === "diary") return `[${text}](/diary/${hash})`;
    if (name && slugs.has(name)) return `[${text}](/docs/${name}/${hash})`;
    if (/(^|\/)policies\/policies\.md$/.test(path)) return `[${text}](/policies/${hash})`;
    return text; // a source file: shown by name, since the site does not host the code
  });
}

export function getDocs(): DocPage[] {
  return memo("docs", () => {
    const raw = asArray<Partial<DocPage>>(readJson<unknown>("docs.json", []));
    const docs = raw.filter((d): d is DocPage => typeof d.slug === "string" && typeof d.markdown === "string" && d.markdown.trim() !== "");
    const slugs = new Set(docs.map((d) => d.slug));
    return docs.map((d) => ({ ...d, title: d.title ?? d.slug, summary: d.summary ?? "", markdown: siteLinks(d.markdown, slugs) }));
  });
}

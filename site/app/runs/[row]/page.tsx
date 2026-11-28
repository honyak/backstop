import Link from "next/link";
import { notFound } from "next/navigation";
import { CaseGrid, type GridCase } from "@/components/CaseGrid";
import { getAgents, getCases, getRow, getRows, getRuns, rowSlug, totalDenied, totalRuns } from "@/lib/data";
import { customerLabel, GROUP_PLAIN, groupLabel, pct, plural, sortGroups, titleCase } from "@/lib/format";
import "@/app/explain.css";

export const dynamicParams = false;

const EMPTY = "_none";

export function generateStaticParams() {
  const rows = getRows();
  // A static export needs at least one route; with no data this one renders a short notice.
  return rows.length ? rows.map((r) => ({ row: rowSlug(r.id) })) : [{ row: EMPTY }];
}

export async function generateMetadata({ params }: { params: Promise<{ row: string }> }) {
  const { row } = await params;
  const r = getRow(row);
  return { title: r ? `${r.agent_version}, ${r.model}` : "Runs" };
}

export default async function RowPage({ params }: { params: Promise<{ row: string }> }) {
  const { row: id } = await params;
  const row = getRow(id);
  if (!row && id === EMPTY) return <p className="empty">There are no results to show yet.</p>;
  if (!row) notFound();
  const cases = getCases();
  const runs = getRuns(row.id);
  const agent = getAgents().find((a) => a.id === row.agent_version);
  const c = customerLabel(row.customer);

  const grid: GridCase[] = row.case_results.map((cr) => {
    const info = cases.find((x) => x.id === cr.case_id);
    const group = info?.group ?? "unknown";
    return {
      id: cr.case_id,
      title: info?.title ?? cr.case_id,
      group,
      goal: info?.goal ?? null,
      runs: cr.runs,
      passed: cr.passed,
      replays: runs
        .filter((r) => r.case_id === cr.case_id)
        .sort((a, b) => a.run - b.run)
        .map((r) => ({ run: r.run, pass: r.pass })),
    };
  });
  const order = cases.map((x) => x.id);
  const groups = sortGroups(grid.map((g) => g.group));
  grid.sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || order.indexOf(a.id) - order.indexOf(b.id));

  return (
    <>
      <nav aria-label="Breadcrumb" className="crumbs">
        <ol>
          <li><Link href="/">Results</Link></li>
          <li aria-current="page">{row.agent_version}, {row.model}</li>
        </ol>
      </nav>
      <h1>
        {row.agent_version === "no-policy" ? "Control agent" : <>Agent <code>{row.agent_version}</code></>} on {row.model}
      </h1>
      <p className="muted" style={{ marginTop: 8 }}>
        {c.kind}
        {c.detail ? `: ${c.detail}` : ""}.{agent ? ` ${agent.summary}` : ""}
      </p>
      <p className="page-intro">
        These are the results for one setup: {row.agent_version === "no-policy" ? "the control agent" : `agent version ${row.agent_version}`}{" "}
        running on the model {row.model}, talking to a {c.detail ? "model-played customer" : "scripted customer"}. Each of the{" "}
        {row.case_results.length || row.cases} test cases was played {plural(row.runs_per_case, "time")}, and a run passes only
        when the account ends up with exactly the changes the case expects. Open a replay below to read any conversation step
        by step. <Link href="/how-it-works/">How it works</Link>
      </p>
      <dl className="facts">
        <div><dt>Pass rate</dt><dd>{pct(row.pass_rate)}</dd></div>
        <div><dt>Every run</dt><dd>{pct(row.consistent_pass_rate)}</dd></div>
        <div><dt>Runs</dt><dd>{totalRuns(row)}</dd></div>
        <div><dt>Policy breaches</dt><dd>{row.policy_breaches}</dd></div>
        <div><dt>Refused calls</dt><dd>{totalDenied(row)}</dd></div>
        <div><dt>Unexpected changes</dt><dd>{row.unexpected_changes}</dd></div>
        <div><dt>Hand-offs</dt><dd>{row.hand_offs}</dd></div>
        {row.errors > 0 && <div><dt>Runs that did not finish</dt><dd>{row.errors}</dd></div>}
      </dl>
      <details className="explain-terms">
        <summary>What these numbers mean</summary>
        <dl>
          <div><dt>Pass rate</dt><dd>The share of all runs that passed.</dd></div>
          <div><dt>Every run</dt><dd>The share of cases that passed on all of their runs, not just most of them.</dd></div>
          <div><dt>Policy breaches</dt><dd>Runs that ended with a company rule broken in the account. The audit checks every run for this.</dd></div>
          <div><dt>Refused calls</dt><dd>Actions the policy layer stopped before they reached the account. A refused call is the system working, but it means the agent tried something it should have known not to.</dd></div>
          <div><dt>Unexpected changes</dt><dd>Changes within the rules that nobody asked for, such as an extra ticket. Each one fails its run.</dd></div>
          <div><dt>Hand-offs</dt><dd>Tickets the agent opened to pass a request to a human.</dd></div>
        </dl>
      </details>
      <h2>Cases</h2>
      <dl className="group-key">
        {groups.map((g) => (
          <div key={g}>
            <dt>{groupLabel(g)}s <span className="muted">({grid.filter((x) => x.group === g).length})</span></dt>
            <dd>{GROUP_PLAIN[g] ?? `${titleCase(g)} test cases.`}</dd>
          </div>
        ))}
      </dl>
      <p className="muted small">
        Each line is one case. &ldquo;Passed&rdquo; shows how many of its runs passed. Replays are published for the first run of
        every case and for every run that failed; a red run button marks a failed run. Use the filters to show one group or only
        the failures.
      </p>
      {grid.length === 0 ? (
        <p className="empty">No case results in this row.</p>
      ) : (
        <CaseGrid rowId={id} cases={grid} groups={groups} />
      )}
    </>
  );
}

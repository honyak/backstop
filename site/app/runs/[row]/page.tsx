import Link from "next/link";
import { notFound } from "next/navigation";
import { CaseGrid, type GridCase } from "@/components/CaseGrid";
import { getAgents, getCases, getRow, getRows, getRuns, rowSlug, totalDenied, totalRuns } from "@/lib/data";
import { customerLabel, pct, sortGroups } from "@/lib/format";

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
        Agent <code>{row.agent_version}</code> on {row.model}
      </h1>
      <p className="muted" style={{ marginTop: 8 }}>
        {c.kind}
        {c.detail ? `: ${c.detail}` : ""}.{agent ? ` ${agent.summary}` : ""}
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
      {Object.keys(row.denied_by_rule).length > 0 && (
        <p className="small muted" style={{ marginTop: 12 }}>
          Refused by rule:{" "}
          {Object.entries(row.denied_by_rule).map(([rule, n], i) => (
            <span key={rule}>
              {i > 0 && ", "}
              <Link href={`/policies/#${rule}`}>{rule}</Link> {n}
            </span>
          ))}
        </p>
      )}
      <h2>Cases</h2>
      <p className="muted small">
        Replays are published for the first run of every case and for every run that failed. Open one to step through the conversation.
      </p>
      {grid.length === 0 ? (
        <p className="empty">No case results in this row.</p>
      ) : (
        <CaseGrid rowId={id} cases={grid} groups={groups} />
      )}
    </>
  );
}

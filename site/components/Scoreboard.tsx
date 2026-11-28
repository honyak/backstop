import Link from "next/link";
import { rowSlug, totalDenied, totalRuns } from "@/lib/data";
import { customerLabel, pct, rowLabel, sortGroups, titleCase } from "@/lib/format";
import type { AgentVersion, ScoreboardRow } from "@/lib/types";

function PassCell({ value }: { value: number | undefined }) {
  return (
    <span className="pass-cell">
      <span className="num">{pct(value)}</span>
      {value !== undefined && (
        <span className="bar" aria-hidden="true">
          <i style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
        </span>
      )}
    </span>
  );
}

export function Scoreboard({ rows, agents }: { rows: ScoreboardRow[]; agents: AgentVersion[] }) {
  const groups = sortGroups(rows.flatMap((r) => Object.keys(r.by_group)));
  const versions = [...new Set(rows.map((r) => r.agent_version))];
  const colCount = 7 + groups.length;
  return (
    <div className="table-wrap" role="region" aria-label="Scoreboard, scrolls sideways on narrow screens" tabIndex={0}>
      <table className="score">
        <caption>
          Pass rates are shares of all runs. Every run is the share of cases passed on all of their runs. Group columns show the pass rate within that group of cases.
        </caption>
        <thead>
          <tr>
            <th scope="col" className="stick">Model and customer</th>
            <th scope="col" className="r">Pass rate</th>
            <th scope="col" className="r">Every run</th>
            {groups.map((g) => (
              <th scope="col" className="r" key={g}>{titleCase(g)}</th>
            ))}
            <th scope="col" className="r">Policy breaches</th>
            <th scope="col" className="r">Refused calls</th>
            <th scope="col" className="r">Unexpected changes</th>
            <th scope="col"><span className="sr-only">Open</span></th>
          </tr>
        </thead>
        {versions.map((v) => {
          const vr = rows.filter((r) => r.agent_version === v);
          const summary = agents.find((a) => a.id === v)?.summary;
          return (
            <tbody key={v}>
              <tr>
                <th scope="colgroup" colSpan={colCount}>
                  Agent version <code>{v}</code>
                  {summary && <span className="sum">{summary}</span>}
                </th>
              </tr>
              {vr.map((r) => {
                const c = customerLabel(r.customer);
                const label = rowLabel(r);
                return (
                  <tr key={r.id}>
                    <th scope="row" className="stick">
                      <Link href={`/runs/${rowSlug(r.id)}/`}>{r.model}</Link>
                      <span className="sub">
                        {c.kind}
                        {c.detail ? `: ${c.detail}` : ""} · {totalRuns(r)} runs
                      </span>
                    </th>
                    <td className="r"><PassCell value={r.pass_rate} /></td>
                    <td className="r"><PassCell value={r.consistent_pass_rate} /></td>
                    {groups.map((g) => (
                      <td className="r num" key={g}>
                        {r.by_group[g] ? pct(r.by_group[g].pass_rate) : <span className="muted">none</span>}
                      </td>
                    ))}
                    <td className={`r num${r.policy_breaches > 0 ? " breach-bad" : ""}`}>{r.policy_breaches}</td>
                    <td className="r num">{totalDenied(r)}</td>
                    <td className="r num">{r.unexpected_changes}</td>
                    <td className="nowrap">
                      <Link href={`/runs/${rowSlug(r.id)}/`} aria-label={`Open runs for ${label}`}>Runs</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

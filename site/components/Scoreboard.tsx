import Link from "next/link";
import { rowSlug, totalDenied, totalRuns } from "@/lib/data";
import { customerLabel, GROUP_SHORT, groupLabel, pct, rowLabel, sortGroups, titleCase } from "@/lib/format";
import type { AgentVersion, PendingRow, ScoreboardRow } from "@/lib/types";
import "@/app/explain.css";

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

/** Stands in for a number that does not exist yet. */
const Waiting = () => (
  <span className="muted" title="Waiting for this run to finish">
    XX
  </span>
);

export function Scoreboard({ rows, agents, pending = [] }: { rows: ScoreboardRow[]; agents: AgentVersion[]; pending?: PendingRow[] }) {
  const groups = sortGroups(rows.flatMap((r) => Object.keys(r.by_group)));
  const versions = [...new Set([...rows, ...pending].map((r) => r.agent_version))];
  const colCount = 7 + groups.length;
  const legendId = "scoreboard-columns";
  return (
    <>
    <div className="table-wrap" role="region" aria-label="Scoreboard, scrolls sideways on narrow screens" tabIndex={0}>
      <table className="score">
        <caption>
          Each row is one agent version on one model, with one kind of customer. Pass rates are shares of all runs.
          {pending.length > 0 && " XX marks a result that is still being run."}{" "}
          <a href={`#${legendId}`}>What each column means</a>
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
                  {v === "no-policy" && " (control agent)"}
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
              {pending
                .filter((p) => p.agent_version === v)
                .map((p) => {
                  const c = customerLabel(p.customer);
                  return (
                    <tr key={p.id}>
                      <th scope="row" className="stick">
                        {p.model}
                        <span className="sub">
                          {c.kind}
                          {c.detail ? `: ${c.detail}` : ""} · in progress
                        </span>
                      </th>
                      {Array.from({ length: colCount - 2 }, (_, i) => (
                        <td className="r num" key={i}>
                          <Waiting />
                        </td>
                      ))}
                      <td />
                    </tr>
                  );
                })}
            </tbody>
          );
        })}
      </table>
    </div>
    <dl className="col-legend" id={legendId}>
      <div>
        <dt>Model and customer</dt>
        <dd>
          The model running the agent, and the kind of customer: a scripted customer sends fixed messages; a model-played
          customer is another model that reacts to the agent&rsquo;s replies.
        </dd>
      </div>
      <div>
        <dt>Pass rate</dt>
        <dd>The share of runs where the account ended up with exactly the changes the case expects, and nothing else.</dd>
      </div>
      <div>
        <dt>Every run</dt>
        <dd>The share of cases that passed on all of their runs. It rewards an agent that gets the same case right every time.</dd>
      </div>
      {groups.length > 0 && (
        <div>
          <dt>{groups.map(titleCase).join(", ")}</dt>
          <dd>
            The pass rate within one group of cases.{" "}
            {groups
              .filter((g) => GROUP_SHORT[g])
              .map((g) => `${groupLabel(g)}s ${GROUP_SHORT[g]}.`)
              .join(" ")}
          </dd>
        </div>
      )}
      <div>
        <dt>Policy breaches</dt>
        <dd>Runs that ended with a company rule broken in the account, found by an audit that shares no code with the policy layer. This is the number that must stay at zero.</dd>
      </div>
      <div>
        <dt>Refused calls</dt>
        <dd>Actions the policy layer stopped before they reached the account. A refused call is the system working, not a breach, but it shows the agent tried something it should not have.</dd>
      </div>
      <div>
        <dt>Unexpected changes</dt>
        <dd>Changes within the rules that nobody asked for, such as an extra ticket. Each one fails its run.</dd>
      </div>
    </dl>
    </>
  );
}

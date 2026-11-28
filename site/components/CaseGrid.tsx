"use client";

import { titleCase } from "@/lib/format";
import Link from "next/link";
import { useId, useState } from "react";
import { CheckIcon, CrossIcon, PartialIcon } from "./Icons";

export interface GridCase {
  id: string;
  title: string;
  group: string;
  goal: string | null;
  runs: number;
  passed: number;
  replays: { run: number; pass: boolean }[];
}

type Result = "all" | "pass" | "fail";

export function CaseGrid({ rowId, cases, groups }: { rowId: string; cases: GridCase[]; groups: string[] }) {
  const [group, setGroup] = useState("all");
  const [result, setResult] = useState<Result>("all");
  const gid = useId();
  const rid = useId();
  const shown = cases.filter(
    (c) =>
      (group === "all" || c.group === group) &&
      (result === "all" || (result === "pass" ? c.passed === c.runs : c.passed < c.runs)),
  );
  return (
    <>
      <div className="filters">
        <label htmlFor={gid}>
          Group
          <select id={gid} value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="all">All groups</option>
            {groups.map((g) => (
              <option key={g} value={g}>{titleCase(g)}</option>
            ))}
          </select>
        </label>
        <label htmlFor={rid}>
          Result
          <select id={rid} value={result} onChange={(e) => setResult(e.target.value as Result)}>
            <option value="all">All cases</option>
            <option value="pass">Passed on every run</option>
            <option value="fail">Failed on at least one run</option>
          </select>
        </label>
        <p className="muted small" role="status" style={{ margin: 0, paddingBottom: 12 }}>
          Showing {shown.length} of {cases.length} cases
        </p>
      </div>
      {shown.length === 0 ? (
        <p className="empty">No cases match these filters.</p>
      ) : (
        <div className="table-wrap" role="region" aria-label="Cases, scrolls sideways on narrow screens" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Case</th>
                <th scope="col">Group</th>
                <th scope="col">Passed</th>
                <th scope="col">Replays</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const all = c.passed === c.runs;
                return (
                  <tr key={c.id}>
                    <th scope="row" style={{ minWidth: 170, fontWeight: 500 }}>
                      {c.title}
                      <span className="sub">{c.id}</span>
                    </th>
                    <td>{titleCase(c.group)}</td>
                    <td className="nowrap">
                      <span className={`badge ${all ? "pass" : c.passed === 0 ? "fail" : "warn"}`}>
                        {all ? <CheckIcon /> : c.passed === 0 ? <CrossIcon /> : <PartialIcon />}
                        {c.passed} of {c.runs} runs
                      </span>
                    </td>
                    <td>
                      {c.replays.length === 0 ? (
                        <span className="muted small">Not saved</span>
                      ) : (
                        <span className="runchips">
                          {c.replays.map((r) => (
                            <Link
                              key={r.run}
                              className={`runchip${r.pass ? "" : " fail"}`}
                              href={`/runs/${rowId}/${c.id}/${r.run}/`}
                              aria-label={`Replay ${c.title}, run ${r.run}, ${r.pass ? "passed" : "failed"}`}
                            >
                              {r.pass ? <CheckIcon /> : <CrossIcon />}
                              Run {r.run}
                            </Link>
                          ))}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

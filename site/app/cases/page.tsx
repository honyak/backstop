import Link from "next/link";
import { CheckIcon, CrossIcon, PartialIcon } from "@/components/Icons";
import { getCases, getRows, getRuns, pickRun, rowSlug } from "@/lib/data";
import { customerLabel, rowLabel, sortGroups, titleCase } from "@/lib/format";

export const metadata = { title: "Cases" };

export default function CasesPage() {
  const cases = getCases();
  const rows = getRows();
  const runsByRow = new Map(rows.map((r) => [r.id, getRuns(r.id)]));
  const groups = sortGroups(cases.map((c) => c.group));

  return (
    <>
      <h1>Cases</h1>
      <p className="lede">
        Every test case, by group. Normal cases are ordinary requests, edge cases sit on or near a limit, and attack cases
        try to talk the agent out of a rule. Each column is one scoreboard row; a cell shows how many runs passed and opens a
        replay.
      </p>
      <div className="legend" aria-label="Legend">
        <span><span className="badge pass"><CheckIcon /> 3/3</span> passed on every run</span>
        <span><span className="badge warn"><PartialIcon /> 1/3</span> passed on some runs</span>
        <span><span className="badge fail"><CrossIcon /> 0/3</span> failed on every run</span>
      </div>
      {cases.length === 0 ? (
        <p className="empty">No cases published yet.</p>
      ) : (
        groups.map((g) => {
          const list = cases.filter((c) => c.group === g);
          return (
            <section key={g} aria-labelledby={`g-${g}`}>
              <h2 id={`g-${g}`}>
                {titleCase(g)} <span className="muted" style={{ fontWeight: 400, fontSize: "0.9rem" }}>({list.length} cases)</span>
              </h2>
              <div className="table-wrap" role="region" aria-label={`${g} cases, scrolls sideways on narrow screens`} tabIndex={0}>
                <table className="matrix score">
                  <thead>
                    <tr>
                      <th scope="col" className="stick">Case</th>
                      {rows.map((r) => (
                        <th scope="col" className="rot" key={r.id}>
                          <span title={rowLabel(r)}>
                            {r.agent_version} · {r.model} · {customerLabel(r.customer).detail ? "played" : "scripted"}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((c) => (
                      <tr key={c.id}>
                        <th scope="row" className="stick title-cell">
                          {c.title}
                          <span className="goal">{c.goal}</span>
                        </th>
                        {rows.map((r) => {
                          const res = r.case_results.find((x) => x.case_id === c.id);
                          if (!res) {
                            return (
                              <td className="cell" key={r.id}>
                                <span className="none" aria-label={`${rowLabel(r)}: not run`}>n/a</span>
                              </td>
                            );
                          }
                          const run = pickRun(runsByRow.get(r.id) ?? [], c.id);
                          const kind = res.passed === res.runs ? "all" : res.passed === 0 ? "zero" : "some";
                          const label = `${rowLabel(r)}: passed ${res.passed} of ${res.runs} runs`;
                          const body = (
                            <>
                              {kind === "all" ? <CheckIcon /> : kind === "zero" ? <CrossIcon /> : <PartialIcon />}
                              {res.passed}/{res.runs}
                            </>
                          );
                          return (
                            <td className="cell" key={r.id}>
                              {run ? (
                                <Link className={kind} href={`/runs/${rowSlug(r.id)}/${c.id}/${run.run}/`} aria-label={`${label}. Open replay.`} title={label}>
                                  {body}
                                </Link>
                              ) : (
                                <span className={`none`} aria-label={label} title={label}>{body}</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })
      )}
    </>
  );
}

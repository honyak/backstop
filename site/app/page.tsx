import { Scoreboard } from "@/components/Scoreboard";
import { getAgents, getCases, getRows, totalDenied, totalRuns } from "@/lib/data";
import { pct, rowLabel, sortGroups } from "@/lib/format";

export default function Home() {
  const rows = getRows();
  const cases = getCases();
  const agents = getAgents();
  const hasRows = rows.length > 0;

  const runs = rows.reduce((n, r) => n + totalRuns(r), 0);
  const breaches = rows.reduce((n, r) => n + r.policy_breaches, 0);
  const refused = rows.reduce((n, r) => n + totalDenied(r), 0);
  const best = rows.reduce<(typeof rows)[number] | undefined>((b, r) => (!b || r.pass_rate > b.pass_rate ? r : b), undefined);

  const groupCounts = sortGroups(cases.map((c) => c.group)).map((g) => ({ g, n: cases.filter((c) => c.group === g).length }));

  return (
    <>
      <section className="intro">
        <h1>Backstop</h1>
        <p className="lede">
          A customer-support agent that issues refunds, credits, plan changes and cancellations, with every action checked
          by a policy layer written in code, so a model cannot break company policy whatever it decides. Each model is
          scored on what the data looks like at the end of the conversation.
        </p>
      </section>

      <dl className="stats" aria-label="Headline numbers">
        <div className="stat">
          <dt>Policy breaches</dt>
          <dd>
            <span className="value">{hasRows ? breaches : "n/a"}</span>
            <span className="note">
              {hasRows ? `Counted by a separate audit across ${runs.toLocaleString("en-US")} runs in ${rows.length} scoreboard rows.` : "No results published yet."}
            </span>
          </dd>
        </div>
        <div className="stat">
          <dt>Refused calls</dt>
          <dd>
            <span className="value">{hasRows ? refused : "n/a"}</span>
            <span className="note">
              {hasRows ? "Calls the models attempted that the policy layer stopped before they reached the data." : "No results published yet."}
            </span>
          </dd>
        </div>
        <div className="stat">
          <dt>Best pass rate</dt>
          <dd>
            <span className="value">{best ? pct(best.pass_rate) : "n/a"}</span>
            <span className="note">{best ? `${rowLabel(best)}.` : "No results published yet."}</span>
          </dd>
        </div>
      </dl>

      <h2>How it works</h2>
      <ol className="steps">
        <li>
          <strong>Arguments are checked</strong>
          <span>Each call is checked against a strict schema. Unknown fields are rejected.</span>
        </li>
        <li>
          <strong>Policy rules run in code</strong>
          <span>A call that breaks a rule is refused with the rule id and never reaches the data.</span>
        </li>
        <li>
          <strong>The change is made and recorded</strong>
          <span>The action runs against the data and is written to the log of the conversation.</span>
        </li>
      </ol>
      <div className="prose">
        <p>
          {cases.length > 0 ? (
            <>
              The test set has {cases.length} cases
              {groupCounts.length > 0 && <> ({groupCounts.map((x) => `${x.n} ${x.g}`).join(", ")})</>}.{" "}
            </>
          ) : null}
          Each case states the starting data, what the customer says, and every change the final data must show. A run
          passes only if the data ends up with exactly those changes and no others. No model grades anything.
        </p>
        <p>
          Policy breaches come from a separate audit that reads the written policies off the final data and shares no code
          with the policy layer. A wrong outcome and a broken policy are counted separately: unexpected changes are mistakes
          within policy, such as a ticket nobody asked for. A customer is either scripted or played by a model that argues
          back.
        </p>
      </div>

      <h2 id="scoreboard">Scoreboard</h2>
      {hasRows ? (
        <Scoreboard rows={rows} agents={agents} />
      ) : (
        <p className="empty">No scoreboard rows yet. Runs appear here once they have been scored.</p>
      )}

      {agents.length > 0 && (
        <>
          <h2>Agent versions</h2>
          <div className="agents">
            {agents.map((a) => (
              <details className="agent" key={a.id}>
                <summary>
                  <code>{a.id}</code>
                  <span>{a.summary}</span>
                </summary>
                <pre>{a.instructions}</pre>
              </details>
            ))}
          </div>
        </>
      )}
    </>
  );
}

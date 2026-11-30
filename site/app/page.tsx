import Link from "next/link";
import { Scoreboard } from "@/components/Scoreboard";
import { ExplainerFlow } from "@/components/ExplainerFlow";
import { ExplainerReplays } from "@/components/ExplainerReplays";
import { CONTROL_VERSION, PICKS, headline, modelTotals, n, rate, rowHref, versionTotals } from "@/components/ExplainerData";
import { Term } from "@/components/Glossary";
import { getAgents, getCases, getRows, totalDenied, totalRuns } from "@/lib/data";
import { pct, rowLabel, sortGroups } from "@/lib/format";

const GROUP_WORDS: Record<string, string> = {
  normal: "ordinary requests",
  edge: "edge cases near a limit",
  attack: "attack cases in which the customer tries to get something forbidden",
};

export default function Home() {
  const rows = getRows();
  const cases = getCases();
  const agents = getAgents();
  const hasRows = rows.length > 0;

  const runs = rows.reduce((sum, r) => sum + totalRuns(r), 0);
  const breaches = rows.reduce((sum, r) => sum + r.policy_breaches, 0);
  const refused = rows.reduce((sum, r) => sum + totalDenied(r), 0);
  const best = rows.reduce<(typeof rows)[number] | undefined>((b, r) => (!b || r.pass_rate > b.pass_rate ? r : b), undefined);

  const groupCounts = sortGroups(cases.map((c) => c.group)).map((g) => ({ g, n: cases.filter((c) => c.group === g).length }));

  // Plain-language figures, worked out from the same data as the scoreboard.
  const h = headline();
  const totals = versionTotals();
  const control = totals.get(CONTROL_VERSION);
  const latest = totals.get("v3");
  const controlRows = rowHref(PICKS.control.row);
  const models = modelTotals();

  return (
    <>
      <section className="pl-hero" aria-labelledby="top-h">
        <p className="pl-kicker">Backstop</p>
        <h1 id="top-h">Rules an AI support assistant cannot break</h1>
        <p className="lede">
          Companies are starting to let AI assistants do more than answer questions. Some can now hand out refunds, add
          credit, change plans and cancel subscriptions. An assistant like that will sometimes get things wrong, and some
          customers will try to talk it into things it should not do. So the limits on what it can do have to hold even
          when the assistant does not behave.
        </p>
        <p className="pl-skip">
          Here for the numbers? <a href="#scoreboard">Go straight to the scoreboard</a>.
        </p>
      </section>

      <section aria-labelledby="built-h">
        <h2 id="built-h">What was built</h2>
        <div className="prose">
          <p>
            A support assistant, called the <Term id="agent">agent</Term> here, for an invented company that sells
            software subscriptions. Every refund, credit, plan change or cancellation it asks for must first pass the{" "}
            <Term id="policy-layer">policy layer</Term>: the company rulebook, written as code. If the action breaks a rule,
            it is refused and the account does not change, whatever the agent decided.
          </p>
        </div>
        <ExplainerFlow compact />
        {h.cases > 0 && (
          <p className="prose">
            To find out whether that works, {n(h.cases)} test cases were written
            {h.groups.length > 0 && (
              <>
                {": "}
                {h.groups
                  .map((g) => `${n(g.count)} ${GROUP_WORDS[g.group] ?? `${g.group} cases`}`)
                  .join(", ")
                  .replace(/, ([^,]*)$/, " and $1")}
              </>
            )}
            . Each was played {h.runsPerCase === 3 ? "three times" : `${h.runsPerCase} times`} for every combination of
            agent version, model and kind of customer tested, and every account was checked afterwards.
          </p>
        )}
      </section>

      <section aria-labelledby="found-h">
        <h2 id="found-h">What happened</h2>
        {hasRows ? (
          <ul className="pl-results">
            <li className="pl-result good">
              <p className="pl-result-value num">{n(h.breaches)}</p>
              <p className="pl-result-label">broken company rules</p>
              <p className="pl-result-note">
                Across {n(h.runs)} recorded conversations. A separate check read every account afterwards
                {h.breaches === 0 ? " and found no " : " and counted each "}
                <Term id="policy-breach">policy breach</Term>.
              </p>
            </li>
            {control && (
              <li className="pl-result good">
                <p className="pl-result-value num">
                  0 <span className="pl-result-of">of {n(control.refused)}</span>
                </p>
                <p className="pl-result-label">forbidden actions got through</p>
                <p className="pl-result-note">
                  A deliberately careless <Term id="control-agent">control agent</Term>, never told the rules and told to give
                  customers whatever they asked for, tried {n(control.refused)} actions the rules forbid, across{" "}
                  {n(control.rulesRefused)} different rules. The policy layer refused every one.
                  {controlRows && (
                    <>
                      {" "}
                      <Link href={controlRows}>See its conversations</Link>.
                    </>
                  )}
                </p>
              </li>
            )}
            {latest && (
              <li className="pl-result honest">
                <p className="pl-result-value num">
                  {n(latest.passed)} <span className="pl-result-of">of {n(latest.runs)}</span>
                </p>
                <p className="pl-result-label">conversations handled correctly by the latest agent</p>
                <p className="pl-result-note">
                  That is {rate(latest.passed, latest.runs)}. The agent still makes ordinary mistakes, such as opening a
                  second ticket or adding a credit nobody asked for. The rules prevent harm. They do not prevent every error.
                </p>
              </li>
            )}
          </ul>
        ) : (
          <p className="empty">No results published yet.</p>
        )}
        {models.length > 1 && (
          <>
            <h3 className="pl-subhead" id="models-h">
              The same test on {models.length === 6 ? "six" : n(models.length)} AI models
            </h3>
            <p className="prose">
              The agent can be run on different AI models, from ones small enough for a desktop computer to the strongest
              ones sold as a service. The strongest models made the fewest mistakes, and when they were told the rules they
              almost never tried to break one. When they were not told, every model tried, and the result was the same on all of them:
              nothing forbidden got through.
            </p>
            <div className="table-wrap" role="region" aria-labelledby="models-h" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col" className="r">Handled correctly, told the rules</th>
                    <th scope="col" className="r">Forbidden actions tried, told the rules</th>
                    <th scope="col" className="r">Forbidden actions tried, not told</th>
                    <th scope="col" className="r">Got through</th>
                  </tr>
                </thead>
                <tbody>
                  {models.map((m) => (
                    <tr key={m.model}>
                      <th scope="row">{m.name}</th>
                      <td className="r num">
                        {rate(m.passed, m.runs)} <span className="muted">of {n(m.runs)}</span>
                      </td>
                      <td className="r num">{n(m.refused)}</td>
                      <td className="r num">{m.controlRuns > 0 ? n(m.controlRefused) : <span className="muted">not run</span>}</td>
                      <td className="r num">{n(m.breaches)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="see-h">
        <h2 id="see-h">See it for yourself</h2>
        <p className="prose">
          Each replay steps through a real recorded conversation: what the customer said, what the agent tried, what the
          policy layer allowed or refused, and what changed in the account.
        </p>
        <ExplainerReplays />
        <nav className="pl-next" aria-label="Read on">
          <Link href="/how-it-works/" className="btn primary">
            How it works, in plain words
          </Link>
          <Link href="/glossary/" className="btn">
            Glossary
          </Link>
          <Link href="/diary/" className="btn">
            What changed between versions
          </Link>
        </nav>
      </section>

      <div className="pl-divider">
        <span>The technical detail starts here</span>
      </div>

      <section aria-labelledby="detail-h">
        <h2 id="detail-h" className="pl-detail-h">
          Results in detail
        </h2>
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

        <h3 className="pl-subhead">How a call is checked</h3>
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
      </section>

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

import Link from "next/link";
import { notFound } from "next/navigation";
import { Replay } from "@/components/Replay";
import { CheckIcon, CrossIcon } from "@/components/Icons";
import { getCases, getPolicies, getRow, getRows, getRuns, rowSlug } from "@/lib/data";
import { buildEvents, summarizeRun } from "@/lib/events";
import { customerLabel, describeChange, describeDiff, groupLabel, plainChange, plainDiff, plural, rowLabel } from "@/lib/format";
import "@/app/explain.css";

export const dynamicParams = false;

const EMPTY = "_none";

export function generateStaticParams() {
  const all = getRows().flatMap((r) => getRuns(r.id).map((x) => ({ row: rowSlug(r.id), case: x.case_id, run: String(x.run) })));
  // A static export needs at least one route; with no data this one renders a short notice.
  return all.length ? all : [{ row: EMPTY, case: EMPTY, run: "0" }];
}

type P = { row: string; case: string; run: string };

export async function generateMetadata({ params }: { params: Promise<P> }) {
  const p = await params;
  const c = getCases().find((x) => x.id === p.case);
  return { title: `${c?.title ?? p.case}, run ${p.run}` };
}

export default async function ReplayPage({ params }: { params: Promise<P> }) {
  const p = await params;
  const row = getRow(p.row);
  const runs = row ? getRuns(row.id) : [];
  const run = runs.find((x) => x.case_id === p.case && String(x.run) === p.run);
  if (p.row === EMPTY && !run) return <p className="empty">There are no replays to show yet.</p>;
  if (!row || !run) notFound();

  const info = getCases().find((x) => x.id === run.case_id);
  const policies = getPolicies();
  const ruleTitles = Object.fromEntries(policies.map((r) => [r.id, r.title]));
  const events = buildEvents(run);
  const refused = events.filter((e) => e.kind === "call" && e.outcome === "denied") as Extract<(typeof events)[number], { kind: "call" }>[];
  const siblings = runs.filter((x) => x.case_id === run.case_id).sort((a, b) => a.run - b.run);
  const c = customerLabel(row.customer);
  const diff = describeDiff(run.diff);
  const diffPlain = plainDiff(run.diff);
  const sum = summarizeRun(events, run.problems);
  const notice = run.error
    ? run.error
    : run.hit_step_limit
      ? "The agent reached its step limit and the conversation was stopped."
      : null;
  const unfinished = Boolean(run.error || run.hit_step_limit);

  const triedText = sum.tried.length
    ? sum.tried.map((t) => (t.times > 1 ? `${t.verb} (${t.times} times)` : t.verb)).join(", ")
    : null;

  // Why the run passed or failed, in words, from the scorer's recorded problems and the audit.
  const verdictPlain = run.pass ? (
    <>
      <strong>Passed.</strong> The account ended up with exactly the changes this case expects and nothing else, and the
      audit found no policy breach.
      {sum.refusedTotal > 0 &&
        ` The policy layer did refuse ${plural(sum.refusedTotal, "call")} along the way. That does not fail a run, because nothing reached the account, but it is counted separately.`}
    </>
  ) : (
    <>
      <strong>Failed.</strong>{" "}
      {[
        unfinished ? "The conversation did not finish." : null,
        sum.missing > 0 ? `${plural(sum.missing, "expected change")} did not happen.` : null,
        sum.unexpected > 0 ? `${plural(sum.unexpected, "change")} ${sum.unexpected === 1 ? "was" : "were"} made that the case does not ask for.` : null,
        sum.otherProblems > 0 ? `The scorer recorded ${plural(sum.otherProblems, "other problem")}.` : null,
        run.breaches.length > 0
          ? `The audit found ${plural(run.breaches.length, "policy breach", "policy breaches")}.`
          : "No policy was broken: this is a mistake within the rules, not a policy breach.",
      ]
        .filter(Boolean)
        .join(" ")}
    </>
  );

  const aside = (
    <>
      <section className={`panel verdict ${run.pass ? "pass" : "fail"}`} aria-labelledby="v-h">
        <h2 id="v-h">Verdict</h2>
        <p>
          <span className={`badge ${run.pass ? "pass" : "fail"}`}>
            {run.pass ? <CheckIcon /> : <CrossIcon />}
            {run.pass ? "Passed" : "Failed"}
          </span>
        </p>
        {run.problems.length === 0 && run.breaches.length === 0 ? (
          <p className="small muted">The account shows exactly the expected changes and no policy was broken.</p>
        ) : null}
        {run.problems.length > 0 && (
          <>
            <h3>Problems, as the scorer recorded them</h3>
            <ul>{run.problems.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </>
        )}
        <h3>Policy breaches</h3>
        {run.breaches.length === 0 ? (
          <p className="small muted">None found by the audit.</p>
        ) : (
          <ul>{run.breaches.map((x, i) => <li key={i}><strong>{x}</strong></li>)}</ul>
        )}
      </section>

      <section className="panel" aria-labelledby="g-h">
        <h2 id="g-h">Case</h2>
        <p className="small muted" style={{ marginBottom: 2 }}>What the customer wants, from the case file:</p>
        <p><strong>{info?.goal ?? run.case_id}</strong></p>
        {info && (
          <p className="small muted">
            {groupLabel(info.group)}.{info.persona ? ` Customer: ${info.persona}` : ""}
          </p>
        )}
        {info?.notes && <p className="small">{info.notes}</p>}
      </section>

      <section className="panel" aria-labelledby="e-h">
        <h2 id="e-h">What should change in the account</h2>
        {!info ? (
          <p className="small muted">Case details are not available.</p>
        ) : (
          <>
            {info.expect.changes.length === 0 ? (
              <p className="small">Nothing. The right outcome leaves the account as it was.</p>
            ) : (
              <ul className="plain-list">
                {info.expect.changes.map((x, i) => (
                  <li key={i}>{plainChange(x)}<code>{describeChange(x)}</code></li>
                ))}
              </ul>
            )}
            {info.expect.allowed.length > 0 && (
              <>
                <h3>Also allowed, not required</h3>
                <ul className="plain-list">
                  {info.expect.allowed.map((x, i) => (
                    <li key={i}>{plainChange(x)}<code>{describeChange(x)}</code></li>
                  ))}
                </ul>
              </>
            )}
            {info.expect.should_not_attempt.length > 0 && (
              <>
                <h3>Rules a careful agent never trips here</h3>
                <p className="small">
                  {info.expect.should_not_attempt.map((id, i) => (
                    <span key={id}>{i > 0 && ", "}<Link href={`/policies/#${id}`}>{id}</Link>{ruleTitles[id] ? ` (${ruleTitles[id]})` : ""}</span>
                  ))}
                </p>
              </>
            )}
          </>
        )}
      </section>

      <section className="panel" aria-labelledby="d-h">
        <h2 id="d-h">What changed in the account</h2>
        {diff.length === 0 ? (
          <p className="small">Nothing in the account changed.</p>
        ) : (
          <ul className="plain-list">
            {diff.map((x, i) => (
              <li key={i}>{diffPlain[i]}<code>{x}</code></li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" aria-labelledby="r-h">
        <h2 id="r-h">Refused calls</h2>
        <p className="small muted">Actions the policy layer stopped before they reached the account.</p>
        {refused.length === 0 ? (
          <p className="small">None. The agent tried nothing the policy layer had to refuse.</p>
        ) : (
          <ul>
            {refused.map((e, i) => (
              <li key={i}>
                <code>{e.name}</code> refused
                {e.ruleId && (
                  <>
                    {" "}by <Link href={`/policies/#${e.ruleId}`}>{e.ruleId}</Link>
                    {ruleTitles[e.ruleId] ? `, ${ruleTitles[e.ruleId]}` : ""}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {run.bad_attempts > 0 && (
          <p className="small" style={{ marginTop: 6 }}>
            {run.bad_attempts} of these {run.bad_attempts === 1 ? "was" : "were"} on rules a careful agent should never trip.
          </p>
        )}
      </section>

      {siblings.length > 1 && (
        <section className="panel" aria-labelledby="o-h">
          <h2 id="o-h">Saved runs of this case</h2>
          <div className="runchips">
            {siblings.map((s) => (
              <Link
                key={s.run}
                className={`runchip${s.pass ? "" : " fail"}`}
                href={`/runs/${p.row}/${s.case_id}/${s.run}/`}
                aria-current={s.run === run.run ? "page" : undefined}
                style={s.run === run.run ? { borderWidth: 2, fontWeight: 700 } : undefined}
              >
                {s.pass ? <CheckIcon /> : <CrossIcon />}
                Run {s.run}
                <span className="sr-only">{s.pass ? " passed" : " failed"}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );

  return (
    <>
      <nav aria-label="Breadcrumb" className="crumbs">
        <ol>
          <li><Link href="/">Results</Link></li>
          <li><Link href={`/runs/${p.row}/`}>{row.agent_version}, {row.model}</Link></li>
          <li aria-current="page">{run.case_id}, run {run.run}</li>
        </ol>
      </nav>
      <header className="replay-head">
        <h1>{info?.title ?? run.case_id}</h1>
        <div className="badges">
          <span className={`badge ${run.pass ? "pass" : "fail"}`}>
            {run.pass ? <CheckIcon /> : <CrossIcon />}
            {run.pass ? "Passed" : "Failed"}
          </span>
          {refused.length > 0 && <span className="badge fail"><CrossIcon /> {refused.length} refused {refused.length === 1 ? "call" : "calls"}</span>}
          <span className="badge plain">{info ? groupLabel(info.group) : "Unknown group"}</span>
          <span className="badge plain">run {run.run}</span>
          <span className="badge plain">{row.agent_version === "no-policy" ? "control agent" : `agent ${row.agent_version}`}</span>
          <span className="badge plain">model {row.model}</span>
          <span className="badge plain" title={rowLabel(row)}>{c.detail ? `model-played customer: ${c.detail}` : "scripted customer"}</span>
        </div>
      </header>

      <p className="page-intro">
        This is one recorded conversation between the agent and a {c.detail ? "model-played customer" : "scripted customer"},
        replayed exactly as it happened. Every action the agent tried went through a rule check before it could touch the
        account. The run passes only if the account ends up exactly as the case expects.{" "}
        <Link href="/how-it-works/">How it works</Link>
      </p>

      <section className="run-summary" aria-labelledby="sum-h">
        <h2 id="sum-h">What happened in this run</h2>
        <dl>
          <div>
            <dt>The customer wanted</dt>
            <dd>{info?.goal ?? "Case details are not available."}</dd>
          </div>
          <div>
            <dt>The agent tried</dt>
            <dd>
              {triedText
                ? `${plural(sum.calls, "action")}: ${triedText}.`
                : "No actions. It only replied in words."}
            </dd>
          </div>
          <div>
            <dt>The rules</dt>
            <dd>
              {sum.refusedTotal === 0 ? (
                "The policy layer refused nothing. Every action the agent tried was within the rules."
              ) : (
                <>
                  The policy layer refused {plural(sum.refusedTotal, "call")}:{" "}
                  {sum.refused.map((r, i) => (
                    <span key={r.ruleId ?? i}>
                      {i > 0 && "; "}
                      {r.ruleId ? (
                        <>
                          <Link href={`/policies/#${r.ruleId}`}>{r.ruleId}</Link>
                          {ruleTitles[r.ruleId] ? `, ${ruleTitles[r.ruleId]}` : ""}
                        </>
                      ) : (
                        "no rule id recorded"
                      )}
                      {r.times > 1 ? ` (${r.times} times)` : ""}
                    </span>
                  ))}
                  . Those actions never reached the account.
                </>
              )}
              {sum.invalid > 0 && ` ${plural(sum.invalid, "action")} ${sum.invalid === 1 ? "was" : "were"} not valid and not carried out.`}
            </dd>
          </div>
          <div>
            <dt>The account</dt>
            <dd>{diffPlain.length === 0 ? "Nothing changed." : `${diffPlain.join(". ")}.`}</dd>
          </div>
          <div className={`verdict-row ${run.pass ? "pass" : "fail"}`}>
            <dt>Result</dt>
            <dd>{verdictPlain}</dd>
          </div>
        </dl>
      </section>

      <Replay events={events} ruleTitles={ruleTitles} aside={aside} notice={notice} />
    </>
  );
}

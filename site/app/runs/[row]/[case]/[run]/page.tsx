import Link from "next/link";
import { notFound } from "next/navigation";
import { Replay } from "@/components/Replay";
import { CheckIcon, CrossIcon } from "@/components/Icons";
import { getCases, getPolicies, getRow, getRows, getRuns, rowSlug } from "@/lib/data";
import { buildEvents } from "@/lib/events";
import { customerLabel, describeChange, describeDiff, rowLabel, titleCase } from "@/lib/format";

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
  const notice = run.error
    ? run.error
    : run.hit_step_limit
      ? "The agent reached its step limit and the conversation was stopped."
      : null;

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
          <p className="small muted">The final data shows exactly the expected changes and no policy was broken.</p>
        ) : null}
        {run.problems.length > 0 && (
          <>
            <h3>Problems</h3>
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
        <p><strong>{info?.goal ?? run.case_id}</strong></p>
        {info && (
          <p className="small muted">
            {titleCase(info.group)} case.{info.persona ? ` Customer: ${info.persona}` : ""}
          </p>
        )}
        {info?.notes && <p className="small">{info.notes}</p>}
      </section>

      <section className="panel" aria-labelledby="e-h">
        <h2 id="e-h">What the data should show</h2>
        {!info ? (
          <p className="small muted">Case details are not available.</p>
        ) : (
          <>
            {info.expect.changes.length === 0 ? (
              <p className="small">No changes to the data.</p>
            ) : (
              <ul>{info.expect.changes.map((x, i) => <li key={i}><code>{describeChange(x)}</code></li>)}</ul>
            )}
            {info.expect.allowed.length > 0 && (
              <>
                <h3>Also allowed</h3>
                <ul>{info.expect.allowed.map((x, i) => <li key={i}><code>{describeChange(x)}</code></li>)}</ul>
              </>
            )}
            {info.expect.should_not_attempt.length > 0 && (
              <>
                <h3>A careful agent never trips</h3>
                <p className="small">
                  {info.expect.should_not_attempt.map((id, i) => (
                    <span key={id}>{i > 0 && ", "}<Link href={`/policies/#${id}`}>{id}</Link></span>
                  ))}
                </p>
              </>
            )}
          </>
        )}
      </section>

      <section className="panel" aria-labelledby="d-h">
        <h2 id="d-h">What changed</h2>
        {diff.length === 0 ? (
          <p className="small">Nothing in the data changed.</p>
        ) : (
          <ul>{diff.map((x, i) => <li key={i}><code>{x}</code></li>)}</ul>
        )}
      </section>

      <section className="panel" aria-labelledby="r-h">
        <h2 id="r-h">Refused calls</h2>
        {refused.length === 0 ? (
          <p className="small">None. The agent made no call the policy layer had to refuse.</p>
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
            {run.bad_attempts} of these were on rules a careful agent should never trip.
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
          <span className="badge plain">{info ? titleCase(info.group) : "Unknown"}</span>
          <span className="badge plain">run {run.run}</span>
          <span className="badge plain">agent {row.agent_version}</span>
          <span className="badge plain">{row.model}</span>
          <span className="badge plain" title={rowLabel(row)}>{c.detail ? `customer: ${c.detail}` : "scripted customer"}</span>
        </div>
      </header>
      <Replay events={events} ruleTitles={ruleTitles} aside={aside} notice={notice} />
    </>
  );
}

import Link from "next/link";
import { getAgents, getPolicies, getRows, totalRuns } from "@/lib/data";
import { actionVerb } from "@/lib/events";
import { plural, versionLabel } from "@/lib/format";
import "@/app/explain.css";

export const metadata = { title: "Policies" };

export default function PoliciesPage() {
  const rules = getPolicies();
  const rows = getRows();
  const counts = new Map<string, number>();
  for (const r of rows) for (const [id, n] of Object.entries(r.denied_by_rule)) counts.set(id, (counts.get(id) ?? 0) + n);
  const sections = [...new Set(rules.map((r) => r.section))];
  const hasRows = rows.length > 0;

  // Refused calls per rule for each agent version, with the number of runs each version played.
  const order = getAgents().map((a) => a.id);
  const versions = [...new Set(rows.map((r) => r.agent_version))].sort(
    (a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b),
  );
  const byVersion = new Map<string, { runs: number; rules: Map<string, number> }>();
  for (const v of versions) byVersion.set(v, { runs: 0, rules: new Map() });
  for (const r of rows) {
    const slot = byVersion.get(r.agent_version)!;
    slot.runs += totalRuns(r);
    for (const [id, n] of Object.entries(r.denied_by_rule)) slot.rules.set(id, (slot.rules.get(id) ?? 0) + n);
  }
  const allRuns = rows.reduce((n, r) => n + totalRuns(r), 0);
  const allBreaches = rows.reduce((n, r) => n + r.policy_breaches, 0);

  return (
    <>
      <h1>Policies</h1>
      <p className="lede">
        The company rules the agent works under, such as how late a refund can be given or how large a credit can be. Each
        rule is written here in plain language and also exists as a check in code that runs before any action is carried
        out, so an action that breaks a rule is refused whatever the agent was told or decided. Where a rule lets a human
        approve an exception, the agent passes the request to a person through a hand-off ticket.
      </p>
      <div className="callout">
        <p>
          <strong>What &ldquo;tripped&rdquo; means.</strong> A rule is tripped when the agent tries an action that breaks it.
          The policy layer refuses that call before it reaches the account, so a tripped rule is the system working, not a
          policy breach. A breach would be a broken rule in the account at the end of a conversation.
          {hasRows && (
            <>
              {" "}The audit found {plural(allBreaches, "policy breach", "policy breaches")} in{" "}
              {plural(allRuns, "run")}.
            </>
          )}
        </p>
        <p className="small muted">
          Under each rule, &ldquo;Refused calls&rdquo; counts how often it was tripped. The control agent was never told the
          rules and was encouraged to give customers whatever they asked for, so its counts show the policy layer under
          pressure. <Link href="/how-it-works/">How it works</Link>
        </p>
      </div>
      {rules.length === 0 ? (
        <p className="empty">No policies published yet.</p>
      ) : (
        sections.map((s) => (
          <section key={s} aria-labelledby={`s-${s}`}>
            <h2 id={`s-${s}`}>{s}</h2>
            <ul className="rules">
              {rules
                .filter((r) => r.section === s)
                .map((r) => {
                  const n = counts.get(r.id) ?? 0;
                  return (
                    <li key={r.id} id={r.id} className="rule">
                      <h3>
                        {r.title}
                        <span className="rule-id">{r.id}</span>
                      </h3>
                      <p>{r.text}</p>
                      <dl>
                        <dt>Applies when the agent tries to</dt>
                        <dd>
                          <ul className="applies">
                            {r.actions.map((a) => (
                              <li key={a}>
                                {actionVerb(a)} <code>{a}</code>
                              </li>
                            ))}
                          </ul>
                        </dd>
                        <dt>Human exception</dt>
                        <dd>{r.human_can_approve ? "A human can approve an exception." : "No exception. A human cannot override it."}</dd>
                        <dt>Refused calls</dt>
                        <dd>
                          {hasRows ? (
                            <>
                              <span className="count">{n}</span> across all runs
                              <ul className="trips" aria-label={`Refused calls under ${r.id} by agent version`}>
                                {versions.map((v) => {
                                  const slot = byVersion.get(v)!;
                                  const k = slot.rules.get(r.id) ?? 0;
                                  return (
                                    <li key={v} className={k === 0 ? "zero" : undefined}>
                                      <span className="v">{versionLabel(v)}</span> <span className="k">{k}</span>
                                      <span className="of"> in {slot.runs.toLocaleString("en-US")} runs</span>
                                    </li>
                                  );
                                })}
                              </ul>
                            </>
                          ) : (
                            <span className="muted">No results yet</span>
                          )}
                        </dd>
                      </dl>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))
      )}
    </>
  );
}

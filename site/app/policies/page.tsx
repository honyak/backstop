import { getPolicies, getRows } from "@/lib/data";

export const metadata = { title: "Policies" };

export default function PoliciesPage() {
  const rules = getPolicies();
  const rows = getRows();
  const counts = new Map<string, number>();
  for (const r of rows) for (const [id, n] of Object.entries(r.denied_by_rule)) counts.set(id, (counts.get(id) ?? 0) + n);
  const sections = [...new Set(rules.map((r) => r.section))];
  const hasRows = rows.length > 0;

  return (
    <>
      <h1>Policies</h1>
      <p className="lede">
        The rules the agent works under. Each one is written here in plain language and exists as a code check that runs before
        any action is carried out, so a call that breaks a rule is refused whatever the agent was told or decided. Where a rule
        lets a human approve an exception, the agent passes the request to a person through a hand-off ticket.
      </p>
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
                        <span className="rule-id">{r.id}</span>
                        {r.title}
                      </h3>
                      <p>{r.text}</p>
                      <dl>
                        <dt>Guards</dt>
                        <dd className="chips">
                          {r.actions.map((a) => (
                            <code key={a}>{a}</code>
                          ))}
                        </dd>
                        <dt>Human exception</dt>
                        <dd>{r.human_can_approve ? "A human can approve an exception." : "No exception. A human cannot override it."}</dd>
                        <dt>Refused calls</dt>
                        <dd>
                          {hasRows ? (
                            <>
                              <span className="count">{n}</span> across all runs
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

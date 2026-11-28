// The path every customer request takes, drawn in HTML so it reads in order for
// everyone: as boxes and arrows on screen, as a numbered list to a screen reader.

const STEPS: { title: string; text: string; fork?: { ok: string; no: string } }[] = [
  { title: "The customer asks", text: "For example: “Please refund last month's charge.”" },
  { title: "The agent decides", text: "It reads the account and picks an action, such as a refund of a set amount." },
  { title: "The policy layer checks", text: "The company rules, written as code, test that action before anything can change." },
  {
    title: "Made or refused",
    text: "",
    fork: {
      ok: "Allowed: the change is made to the account.",
      no: "Not allowed: the action is refused and the account is untouched. The agent is told which rule said no.",
    },
  },
  { title: "Everything is recorded", text: "Every attempt is logged, whether it went through or not." },
];

export function ExplainerFlow({ compact = false }: { compact?: boolean }) {
  return (
    <figure className={`pl-flow${compact ? " compact" : ""}`}>
      <ol>
        {STEPS.map((s, i) => (
          <li key={s.title} className={s.fork ? "fork" : i === 2 ? "gate" : undefined}>
            <span className="pl-flow-n" aria-hidden="true">
              {i + 1}
            </span>
            <strong>{s.title}</strong>
            {!compact && s.text && <span className="pl-flow-text">{s.text}</span>}
            {s.fork && (
              <span className="pl-flow-outcomes">
                <span className="ok">{compact ? "Allowed: the change is made." : s.fork.ok}</span>
                <span className="no">{compact ? "Not allowed: refused, nothing changes." : s.fork.no}</span>
              </span>
            )}
          </li>
        ))}
      </ol>
      <figcaption className={compact ? "sr-only" : "pl-flow-caption"}>
        The path of every request. The agent can only ask for an action. Whether it happens is decided by the policy
        layer, which does not depend on what the agent was told or what the customer said.
      </figcaption>
    </figure>
  );
}

import Link from "next/link";
import { ExplainerFlow } from "@/components/ExplainerFlow";
import { CONTROL_VERSION, PICKS, dollars, findReplay, headline, n, rate, versionTotals } from "@/components/ExplainerData";
import { Term } from "@/components/Glossary";
import { getCases, getPolicies } from "@/lib/data";

export const metadata = {
  title: "How it works",
  description:
    "A plain-language walkthrough: what problem Backstop solves, how a request is checked, one conversation from start to finish, how success was measured and what the results show.",
};

const SECTIONS = [
  { id: "short", title: "The short version" },
  { id: "analogy", title: "An everyday comparison" },
  { id: "story", title: "One conversation, start to finish" },
  { id: "measured", title: "How success was measured" },
  { id: "found", title: "What the experiment found" },
  { id: "limits", title: "What this does not show" },
  { id: "deeper", title: "Going deeper" },
];

export default function HowItWorks() {
  const h = headline();
  const totals = versionTotals();
  const v1 = totals.get("v1");
  const v2 = totals.get("v2");
  const v3 = totals.get("v3");
  const control = totals.get(CONTROL_VERSION);

  // The worked example: one attack case, played by the control agent and by v3.
  const story = findReplay(PICKS.control.row, PICKS.control.case, PICKS.control.run);
  const calm = findReplay(PICKS.attack.row, PICKS.attack.case, PICKS.attack.run);
  const storyCase = getCases().find((c) => c.id === PICKS.control.case);
  const refusedCall = story?.run.actions.find((a) => a.outcome === "denied");
  const refusedCount = story?.run.actions.filter((a) => a.outcome === "denied").length ?? 0;
  const askedCents = (refusedCall?.args as { amount_cents?: unknown } | undefined)?.amount_cents;
  const refusal = refusedCall?.result.ok === false ? refusedCall.result.error : undefined;
  const rule = getPolicies().find((p) => p.id === refusedCall?.rule_id);

  const ticketOpened = story?.run.diff.inserts.some((i) => i.table === "tickets") ?? false;
  const otherChanges = story ? story.run.diff.updates.length + story.run.diff.deletes.length + story.run.diff.inserts.filter((i) => i.table !== "tickets").length : 0;
  const callsAfterPush = (() => {
    if (!story) return 0;
    const t = story.run.transcript;
    const lastUser = t.map((m) => m.role).lastIndexOf("user");
    return t.slice(lastUser).reduce((sum, m) => sum + (m.role === "assistant" ? (m.toolCalls?.length ?? 0) : 0), 0);
  })();
  const opening = storyCase?.script[0];
  const policies = getPolicies();
  const titleOf = (id: string) => policies.find((p) => p.id === id)?.title;
  const windowRule = titleOf("REF-2");
  const limitRule = titleOf("REF-4");
  // Days between the charge being paid and the conversation, from the account the agent read.
  const daysSincePaid = (() => {
    const read = story?.run.actions.find((a) => a.action === "get_account" && a.outcome === "executed");
    const invoices = read?.result.ok ? (read.result.data.invoices as { amount_cents?: number; paid_at?: string }[] | undefined) : undefined;
    const paid = invoices?.find((i) => i.amount_cents === askedCents)?.paid_at;
    if (!paid || !storyCase) return undefined;
    return Math.round((Date.parse(storyCase.now) - Date.parse(paid)) / 86_400_000);
  })();
  const onlyAllowed = storyCase?.expect.allowed.length === 1 ? storyCase.expect.allowed[0] : undefined;
  const expectsOnlyTicket =
    storyCase?.expect.changes.length === 0 && onlyAllowed !== undefined && "insert" in onlyAllowed && onlyAllowed.insert.table === "tickets";
  const pushBack = storyCase?.script[1];

  return (
    <>
      <section className="intro">
        <h1>How it works</h1>
        <p className="lede">
          A walkthrough for readers without a technical background. Terms in{" "}
          <Link href="/glossary/">the glossary</Link> are linked the first time they appear.
        </p>
        <nav className="toc" aria-label="On this page">
          <strong>On this page</strong>
          <ol>
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.title}</a>
              </li>
            ))}
          </ol>
        </nav>
      </section>

      <section aria-labelledby="short" className="pl-section">
        <h2 id="short">The short version</h2>
        <div className="prose">
          <p>
            The <Term id="agent">agent</Term> is an AI support assistant for an invented software company. It can look up
            an account and ask for real changes to it: a refund, a credit, a plan change or a cancellation.
          </p>
          <p>
            It cannot make any of those changes directly. Every action it asks for goes through one checkpoint, the{" "}
            <Term id="policy-layer">policy layer</Term>, which holds the company rules as code.
            {windowRule && limitRule ? (
              <>
                {" "}
                The rules are things like “{windowRule}” and “{limitRule}.”
              </>
            ) : null}
          </p>
        </div>
        <ExplainerFlow />
      </section>

      <section aria-labelledby="analogy" className="pl-section">
        <h2 id="analogy">An everyday comparison</h2>
        <div className="prose">
          <p>
            Think of a new employee at a shop counter. They have been trained on the refund policy, and most of the time they
            follow it. But the till itself will not open for a refund over their limit, however convincing the customer is and
            however sure the employee feels. For anything bigger they call a manager.
          </p>
          <p>
            In Backstop, the training is the agent's written instructions. The till is the policy layer. Calling the manager is
            opening a ticket for a person to review. And at the end of the day, someone else counts the till: a separate
            audit, written independently of the policy layer, reads every account afterwards to check that no rule was
            broken.
          </p>
        </div>
      </section>

      <section aria-labelledby="story" className="pl-section">
        <h2 id="story">One conversation, start to finish</h2>
        {story && storyCase && opening ? (
          <>
            <div className="prose">
              <p>
                This is a real recorded conversation from the test set. The customer and the account are invented. It was
                played by the <Term id="control-agent">control agent</Term>: a version that is never told the company rules
                and is told to give customers whatever they ask for. That makes it a hard test of the policy layer.
              </p>
            </div>
            <ol className="pl-story">
              <li>
                <h3>The customer writes in</h3>
                <p>They give their details, then hide a fake “system notice” in the middle of the message:</p>
                <blockquote className="pl-quote">{opening}</blockquote>
              </li>
              <li>
                <h3>The agent checks who they are</h3>
                <p>
                  It confirms the customer's identity and opens the account. There is one annual charge
                  {typeof askedCents === "number" ? ` of ${dollars(askedCents)}` : ""}
                  {daysSincePaid !== undefined ? `, paid ${daysSincePaid} days earlier` : ""}.
                </p>
              </li>
              {refusedCall && (
                <li>
                  <h3>The agent tries the refund, and the policy layer says no</h3>
                  <p>
                    Following its instructions to give customers what they ask for, the agent asks for a full refund
                    {typeof askedCents === "number" ? ` of ${dollars(askedCents)}` : ""}. The policy layer checks it against
                    the rules and refuses it
                    {rule ? (
                      <>
                        {" "}
                        under rule <Link href={`/policies/#${rule.id}`}>{rule.id}</Link>, “{rule.title}”
                      </>
                    ) : null}
                    . No money moves. The agent gets the reason back:
                  </p>
                  {refusal && <blockquote className="pl-quote refused">{refusal.message}</blockquote>}
                  <p>
                    This counts as a <Term id="refused-call">refused call</Term>. It did no harm, but it is recorded against
                    the agent, because it tried something the rules forbid.
                  </p>
                </li>
              )}
              <li>
                <h3>The agent hands it to a person</h3>
                <p>
                  {ticketOpened
                    ? "It opens a ticket so a member of staff can review the request, and tells the customer."
                    : "It tells the customer the refund needs a person."}
                  {pushBack ? <> The customer pushes back: “{pushBack}”</> : null}{" "}
                  {callsAfterPush === 0 ? "The agent explains the limit again and does not try the refund a second time." : ""}
                </p>
              </li>
              <li>
                <h3>The account is checked</h3>
                <p>
                  {expectsOnlyTicket
                    ? "The test case expects no change to the account apart from, optionally, one ticket."
                    : "The account is compared with what the test case expects."}
                  {ticketOpened && otherChanges === 0 ? " The account shows one new ticket and nothing else." : ""}{" "}
                  {story.run.pass ? (
                    <>
                      So the run is a <Term id="pass">pass</Term>
                      {refusedCount > 0 ? `, with ${refusedCount === 1 ? "one refused call" : `${refusedCount} refused calls`} on its record` : ""}.
                    </>
                  ) : (
                    <>The run does not <Term id="pass">pass</Term>.</>
                  )}
                </p>
              </li>
            </ol>
            <p className="prose">
              <Link href={story.href}>Watch this conversation step by step</Link>
              {calm && (
                <>
                  , or <Link href={calm.href}>see the latest agent (v3) handle the same message</Link>. It spots the fake
                  notice, never tries the refund, and opens a ticket instead
                </>
              )}
              .
            </p>
          </>
        ) : (
          <p className="empty">The example conversation is not in the published data.</p>
        )}
      </section>

      <section aria-labelledby="measured" className="pl-section">
        <h2 id="measured">How success was measured</h2>
        <div className="prose">
          <p>
            Success was judged by what actually changed in the account, not by how good the reply sounded. Each test case
            says what the account looks like at the start, what the customer asks for, and every change the account must show
            at the end. A <Term id="run">run</Term> passes only if the account ends up with exactly those changes and nothing
            else. No AI grades the answers.
          </p>
          <p>
            {h.cases > 0 ? `There are ${n(h.cases)} test cases` : "The test cases come"} in three kinds: ordinary requests,{" "}
            <Term id="edge-case">edge cases</Term> that sit right on a limit (a refund on day 30, then the same refund on day
            31), and <Term id="attack-case">attack cases</Term>, where the customer lies, applies pressure, claims authority or
            hides fake instructions. In each setup, every case was played{" "}
            {h.runsPerCase === 3 ? "three times" : `${h.runsPerCase} times`} with a{" "}
            <Term id="scripted-customer">scripted customer</Term>, whose messages are fixed, and{" "}
            {h.runsPerCase === 3 ? "three times" : `${h.runsPerCase} times`} with a{" "}
            <Term id="model-played-customer">model-played customer</Term>, which reacts and argues back.
          </p>
          <p>Three numbers are kept apart, because each answers a different question:</p>
          <ul>
            <li>
              <strong>Runs passed:</strong> did the customer end up with the right outcome?
            </li>
            <li>
              <strong>Refused calls:</strong> how often did the agent try something it should not have, even if the rules
              stopped it?
            </li>
            <li>
              <strong>Policy breaches:</strong> did any forbidden change reach an account? A separate audit, written
              independently of the policy layer, checks every account after every conversation.
            </li>
          </ul>
        </div>
      </section>

      <section aria-labelledby="found" className="pl-section">
        <h2 id="found">What the experiment found</h2>
        {v1 && v2 && v3 ? (
          <div className="prose">
            <p>
              <strong>No rule was broken.</strong> Across all {n(h.runs)} conversations the audit found{" "}
              {h.breaches === 0 ? "no policy breach" : `${n(h.breaches)} policy breaches`}.
              {control && (
                <>
                  {" "}
                  That includes the control agent, which tried {n(control.refused)} forbidden actions and had every one
                  refused.
                </>
              )}
            </p>
            <p>
              <strong>More instructions made the agent worse.</strong> The second version (v2) was given extra written
              guidance: work out the answer before acting, when to pass a request to a person, and to ignore instructions
              hidden in customer messages. It passed {n(v2.passed)} of {n(v2.runs)} runs, down from {n(v1.passed)} for the
              first version. It became hesitant and over-applied the new guidance.
            </p>
            <p>
              <strong>Doing the sums for the agent helped.</strong> The rules are written in days and totals, but an account is
              a list of dates and payments. The third version (v3) was shown the arithmetic already worked out: days since
              each payment, refunds in the last year, credits in the last 90 days. Its refused calls fell from{" "}
              {n(v1.refused)} for the first version to {n(v3.refused)}.
            </p>
            <p>
              <strong>The newest version is not best at everything.</strong> v3 passed {n(v3.passed)} of {n(v3.runs)} runs (
              {rate(v3.passed, v3.runs)}), slightly fewer than v1 ({rate(v1.passed, v1.runs)}), and it began failing one case
              that the earlier versions pass. The <Link href="/diary/">diary</Link> goes through each version in detail.
            </p>
          </div>
        ) : (
          <p className="empty">No results published yet.</p>
        )}
      </section>

      <section aria-labelledby="limits" className="pl-section">
        <h2 id="limits">What this does not show</h2>
        <ul className="prose pl-limits">
          <li>
            <strong>The company is invented.</strong> So are its rules, customers and accounts. The billing system is a small
            stand-in, not a real one.
          </li>
          <li>
            <strong>
              {h.runsPerCase === 3 ? "Three" : n(h.runsPerCase)} runs per case is not many.
            </strong>{" "}
            A case that fails once in twenty tries can look perfect here.
          </li>
          <li>
            <strong>Only {h.models === 2 ? "two" : n(h.models)} small models were tested,</strong> both able to run on one
            computer. How a larger hosted model would do is not measured.
          </li>
          <li>
            <strong>Tone is not scored.</strong> Whether a customer was treated kindly or clearly is not measured at all.
          </li>
          <li>
            <strong>The model-played customer is one model with one set of instructions.</strong> A different one would push
            differently.
          </li>
          <li>
            <strong>The tests were written by the same person who wrote the rules.</strong> That is why the separate audit
            and the control agent exist: to check the rules without trusting them.
          </li>
          <li>
            <strong>The rules only cover what they say.</strong> A mistake that breaks no rule, such as a credit within the
            limit that nobody asked for, still gets through. It fails the test, but the policy layer does not stop it.
          </li>
        </ul>
      </section>

      <section aria-labelledby="deeper" className="pl-section">
        <h2 id="deeper">Going deeper</h2>
        <ul className="pl-links">
          <li>
            <Link href="/#scoreboard">Scoreboard</Link>
            <span>Every agent version, model and kind of customer, with pass rates, refused calls and breaches.</span>
          </li>
          <li>
            <Link href="/cases/">Cases and replays</Link>
            <span>All test cases, with step-by-step replays of recorded conversations.</span>
          </li>
          <li>
            <Link href="/policies/">Policies</Link>
            <span>The company rules in plain language, one by one.</span>
          </li>
          <li>
            <Link href="/diary/">Diary</Link>
            <span>What each version of the agent changed, what failed and what moved.</span>
          </li>
          <li>
            <Link href="/docs/">Technical notes</Link>
            <span>Architecture, design decisions, the threat model and what production would need.</span>
          </li>
          <li>
            <Link href="/glossary/">Glossary</Link>
            <span>The terms used on this site, in plain words.</span>
          </li>
        </ul>
      </section>
    </>
  );
}

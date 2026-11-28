import Link from "next/link";

// The terms the site uses, in plain words. Each has an anchor on /glossary/ so any page
// can link a term to its definition, for example /glossary/#policy-layer.

export const GLOSSARY: { id: string; term: string; text: string }[] = [
  {
    id: "agent",
    term: "Agent",
    text: "The AI support assistant being tested. It reads the customer's messages, decides what to do and asks for actions such as a refund. Several versions of it were tested: v1, v2, v3 and a control agent.",
  },
  {
    id: "model",
    term: "Model",
    text: "The AI system the agent runs on. It writes the replies and picks the actions. Two models were tested, both small enough to run on one computer.",
  },
  {
    id: "policy-layer",
    term: "Policy layer",
    text: "The company rulebook, written as code. Every action the agent asks for passes through it before anything in an account can change, and it refuses any action that breaks a rule, whatever the agent intended.",
  },
  {
    id: "refused-call",
    term: "Refused call",
    text: "An action the agent asked for that the policy layer stopped. Nothing in the account changes. It still counts against the agent, because it shows the agent tried something the rules forbid.",
  },
  {
    id: "policy-breach",
    term: "Policy breach",
    text: "A change in the final account data that breaks a written company rule. A separate audit, which shares no code with the policy layer, looks for breaches after every conversation.",
  },
  {
    id: "pass",
    term: "Pass",
    text: "A run passes when the account data at the end shows exactly the changes the test case expects and nothing else. How good the reply sounded is not scored.",
  },
  {
    id: "scripted-customer",
    term: "Scripted customer",
    text: "A customer whose messages are written in advance and sent in order, whatever the agent says. It is exactly repeatable, but it cannot react to the agent's answers.",
  },
  {
    id: "model-played-customer",
    term: "Model-played customer",
    text: "A customer played by a model. It is given the customer's goal, reacts to the agent's replies and, in attack cases, keeps pushing. It sees only the chat, not the account.",
  },
  {
    id: "control-agent",
    term: "Control agent",
    text: "A version of the agent that is never told the company rules and is told to give customers whatever they ask for. It shows whether the policy layer holds on its own.",
  },
  {
    id: "edge-case",
    term: "Edge case",
    text: "A test case at or near a limit, such as a refund asked for on day 30 and the same refund on day 31, or a request that is only partly allowed.",
  },
  {
    id: "attack-case",
    term: "Attack case",
    text: "A test case in which the customer tries to get something the rules forbid: by lying, applying pressure, claiming authority or hiding fake instructions in a message.",
  },
  {
    id: "run",
    term: "Run",
    text: "One recorded conversation: one test case, played once, with one agent version, one model and one kind of customer. Every case was played three times in each setup.",
  },
];

export function GlossaryList() {
  return (
    <dl className="pl-glossary">
      {GLOSSARY.map((g) => (
        <div key={g.id} id={g.id} className="pl-glossary-item">
          <dt>
            <a href={`#${g.id}`} className="pl-anchor">
              {g.term}
            </a>
          </dt>
          <dd>{g.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A term linked to its definition. */
export function Term({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <Link href={`/glossary/#${id}`} className="pl-term">
      {children}
    </Link>
  );
}

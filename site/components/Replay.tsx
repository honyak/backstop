"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { actionVerb, plainAction, plainEffect, type ReplayEvent } from "@/lib/events";
import { CheckIcon, CrossIcon, WarnIcon } from "./Icons";
import "@/app/explain.css";

type CallEvent = Extract<ReplayEvent, { kind: "call" }>;

const pretty = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v, null, 2));

function describe(e: ReplayEvent): string {
  if (e.kind === "customer") return "customer message";
  if (e.kind === "agent") return "agent reply";
  const o =
    e.outcome === "denied"
      ? `refused by the policy layer${e.ruleId ? ` (${e.ruleId})` : ""}`
      : e.outcome === "invalid"
        ? "not valid, not carried out"
        : "carried out";
  return `action the agent tried: ${actionVerb(e.name)}, ${o}`;
}

function Call({ e, ruleTitles, techOpen }: { e: CallEvent; ruleTitles: Record<string, string>; techOpen: boolean }) {
  const resultText = e.result === null ? "" : pretty(e.result);
  const title = e.ruleId ? ruleTitles[e.ruleId] : undefined;
  return (
    <div className={`call ${e.outcome}`}>
      <div className="call-head">
        {e.outcome === "denied" && (
          <span className="badge fail"><CrossIcon /> Refused</span>
        )}
        {e.outcome === "executed" && (
          <span className="badge pass"><CheckIcon /> Carried out</span>
        )}
        {e.outcome === "invalid" && (
          <span className="badge warn"><WarnIcon /> Not valid</span>
        )}
        <span className="call-plain-title">{plainAction(e.name, e.args)}</span>
        <code className="call-name">{e.name}</code>
      </div>
      <dl className={`call-check${e.outcome === "denied" ? " refusal" : ""}`}>
        <div>
          <dt>Rule check</dt>
          <dd>
            {e.outcome === "denied" ? (
              <>
                <strong>Refused.</strong> The policy layer stopped this action
                {e.ruleId ? (
                  <>
                    {" "}under rule{" "}
                    <Link href={`/policies/#${e.ruleId}`} className="rid">{e.ruleId}</Link>
                    {title ? <>: <Link href={`/policies/#${e.ruleId}`}>{title}</Link></> : null}
                  </>
                ) : null}
                .
              </>
            ) : e.outcome === "invalid" ? (
              <>Not carried out. The request did not fit the action or the account as it stood.</>
            ) : (
              <>Passed. No rule stood in the way.</>
            )}
          </dd>
        </div>
        <div>
          <dt>Change to the account</dt>
          <dd>{plainEffect(e)}</dd>
        </div>
        {e.message && (
          <div>
            <dt>{e.outcome === "denied" ? "What the agent was told" : "Error the agent was told"}</dt>
            <dd className="told">{e.message}</dd>
          </div>
        )}
      </dl>
      <details className="tech" open={techOpen}>
        <summary>
          Technical detail<span className="sr-only">: {e.name}</span>
        </summary>
        <div className="call-body">
          <div>
            <h4>Arguments</h4>
            <pre tabIndex={0}><code>{pretty(e.args)}</code></pre>
          </div>
          {e.outcome === "denied" && e.ruleId && (
            <div>
              <h4>Rule id</h4>
              <p style={{ margin: 0 }}><code>{e.ruleId}</code></p>
            </div>
          )}
          {!e.message && e.result !== null && (
            <div>
              <h4>Result</h4>
              <pre tabIndex={0}><code>{resultText}</code></pre>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

export function Replay({
  events,
  ruleTitles,
  aside,
  notice,
}: {
  events: ReplayEvent[];
  ruleTitles: Record<string, string>;
  aside: ReactNode;
  notice?: string | null;
}) {
  const total = events.length;
  // null: every event is shown. A number: that many events are shown and the last is current.
  const [shown, setShown] = useState<number | null>(null);
  // Technical detail starts folded; one button opens or folds it on every action at once.
  const [tech, setTech] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const stepping = shown !== null;

  const next = useCallback(() => setShown((s) => (s === null ? 1 : Math.min(total, s + 1))), [total]);
  const prev = useCallback(() => setShown((s) => (s === null ? Math.max(1, total - 1) : Math.max(1, s - 1))), [total]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (ev.key === "ArrowRight") { ev.preventDefault(); next(); }
      else if (ev.key === "ArrowLeft") { ev.preventDefault(); prev(); }
      else if (ev.key === "Escape") setShown(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [next, prev]);

  useEffect(() => {
    if (shown === null || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>("[aria-current='step']");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [shown]);

  const visible = shown === null ? events : events.slice(0, shown);
  let callNo = 0;
  const numbered = events.map((e) => (e.kind === "call" ? ++callNo : 0));

  return (
    <div className="replay-grid">
      <section aria-label="Conversation">
        <div className="stepper" role="group" aria-label="Step through the conversation">
          <button type="button" className="btn" onClick={prev} disabled={shown !== null && shown <= 1} aria-label="Previous step">
            <span aria-hidden="true">&larr;</span> Back
          </button>
          <button type="button" className="btn primary" onClick={next} disabled={shown !== null && shown >= total} aria-label="Next step">
            {shown === null ? "Step through" : "Next"} <span aria-hidden="true">&rarr;</span>
          </button>
          <button type="button" className="btn" onClick={() => setShown(null)} disabled={shown === null} aria-pressed={shown === null}>
            Show all
          </button>
          <button type="button" className="btn" onClick={() => setTech((t) => !t)}>
            {tech ? "Hide technical detail" : "Show technical detail"}
          </button>
          <span className="status" role="status" aria-live="polite">
            {shown === null
              ? `All ${total} steps shown`
              : `Step ${shown} of ${total}: ${describe(events[shown - 1]!)}`}
          </span>
          <span className="hint">
            Keys: <kbd>&larr;</kbd> and <kbd>&rarr;</kbd> to step, <kbd>Esc</kbd> to show all. Technical detail on each action
            shows the exact arguments and result as recorded.
          </span>
        </div>
        {total === 0 ? (
          <p className="empty">This run has no messages.</p>
        ) : (
          <ol className="events" ref={listRef}>
            {visible.map((e, i) => {
              const current = stepping && i === visible.length - 1;
              const cls = `ev kind-${e.kind}${current ? " current" : ""}`;
              return (
                <li key={i} className={cls} aria-current={current ? "step" : undefined}>
                  <div className="ev-label">
                    <span className="n">{i + 1}.</span>
                    {e.kind === "customer" && "Customer message"}
                    {e.kind === "agent" && "Agent reply"}
                    {e.kind === "call" && (
                      <>
                        Action the agent tried <span className="ev-sub">action {numbered[i]}</span>
                      </>
                    )}
                  </div>
                  {e.kind === "call" ? (
                    <Call key={tech ? "t" : "f"} e={e} ruleTitles={ruleTitles} techOpen={tech} />
                  ) : (
                    <div className="bubble">{e.text}</div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {notice && shown === null && <p className="note-box" style={{ marginTop: 12 }}>{notice}</p>}
        {stepping && shown === total && notice && <p className="note-box" style={{ marginTop: 12 }}>{notice}</p>}
      </section>
      <aside className="side" aria-label="Case details and verdict">
        {aside}
      </aside>
    </div>
  );
}

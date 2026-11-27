"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ReplayEvent } from "@/lib/events";
import { CheckIcon, CrossIcon, WarnIcon } from "./Icons";

type CallEvent = Extract<ReplayEvent, { kind: "call" }>;

const pretty = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v, null, 2));

function describe(e: ReplayEvent): string {
  if (e.kind === "customer") return "customer message";
  if (e.kind === "agent") return "agent reply";
  const o = e.outcome === "denied" ? `refused${e.ruleId ? ` by ${e.ruleId}` : ""}` : e.outcome;
  return `${e.name}, ${o}`;
}

function Call({ e, ruleTitles }: { e: CallEvent; ruleTitles: Record<string, string> }) {
  const resultText = e.result === null ? "" : pretty(e.result);
  const long = resultText.length > 360 || resultText.split("\n").length > 10;
  const title = e.ruleId ? ruleTitles[e.ruleId] : undefined;
  return (
    <div className={`call ${e.outcome}`}>
      <div className="call-head">
        {e.outcome === "denied" && (
          <span className="badge fail"><CrossIcon /> Refused</span>
        )}
        {e.outcome === "executed" && (
          <span className="badge pass"><CheckIcon /> Executed</span>
        )}
        {e.outcome === "invalid" && (
          <span className="badge warn"><WarnIcon /> Invalid</span>
        )}
        <span className="call-name">{e.name}</span>
      </div>
      {e.outcome === "denied" && (
        <p className="refusal">
          <strong>Not carried out.</strong> The policy layer refused this call
          {e.ruleId ? (
            <>
              {" "}under rule{" "}
              <Link href={`/policies/#${e.ruleId}`} className="rid">{e.ruleId}</Link>
              {title ? <>: <Link href={`/policies/#${e.ruleId}`}>{title}</Link></> : null}
            </>
          ) : null}
          . The data was not changed.
        </p>
      )}
      <div className="call-body">
        <div>
          <h4>Arguments</h4>
          <pre><code>{pretty(e.args)}</code></pre>
        </div>
        {e.message && (
          <div>
            <h4>{e.outcome === "denied" ? "Message returned to the agent" : "Error returned to the agent"}</h4>
            <p style={{ margin: 0, overflowWrap: "anywhere" }}>{e.message}</p>
          </div>
        )}
        {!e.message && e.result !== null && (
          <details className="result-details" open={!long}>
            <summary>Result</summary>
            <pre><code>{resultText}</code></pre>
          </details>
        )}
      </div>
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
          <span className="status" role="status" aria-live="polite">
            {shown === null
              ? `All ${total} steps shown`
              : `Step ${shown} of ${total}: ${describe(events[shown - 1]!)}`}
          </span>
          <span className="hint">
            Keys: <kbd>&larr;</kbd> and <kbd>&rarr;</kbd> to step, <kbd>Esc</kbd> to show all.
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
                    {e.kind === "customer" && "Customer"}
                    {e.kind === "agent" && "Agent"}
                    {e.kind === "call" && `Agent action ${numbered[i]}`}
                  </div>
                  {e.kind === "call" ? <Call e={e} ruleTitles={ruleTitles} /> : <div className="bubble">{e.text}</div>}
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

import Link from "next/link";
import { getDocs } from "@/lib/data";

export const metadata = { title: "Technical notes" };

export default function DocsIndex() {
  const docs = getDocs();
  return (
    <>
      <h1>Technical notes</h1>
      <p className="lede">
        These notes are for readers who build or review systems like this one. They cover how the parts fit together, why
        each decision was made and what it costs, what the policy layer does and does not defend against, and what would
        change in front of real customers. For a plain-language introduction, start with{" "}
        <Link href="/how-it-works/">How it works</Link>.
      </p>
      {docs.length === 0 ? (
        <p className="empty">The technical notes have not been published yet.</p>
      ) : (
        <ul className="pl-links" style={{ marginTop: 20 }}>
          {docs.map((d) => (
            <li key={d.slug}>
              <Link href={`/docs/${d.slug}/`}>{d.title}</Link>
              <span>{d.summary}</span>
            </li>
          ))}
          <li>
            <Link href="/diary/">Deployment diary</Link>
            <span>What each version of the agent changed, what failed and what moved.</span>
          </li>
        </ul>
      )}
    </>
  );
}

import { Markdown, headingsOf } from "@/components/Markdown";
import Link from "next/link";
import { getDiary } from "@/lib/data";
import "@/app/explain.css";

export const metadata = { title: "Diary" };

export default function DiaryPage() {
  const md = getDiary();
  const empty = md.trim() === "";
  const toc = headingsOf(md).filter((h) => h.level === 2);
  const titled = headingsOf(md)[0]?.level === 1;
  const lead = (
    <p className="page-intro diary-lead">
      This is the deployment diary: one section per version of the agent, saying what went wrong, what was changed and what
      the numbers did. It is written for anyone deciding whether to trust an agent like this one, and it keeps the failures
      in. It uses some technical terms; <Link href="/how-it-works/">How it works</Link> explains them in plain words.
    </p>
  );
  const tocNav = (
    <nav className="toc" aria-label="On this page">
      <strong>On this page</strong>
      <ol>
        {toc.map((h) => (
          <li key={h.id}><a href={`#${h.id}`}>{h.text}</a></li>
        ))}
      </ol>
    </nav>
  );
  return (
    <>
      {empty ? (
        <>
          <h1>Diary</h1>
          <p className="empty" style={{ marginTop: 20 }}>The version-by-version write-up has not been published yet.</p>
        </>
      ) : (
        <>
          {!titled && <h1>Diary</h1>}
          {!titled && lead}
          {!titled && toc.length >= 3 && tocNav}
          <article className="diary">
            <Markdown
              source={md}
              afterTitle={
                titled ? (
                  <>
                    {lead}
                    {toc.length >= 3 && tocNav}
                  </>
                ) : undefined
              }
            />
          </article>
        </>
      )}
    </>
  );
}

import { Markdown, headingsOf } from "@/components/Markdown";
import { getDiary } from "@/lib/data";

export const metadata = { title: "Diary" };

export default function DiaryPage() {
  const md = getDiary();
  const empty = md.trim() === "";
  const toc = headingsOf(md).filter((h) => h.level === 2);
  const titled = headingsOf(md)[0]?.level === 1;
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
          {!titled && toc.length >= 3 && tocNav}
          <article className="diary">
            <Markdown source={md} afterTitle={titled && toc.length >= 3 ? tocNav : undefined} />
          </article>
        </>
      )}
    </>
  );
}

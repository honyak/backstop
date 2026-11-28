import Link from "next/link";
import { notFound } from "next/navigation";
import { Markdown, headingsOf } from "@/components/Markdown";
import { getDocs } from "@/lib/data";

export const dynamicParams = false;

const EMPTY = "_none";

export function generateStaticParams() {
  const docs = getDocs();
  // A static export needs at least one route; with no data this one renders a short notice.
  return docs.length ? docs.map((d) => ({ slug: d.slug })) : [{ slug: EMPTY }];
}

type P = { slug: string };

export async function generateMetadata({ params }: { params: Promise<P> }) {
  const { slug } = await params;
  return { title: getDocs().find((d) => d.slug === slug)?.title ?? "Technical notes" };
}

export default async function DocPage({ params }: { params: Promise<P> }) {
  const { slug } = await params;
  const docs = getDocs();
  const doc = docs.find((d) => d.slug === slug);
  if (slug === EMPTY && !doc) return <p className="empty">The technical notes have not been published yet.</p>;
  if (!doc) notFound();

  const toc = headingsOf(doc.markdown).filter((h) => h.level === 2);
  // Sections that number themselves go in a plain list, so the numbers are not shown twice.
  const at = docs.indexOf(doc);
  const next = docs[at + 1];
  return (
    <>
      <nav aria-label="Breadcrumb" className="crumbs">
        <ol>
          <li><Link href="/docs/">Technical notes</Link></li>
          <li aria-current="page">{doc.title}</li>
        </ol>
      </nav>
      <article className="diary">
        <Markdown
          source={doc.markdown}
          afterTitle={
            toc.length >= 3 ? (
              <nav className="toc" aria-label="On this page">
                <strong>On this page</strong>
                <ol>
                  {toc.map((h) => (
                    <li key={h.id}><a href={`#${h.id}`}>{h.text.replace(/^\d+\.\s+/, "")}</a></li>
                  ))}
                </ol>
              </nav>
            ) : undefined
          }
        />
      </article>
      <p style={{ marginTop: "2rem" }}>
        {next ? (
          <>Next: <Link href={`/docs/${next.slug}/`}>{next.title}</Link></>
        ) : (
          <Link href="/docs/">All technical notes</Link>
        )}
      </p>
    </>
  );
}

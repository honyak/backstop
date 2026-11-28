import Link from "next/link";
import { GlossaryList } from "@/components/Glossary";

export const metadata = {
  title: "Glossary",
  description: "The terms used on this site, each in one or two plain sentences.",
};

export default function GlossaryPage() {
  return (
    <>
      <section className="intro">
        <h1>Glossary</h1>
        <p className="lede">The words this site uses, each in one or two plain sentences.</p>
      </section>
      <GlossaryList />
      <p className="pl-after">
        For the whole picture in plain language, read <Link href="/how-it-works/">How it works</Link>. For the numbers,
        go to the <Link href="/#scoreboard">scoreboard</Link>.
      </p>
    </>
  );
}

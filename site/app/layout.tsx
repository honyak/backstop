import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Backstop", template: "%s | Backstop" },
  description:
    "An AI customer-support agent that can issue refunds, credits, plan changes and cancellations, with company rules enforced in code so it cannot break them. A scored test set, step-by-step replays of recorded conversations and a plain-language explanation.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="site-header">
          <div className="wrap site-header-inner">
            <Link href="/" className="brand">
              Backstop
            </Link>
            <Nav />
          </div>
        </header>
        <main id="main" className="wrap">
          {children}
        </main>
        <footer className="site-footer">
          <div className="wrap site-footer-inner">
            <p>All people, accounts and data on this site are invented.</p>
            <nav aria-label="Footer">
              <ul>
                <li>
                  <Link href="/how-it-works/">How it works</Link>
                </li>
                <li>
                  <Link href="/glossary/">Glossary</Link>
                </li>
                <li>
                  <Link href="/#scoreboard">Scoreboard</Link>
                </li>
                <li>
                  <Link href="/diary/">Diary</Link>
                </li>
                <li>
                  <Link href="/docs/">Technical notes</Link>
                </li>
              </ul>
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}

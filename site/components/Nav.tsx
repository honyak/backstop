"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/", label: "Results" },
  { href: "/how-it-works/", label: "How it works" },
  { href: "/cases/", label: "Cases" },
  { href: "/policies/", label: "Policies" },
  { href: "/diary/", label: "Diary" },
  { href: "/docs/", label: "Technical notes" },
];

export function Nav() {
  const pathname = usePathname() ?? "/";
  // usePathname excludes the base path, so these compare directly.
  const current = (href: string) => (href === "/" ? pathname === "/" || pathname.startsWith("/runs") : pathname.startsWith(href));
  return (
    <nav aria-label="Main" className="nav">
      <ul>
        {items.map((i) => (
          <li key={i.href}>
            <Link href={i.href} aria-current={current(i.href) ? "page" : undefined}>
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

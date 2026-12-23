import Link from "next/link";
import { UserButton } from "@clerk/nextjs";

const PAGES = [
  ["/ideas", "Ideas"],
  ["/videos", "Videos"],
  ["/videos/archive", "Archive"],
] as const;

export function SiteHeader({ at }: { at: (typeof PAGES)[number][0] }) {
  return (
    <header className="site">
      <nav aria-label="VibeDirector">
        {PAGES.map(([href, name]) => (
          <Link key={href} href={href} prefetch={false} aria-current={href === at ? "page" : undefined}>
            {name}
          </Link>
        ))}
      </nav>
      <UserButton />
    </header>
  );
}

import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { currentAccess } from "../lib/session.ts";

const PAGES = [
  ["/ideas", "Ideas"],
  ["/videos", "Videos"],
  ["/videos/archive", "Archive"],
  ["/admin", "Admin"],
] as const;

export async function SiteHeader({ at }: { at: (typeof PAGES)[number][0] }) {
  const owner = (await currentAccess()) === "*";
  return (
    <header className="site">
      <nav aria-label="VibeDirector">
        {PAGES.filter(([href]) => owner || href !== "/admin").map(([href, name]) => (
          <Link key={href} href={href} prefetch={false} aria-current={href === at ? "page" : undefined}>
            {name}
          </Link>
        ))}
      </nav>
      <UserButton />
    </header>
  );
}

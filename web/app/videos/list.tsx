import Link from "next/link";
import { redirect } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { decisions, listVideos } from "../../lib/media.ts";
import { currentAccess } from "../../lib/session.ts";
import { Feed, type Place } from "./feed.tsx";

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/Los_Angeles" });

const EMPTY: Record<Place, string> = {
  review: "Nothing to review right now. We will let you know when the next video is ready.",
  archive: "Videos move here once you download them.",
};

/** The signed-in person's videos: the ones to review, or the ones in the archive. */
export async function VideosPage({ place }: { place: Place }) {
  const access = await currentAccess();
  if (access === null) redirect("/sign-in");
  const store = decisions();
  const all = await Promise.all(
    (await listVideos(access)).map(async (v) => ({
      video: v.key,
      etag: v.etag,
      title: v.name.replace(/\.[^.]+$/, ""),
      about: `${access === "*" ? `${v.client} · ` : ""}${day.format(v.uploaded)}`,
      ...(await store.review(v.key, v.client, v.etag)),
    })),
  );
  const items = all.filter((v) => v.archived === (place === "archive"));
  // What waits for an answer comes first; within each part, the newest.
  if (place === "review") items.sort((a, b) => Number(a.standing !== null) - Number(b.standing !== null));
  return (
    <main className="feed-page">
      <header>
        <nav aria-label="Your videos">
          <Link href="/videos" prefetch={false} aria-current={place === "review" ? "page" : undefined}>
            To review
          </Link>
          <Link href="/videos/archive" prefetch={false} aria-current={place === "archive" ? "page" : undefined}>
            Archive
          </Link>
        </nav>
        <UserButton />
      </header>
      {items.length === 0 ? <p className="empty">{EMPTY[place]}</p> : <Feed key={place} items={items} place={place} archives={access !== "*"} />}
    </main>
  );
}

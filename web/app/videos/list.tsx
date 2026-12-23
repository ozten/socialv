import { redirect } from "next/navigation";
import Link from "next/link";
import { decisions, listVideos } from "../../lib/media.ts";
import { currentAccess } from "../../lib/session.ts";
import { SiteHeader } from "../header.tsx";
import { Feed, type Place } from "./feed.tsx";

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/Los_Angeles" });

const EMPTY: Record<Place, string> = {
  review: "No videos to review right now.",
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
      <SiteHeader at={place === "review" ? "/videos" : "/videos/archive"} />
      {items.length === 0 ? (
        <div className="empty">
          <p>{EMPTY[place]}</p>
          {place === "review" && <Link href="/ideas">See the ideas we are working on</Link>}
        </div>
      ) : <Feed key={place} items={items} place={place} archives={access !== "*"} />}
    </main>
  );
}

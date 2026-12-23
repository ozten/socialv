import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { decisions, listVideos } from "../../lib/media.ts";
import { currentAccess } from "../../lib/session.ts";
import { Feed } from "./feed.tsx";

export const metadata: Metadata = { title: "Your videos · VibeDirector" };
export const dynamic = "force-dynamic";

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/Los_Angeles" });

export default async function Videos() {
  const access = await currentAccess();
  if (access === null) redirect("/sign-in");
  const store = decisions();
  const items = await Promise.all(
    (await listVideos(access)).map(async (v) => ({
      video: v.key,
      etag: v.etag,
      title: v.name.replace(/\.[^.]+$/, ""),
      about: `${access === "*" ? `${v.client} · ` : ""}${day.format(v.uploaded)}`,
      standing: await store.standing(v.key, v.client, v.etag),
    })),
  );
  // What waits for an answer comes first; within each part, the newest.
  items.sort((a, b) => Number(a.standing !== null) - Number(b.standing !== null));
  return (
    <main className="feed-page">
      <header>
        <h1>Your videos</h1>
        <UserButton />
      </header>
      {items.length === 0 ? (
        <p className="empty">No videos here yet. We will let you know when the first one is ready.</p>
      ) : (
        <Feed items={items} />
      )}
    </main>
  );
}

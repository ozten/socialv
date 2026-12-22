import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { listVideos } from "../../lib/media.ts";
import { currentAccess } from "../../lib/session.ts";

export const metadata: Metadata = { title: "Your videos · VibeDirector" };
export const dynamic = "force-dynamic";

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/Los_Angeles" });
const link = (key: string, how: string) => `/videos/file?${new URLSearchParams({ key, how })}`;

export default async function Videos() {
  const access = await currentAccess();
  if (access === null) redirect("/sign-in");
  const videos = await listVideos(access);
  return (
    <main className="videos">
      <header>
        <h1>Your videos</h1>
        <UserButton />
      </header>
      {videos.length === 0 && <p>No videos here yet. We will let you know when the first one is ready.</p>}
      <ul>
        {videos.map((v) => (
          <li key={v.key}>
            <video src={link(v.key, "watch")} controls playsInline preload="metadata" />
            <h2>{v.name.replace(/\.[^.]+$/, "")}</h2>
            <p>
              {access === "*" && `${v.client} · `}
              {day.format(v.uploaded)} · {(v.bytes / 1e6).toFixed(1)} MB
            </p>
            <a className="button" href={link(v.key, "download")}>
              Download
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}

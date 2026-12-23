import type { Metadata } from "next";
import { VideosPage } from "../list.tsx";

export const metadata: Metadata = { title: "Archive · VibeDirector" };
export const dynamic = "force-dynamic";

export default function Archive() {
  return <VideosPage place="archive" />;
}

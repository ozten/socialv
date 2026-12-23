import type { Metadata } from "next";
import { VideosPage } from "./list.tsx";

export const metadata: Metadata = { title: "Your videos · VibeDirector" };
export const dynamic = "force-dynamic";

export default function Videos() {
  return <VideosPage place="review" />;
}

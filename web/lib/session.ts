import { currentUser } from "@clerk/nextjs/server";
import { accessFor, type Access } from "./access.ts";

/** What the signed-in person may see, or null when nobody is signed in. */
export async function currentAccess(): Promise<Access | null> {
  const user = await currentUser();
  if (!user) return null;
  // Only a verified address counts: anyone can type in someone else's.
  const verified = user.emailAddresses.filter((e) => e.verification?.status === "verified");
  return accessFor(process.env.VIBE_ACCESS, verified.map((e) => e.emailAddress));
}

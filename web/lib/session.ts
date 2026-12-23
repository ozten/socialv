import { currentUser } from "@clerk/nextjs/server";
import { cache } from "react";
import { accessFor, type Access } from "./access.ts";

/** The signed-in person and what they may see, or null when nobody is signed in. Asked once per page. */
export const currentPerson = cache(async (): Promise<{ id: string; name: string | null; access: Access } | null> => {
  const user = await currentUser();
  if (!user) return null;
  // Only a verified address counts: anyone can type in someone else's.
  const verified = user.emailAddresses.filter((e) => e.verification?.status === "verified");
  return { id: user.id, name: user.firstName, access: accessFor(process.env.VIBE_ACCESS, verified.map((e) => e.emailAddress)) };
});

export async function currentAccess(): Promise<Access | null> {
  return (await currentPerson())?.access ?? null;
}

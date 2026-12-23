import type { Subject, Version } from "../../lib/ideas.ts";

/** The address of an idea's picture or rough cut. */
export const asset = (key: string) => `/ideas/file?${new URLSearchParams({ key })}`;

export const subjectOf = (client: string, run: string, idea: string, v: Version): Subject => ({
  client,
  run,
  idea,
  phase: v.phase,
  round: v.round,
  sha: v.sha,
});

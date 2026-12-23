// What people decide about finished videos, and where each decision is kept.
// Nothing here touches the network. The site and the Mac both use it.
//
// Every decision is a file of its own that is never changed:
//   _decisions/<client>/<etag>/<id>.json         the decision
//   _decisions/<client>/<etag>/<id>.settled.json what became of it: undone, or work started
//   _decisions/<client>/<etag>/archived.json     the cut was downloaded, or `vibe archive` put it away
// The ETag names the exact cut, so a decision never carries over to a new one. Only the
// first writer can create the settled file, so an undo and a start cannot both win.
// No client's name can start with an underscore, so none of this is taken for a video.

import { isClient, parseKey } from "./access.ts";

export const DECISIONS = "_decisions/";

export const REASONS = {
  "wrong-info": { label: "Wrong info", ask: "What's wrong?" },
  "too-salesy": { label: "Too salesy", ask: "Which part? (optional)" },
  "not-my-voice": { label: "Doesn't sound like me", ask: "What would you say? (optional)" },
} as const;
export type Reason = keyof typeof REASONS;

export type Verdict = { kind: "approve" } | { kind: "fix"; reason: Reason; note: string };

export type Decision = Verdict & {
  id: string;
  /** The video's key, `<client>/<name>`. */
  video: string;
  etag: string;
  /** When, by the site's clock. */
  at: string;
  /** The person's id in Clerk. */
  by: string;
  /** `owner` for someone who sees every client. */
  role: "client" | "owner";
};

export interface Settled {
  state: "undone" | "started";
  at: string;
}

export const NOTE_LIMIT = 500;
const ETAG = /^[0-9a-f]{32}(-\d+)?$/;
export const ID = /^\d{8}T\d{9}Z-[0-9a-f]{8}$/;

/** S3 gives an ETag in quotes. */
export const bareEtag = (etag: string | undefined) => (etag ?? "").replaceAll('"', "");

/** Ids sort by time. */
export function newId(now = new Date(), random = crypto.randomUUID()): string {
  return `${now.toISOString().replace(/[-:.]/g, "")}-${random.slice(0, 8)}`;
}

export function decisionPrefix(client: string, etag: string): string {
  return `${DECISIONS}${client}/${etag}/`;
}
/** There once the cut belongs in the archive. */
export const archivedKey = (client: string, etag: string) => `${decisionPrefix(client, etag)}archived.json`;
export const decisionKey = (d: { video: string; etag: string; id: string }) =>
  `${decisionPrefix(parseKey(d.video)!.client, d.etag)}${d.id}.json`;
export const settledKey = (key: string) => key.replace(/\.json$/, ".settled.json");

/** Reads a decision's key, or null when it is something else, such as a settled file. */
export function parseDecisionKey(key: string): { client: string; etag: string; id: string } | null {
  const [root, client, etag, file, extra] = key.split("/");
  if (`${root}/` !== DECISIONS || !client || !etag || !file || extra !== undefined) return null;
  const id = file.replace(/\.json$/, "");
  return isClient(client) && ETAG.test(etag) && file.endsWith(".json") && ID.test(id) ? { client, etag, id } : null;
}

export type Request =
  | { action: "decide"; key: string; etag: string; verdict: Verdict }
  | { action: "undo"; key: string; etag: string; id: string };

/** Checks what a browser sent. Null when any of it is wrong. */
export function parseRequest(body: unknown): Request | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.key !== "string" || !parseKey(b.key) || typeof b.etag !== "string" || !ETAG.test(b.etag)) return null;
  const { key, etag } = b;
  if (b.action === "undo") return typeof b.id === "string" && ID.test(b.id) ? { action: "undo", key, etag, id: b.id } : null;
  if (b.action !== "decide") return null;
  if (b.kind === "approve") return { action: "decide", key, etag, verdict: { kind: "approve" } };
  if (b.kind !== "fix" || typeof b.reason !== "string" || !Object.hasOwn(REASONS, b.reason)) return null;
  const note = b.note ?? "";
  if (typeof note !== "string" || note.length > NOTE_LIMIT) return null;
  return { action: "decide", key, etag, verdict: { kind: "fix", reason: b.reason as Reason, note: note.trim() } };
}

export interface Standing {
  decision: Decision;
  started: boolean;
}

/** The decision that counts for a cut: the latest that was not undone. */
export function standing(all: { decision: Decision; settled: Settled | null }[]): Standing | null {
  const kept = all.filter((d) => d.settled?.state !== "undone").sort((a, b) => (a.decision.id < b.decision.id ? 1 : -1));
  return kept[0] ? { decision: kept[0].decision, started: kept[0].settled?.state === "started" } : null;
}

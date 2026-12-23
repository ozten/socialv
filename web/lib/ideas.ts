// Ideas on their way to a video, as clients see and decide them. Nothing here touches
// the network. The Mac publishes them and reads the decisions; the site does the reverse.
//
//   _ideas/<client>/<run>.json                       every idea of a run
//   _ideas/<client>/<run>/<idea>/<hash>.jpg|mp4      its pictures and rough cuts
//   _decisions/<client>/ideas/<run>/<idea>/<phase>-r<round>/<id>.json (and .settled.json)

import { isClient, type Access } from "./access.ts";
import { DECISIONS, ID, NOTE_LIMIT } from "./decisions.ts";

export const IDEAS = "_ideas/";
export const PHASES = ["pitch", "story", "place", "visual", "storyboard"] as const;
export type Phase = (typeof PHASES)[number];
export const PHASE_NAMES: Record<Phase, string> = {
  pitch: "Pitch",
  story: "Why we care",
  place: "Place",
  visual: "Visual idea",
  storyboard: "Storyboard",
};

/** One version of an idea. Pictures and videos are keys in the bucket. */
export interface Version {
  phase: Phase;
  round: number;
  /** Names this exact text, so that a decision does not carry over to a later one. */
  sha: string;
  logline: string;
  changed?: string;
  text: string;
  beats: { name: string; see: string; hear: string; picture?: string }[];
  picture?: string;
  video?: string;
}

export type State =
  /** For the client to decide. */
  | "waiting"
  /** The next version is being written. */
  | "working"
  /** Its storyboard is greenlit. */
  | "making"
  | "made"
  | "archived";

export interface IdeaCard {
  id: string;
  title: string;
  state: State;
  phase: Phase;
  round: number;
  /** The current version, unless it is still being written. */
  version: Version | null;
  /** What was greenlit on the way here, first phase first. */
  past: Version[];
  /** When each phase was greenlit. Only /admin shows this and `draft`. */
  greenlit?: { phase: Phase; round: number; at: string }[];
  /** The next version is written, and waits for its pictures and the owner's look. */
  draft?: true;
}
export interface IdeaIndex {
  v: 1;
  client: string;
  run: string;
  ideas: IdeaCard[];
}

export const indexKey = (client: string, run: string) => `${IDEAS}${client}/${run}.json`;
export const isIndexKey = (key: string) => /^_ideas\/[^/]+\/[^/]+\.json$/.test(key);
export const assetPrefix = (client: string, run: string, idea: string) => `${IDEAS}${client}/${run}/${idea}/`;

export function canSeeClient(access: Access, client: string): boolean {
  return isClient(client) && (access === "*" || access.includes(client));
}
/** Whether this is an idea's picture or rough cut that the person may see. */
export function canSeeAsset(access: Access, key: string): boolean {
  const client = /^_ideas\/([^/]+)\/[a-z0-9-]+\/[a-z0-9-]+\/[0-9a-f]{16}\.(jpg|mp4)$/.exec(key)?.[1];
  return client !== undefined && canSeeClient(access, client);
}

/** What is being decided: one version of one idea. */
export interface Subject {
  client: string;
  run: string;
  idea: string;
  phase: Phase;
  round: number;
  sha: string;
}
export type IdeaKind = "greenlight" | "again" | "archive";
export interface IdeaDecisionFile extends Subject {
  id: string;
  kind: IdeaKind;
  note: string;
  at: string;
  /** The person's id in Clerk, and their first name when Clerk has it. */
  by: string;
  name?: string;
  role: "client" | "owner";
}

export const ideaDecisionPrefix = (s: Omit<Subject, "sha">) => `${DECISIONS}${s.client}/ideas/${s.run}/${s.idea}/${s.phase}-r${s.round}/`;
/** Whether this is a decision about an idea, and not what became of one. */
export const isIdeaDecisionKey = (key: string) => /^_decisions\/[^/]+\/ideas\/(?:[^/]+\/){3}[^/.]+\.json$/.test(key);

export type IdeaRequest =
  | { action: "decide"; subject: Subject; kind: IdeaKind; note: string }
  | { action: "undo"; subject: Subject; id: string };

/** Checks what a browser sent. Null when any of it is wrong. */
export function parseIdeaRequest(body: unknown): IdeaRequest | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  const slug = (v: unknown): v is string => typeof v === "string" && isClient(v);
  if (!slug(b.client) || !slug(b.run) || !slug(b.idea)) return null;
  if (!PHASES.includes(b.phase as Phase) || !Number.isInteger(b.round) || (b.round as number) < 1) return null;
  if (typeof b.sha !== "string" || !/^[0-9a-f]{64}$/.test(b.sha)) return null;
  const subject: Subject = { client: b.client, run: b.run, idea: b.idea, phase: b.phase as Phase, round: b.round as number, sha: b.sha };
  if (b.action === "undo") return typeof b.id === "string" && ID.test(b.id) ? { action: "undo", subject, id: b.id } : null;
  if (b.action !== "decide" || (b.kind !== "greenlight" && b.kind !== "again" && b.kind !== "archive")) return null;
  const note = typeof b.note === "string" ? b.note.trim() : "";
  // Another round needs to know what to change.
  if (note.length > NOTE_LIMIT || (b.kind === "again" && note === "")) return null;
  return { action: "decide", subject, kind: b.kind, note: b.kind === "greenlight" ? "" : note };
}

/** The decision that counts for a version: the latest that was not undone. */
export function ideaStanding(all: { decision: IdeaDecisionFile; state: "undone" | "started" | null }[], sha: string) {
  const kept = all.filter((d) => d.state !== "undone" && d.decision.sha === sha).sort((a, b) => (a.decision.id < b.decision.id ? 1 : -1));
  return kept[0] ? { decision: kept[0].decision, started: kept[0].state === "started" } : null;
}
export type IdeaStanding = NonNullable<ReturnType<typeof ideaStanding>>;

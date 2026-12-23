// Shows a run's ideas to the client on vibedirector.app, and applies what they decide.
// A decision goes through the idea's review on the board, like every other, so
// `socialv ideas` may run beside this.
//
// Left out of what is shown: the critics' remarks, the reasons ideas were archived, and
// "what changed" on versions that no longer wait, which were written for the owner.

import { spawn } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import type { DecisionStore } from "../../web/lib/decision-store.ts";
import {
  assetPrefix,
  ideaDecisionPrefix,
  indexKey,
  PHASE_NAMES,
  type IdeaCard,
  type IdeaDecisionFile,
  type IdeaIndex,
  type Subject,
  type Version,
} from "../../web/lib/ideas.ts";
import { formatGateDecision, type GateDecision } from "../board/gate.ts";
import { connect } from "../board/connect.ts";
import { FEEDBACK } from "../channels.ts";
import type { Config } from "../config.ts";
import { currentKey, ideaGates, ideaPass, reviewable } from "../ideas/desk.ts";
import { drafted } from "../ideas/writer.ts";
import { ideaDir, loadGreenlit, loadIdeas, versionName, type LoadedIdea } from "../ideas/store.ts";
import { PHASES } from "../schemas/idea.ts";
import { inside, readIfExists, sha256 } from "../step/files.ts";
import { quoted, UNDO_MS } from "./index.ts";

/** Where the ideas are published. */
export interface Shelf {
  read(key: string): Promise<string | null>;
  keys(prefix: string): Promise<string[]>;
  write(key: string, body: Buffer | string, type: string): Promise<void>;
}

export function s3Shelf(s3: S3Client, Bucket: string): Shelf {
  return {
    async read(Key) {
      try {
        return await (await s3.send(new GetObjectCommand({ Bucket, Key }))).Body!.transformToString();
      } catch (error) {
        if ((error as Error).name === "NoSuchKey") return null;
        throw error;
      }
    },
    async keys(Prefix) {
      const keys: string[] = [];
      let ContinuationToken: string | undefined;
      do {
        const page = await s3.send(new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken }));
        for (const o of page.Contents ?? []) keys.push(o.Key!);
        ContinuationToken = page.NextContinuationToken;
      } while (ContinuationToken);
      return keys;
    },
    write: async (Key, Body, ContentType) => void (await s3.send(new PutObjectCommand({ Bucket, Key, Body, ContentType }))),
  };
}

export interface IdeasPassOptions {
  client: string;
  run: string;
  store: Pick<DecisionStore, "ideaStanding" | "settle">;
  shelf: Shelf;
  tell(text: string): Promise<void>;
  now?: () => number;
  /** Makes a picture small enough for a phone. */
  shrink?(file: string): Promise<Buffer>;
}

const NEXT = { greenlight: "greenlit", again: "asked for another round of", archive: "archived" } as const;

function asReply(d: IdeaDecisionFile): GateDecision {
  if (d.kind === "greenlight") return { kind: "approve", items: null };
  if (d.kind === "again") return { kind: "revise", notes: quoted(d.note) };
  return { kind: "reject", reason: quoted(d.note) || "no reason given" };
}

/** One pass over a run: apply the client's decisions, then show where every idea stands. */
export async function ideasPass(config: Config, o: IdeasPassOptions): Promise<string[]> {
  const { client, run, now = Date.now } = o;
  const lines: string[] = [];
  const problems = new Set((await ideaPass(config, run)).problems);
  const ready = (await loadIdeas(config, run)).ideas.filter(reviewable);
  if (ready.length > 0) {
    const board = connect(config, FEEDBACK);
    const gates = await ideaGates(config, board, run, new Set(ready.map(currentKey)));
    let applied = false;
    for (const l of ready) {
      const gate = gates.get(currentKey(l));
      if (!gate?.packet || gate.decision) continue;
      const { id: idea, phase, round, title } = l.idea;
      const subject: Subject = { client, run, idea, phase, round, sha: await shaOf(config, run, l) };
      const standing = await o.store.ideaStanding(subject);
      if (!standing) continue;
      const d = standing.decision;
      if (!standing.started) {
        if (now() - Date.parse(d.at) < UNDO_MS) continue;
        if ((await o.store.settle(`${ideaDecisionPrefix(subject)}${d.id}.json`, "started")).state === "undone") continue;
      }
      await board.reply(gate.id, { text: formatGateDecision(asReply(d)), id: `client-${d.id}` });
      applied = true;
      const line = `${d.role === "owner" ? "You" : (d.name ?? "Client")} ${NEXT[d.kind]} ${title} (${PHASE_NAMES[phase].toLowerCase()})`;
      await o.tell(line);
      lines.push(d.kind === "greenlight" ? line : `${line}: ${d.note || "no reason given"}`);
    }
    if (applied) for (const p of (await ideaPass(config, run)).problems) problems.add(p);
  }
  if (await publish(config, o)) lines.push(`showed the ideas of ${run} to ${client}`);
  if (problems.size) lines.push(...[...problems].map((p) => `problem: ${p}`));
  return lines;
}

const rawVersion = (config: Config, run: string, id: string, at: { phase: string; round: number }) =>
  readIfExists(path.join(ideaDir(config, run, id), `${versionName(at)}.json`));

async function shaOf(config: Config, run: string, l: LoadedIdea): Promise<string> {
  return sha256((await rawVersion(config, run, l.idea.id, l.idea)) ?? "");
}

/** Publishes the run when anything in it changed. The pictures go first, so the page never points at a missing one. */
async function publish(config: Config, { client, run, shelf, shrink = phoneSized }: IdeasPassOptions): Promise<boolean> {
  const { ideas } = await loadIdeas(config, run);
  const files = new Map<string, string>();
  const cards = await Promise.all(ideas.filter((l) => l.problem === null).map((l) => cardOf(config, client, run, l, files)));
  const index: IdeaIndex = { v: 1, client, run, ideas: cards };
  const body = JSON.stringify(index);
  if ((await shelf.read(indexKey(client, run))) === body) return false;
  const there = new Set(await shelf.keys(`_ideas/${client}/${run}/`));
  for (const [key, file] of files) {
    if (there.has(key)) continue;
    if (key.endsWith(".mp4")) await shelf.write(key, await readFile(file), "video/mp4");
    else await shelf.write(key, await shrink(file), "image/jpeg");
  }
  await shelf.write(indexKey(client, run), body, "application/json");
  return true;
}

async function cardOf(config: Config, client: string, run: string, l: LoadedIdea, files: Map<string, string>): Promise<IdeaCard> {
  const { idea } = l;
  const dir = ideaDir(config, run, idea.id);
  const asset = async (name: string | undefined): Promise<string | undefined> => {
    if (name === undefined) return undefined;
    const file = inside(dir, name);
    const bytes = await readFile(file).catch(() => null);
    if (bytes === null) return undefined;
    const key = `${assetPrefix(client, run, idea.id)}${sha256(bytes).slice(0, 16)}.${path.extname(name) === ".mp4" ? "mp4" : "jpg"}`;
    files.set(key, file);
    return key;
  };
  const shown = async (v: LoadedIdea, at: { phase: Version["phase"]; round: number }, waiting: boolean): Promise<Version | null> => {
    if (!v.version) return null;
    const { logline, changed, text, beats, picture, video } = v.version;
    return {
      phase: at.phase,
      round: at.round,
      sha: sha256((await rawVersion(config, run, idea.id, at)) ?? ""),
      logline,
      ...(waiting && changed ? { changed } : {}),
      text,
      beats: await Promise.all(beats.map(async ({ name, see, hear, picture }) => ({ name, see, hear, picture: await asset(picture) }))),
      picture: await asset(picture),
      video: await asset(video),
    };
  };

  const past: Version[] = [];
  for (const phase of PHASES) {
    const at = idea.decisions.findLast((d) => d.phase === phase && d.kind === "greenlight");
    const greenlit = at && (await loadGreenlit(config, run, idea, phase));
    const version = greenlit && (await shown(greenlit, at, false));
    if (version) past.push(version);
  }
  const waiting = reviewable(l);
  // `made.json` beside the idea says that its video is finished.
  const made = (await readIfExists(path.join(dir, "made.json"))) !== null;
  return {
    id: idea.id,
    title: idea.title,
    state: idea.status === "archived" ? "archived" : idea.status === "ready" ? (made ? "made" : "making") : waiting ? "waiting" : "working",
    phase: idea.phase,
    round: idea.round,
    version: idea.status === "ready" ? null : await shown(l, idea, waiting),
    past,
    greenlit: idea.decisions.filter((d) => d.kind === "greenlight").map(({ phase, round, at }) => ({ phase, round, at })),
    ...(idea.status === "active" && !l.version && (await drafted(config, run, idea)) ? { draft: true as const } : {}),
  };
}

async function phoneSized(file: string): Promise<Buffer> {
  const out = path.join(tmpdir(), `idea-${process.pid}-${sha256(file).slice(0, 12)}.jpg`);
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn("ffmpeg", ["-v", "error", "-y", "-i", file, "-frames:v", "1", "-vf", "scale='min(1080,iw)':-2", "-q:v", "4", out], { stdio: "ignore" });
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg could not read ${file}`))));
    });
    return await readFile(out);
  } finally {
    await rm(out, { force: true });
  }
}

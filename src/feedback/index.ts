// Brings what clients decide on vibedirector.app to this Mac. It asks S3 every
// half minute, so decisions made while it is not running wait there. A fix
// becomes a task on the board; an approval becomes a note. Both reach the
// owner's phone. No language model, and nothing here can approve spending:
// it posts as `feedback`, which only the reviews of ideas trust.

import path from "node:path";
import { S3Client } from "@aws-sdk/client-s3";
import { decisionStore, type DecisionStore } from "../../web/lib/decision-store.ts";
import { parseDecisionKey, REASONS, settledKey, type Decision } from "../../web/lib/decisions.ts";
import { connect } from "../board/connect.ts";
import { EDITOR, FEEDBACK, feedbackChannel } from "../channels.ts";
import type { Config } from "../config.ts";
import { sendTelegram, telegramSettings } from "../notify/telegram.ts";
import { ideasPass, s3Shelf } from "./ideas.ts";
import { readIfExists, writeAtomic } from "../step/files.ts";

/** How long a client has to take a tap back before anything happens. */
export const UNDO_MS = 2 * 60_000;
const POLL_MS = 30_000;

export interface FeedbackOptions {
  client: string;
  store: DecisionStore;
  /** Sends one short line to the owner's phone. */
  tell(text: string): Promise<void>;
  now?: () => number;
}

/** What was already passed on, by decision. An approval stays `approve` until it is taken back. */
type Seen = Record<string, "approve" | "fix" | "undone">;

const title = (d: Decision) => path.basename(d.video).replace(/\.[^.]+$/, "");
const who = (d: Decision) => (d.role === "owner" ? "You" : "Client");
/** Their words must not call an agent: `@name` on the board does. */
export const quoted = (text: string) => text.replaceAll("@", "(at)").replace(/\s+/g, " ");

function taskText(d: Decision, run: string | undefined, cut: string | undefined, replaced: boolean): string {
  if (d.kind !== "fix") throw new Error("only a fix becomes a task");
  return [
    `Fix "${title(d)}": ${REASONS[d.reason].label}`,
    "",
    d.note ? `They wrote: "${quoted(d.note)}"` : "They wrote nothing more.",
    "",
    `Asked by ${d.role === "owner" ? "someone who sees every client" : "the client"} on vibedirector.app, ${d.at}. This approves no spending.`,
    `Video: ${d.video} (ETag ${d.etag})`,
    run && cut ? `Made from: runs/${run}/${cut}` : "Made from: not recorded when it was uploaded",
    ...(replaced ? ["That cut has since been replaced or removed."] : []),
  ].join("\n");
}

/** One pass over a client's decisions. Returns a line for each thing passed on. Safe to stop at any point. */
export async function feedbackPass(config: Config, { client, store, tell, now = Date.now }: FeedbackOptions): Promise<string[]> {
  const file = path.join(config.projectDir, ".socialv", `feedback-${client}.json`);
  const seen = JSON.parse((await readIfExists(file)) ?? "{}") as Seen;
  const keys = await store.keys(client);
  const all = new Set(keys);
  const board = connect(config, FEEDBACK);
  const lines: string[] = [];
  const mark = async (id: string, as: Seen[string]) => {
    seen[id] = as;
    await writeAtomic(file, `${JSON.stringify(seen, null, 2)}\n`);
  };
  const say = async (line: string) => {
    await tell(line);
    lines.push(line);
  };

  for (const key of keys.sort()) {
    const id = parseDecisionKey(key)?.id;
    if (!id) continue;
    const settled = all.has(settledKey(key));
    if (seen[id] && !(seen[id] === "approve" && settled)) continue;
    const d = await store.read(key);

    if (seen[id] === "approve") {
      // Only an undo settles an approval.
      await board.post(feedbackChannel(client), { text: `Approval taken back: "${title(d)}" (${d.video}, ETag ${d.etag})`, id: `feedback-${id}-undone` });
      await say(`${who(d)} took back the approval: ${title(d)}`);
      await mark(id, "undone");
      continue;
    }
    if (now() - Date.parse(d.at) < UNDO_MS) continue;
    if (d.kind === "approve") {
      if (!settled) {
        await board.post(feedbackChannel(client), {
          text: `Approved: "${title(d)}" (${d.video}, ETag ${d.etag}), by ${d.role === "owner" ? "someone who sees every client" : "the client"}, ${d.at}`,
          id: `feedback-${id}`,
        });
        await say(`${who(d)} approved: ${title(d)}`);
      }
      await mark(id, settled ? "undone" : "approve");
      continue;
    }
    // While the board is away, leave the client free to undo.
    await board.me();
    if ((await store.settle(key, "started")).state === "undone") {
      await mark(id, "undone");
      continue;
    }
    const head = await store.head(d.video);
    const same = head?.etag === d.etag;
    const run = same ? decodeURIComponent(head.metadata.run ?? "") : "";
    const cut = same ? decodeURIComponent(head.metadata.cut ?? "") : "";
    await board.tasks.create(feedbackChannel(client), {
      text: taskText(d, run || undefined, cut || undefined, !same),
      labels: { kind: "client-fix", client, reason: d.reason, decision: id, ...(run ? { run } : {}) },
      for: EDITOR,
      id: `feedback-${id}`,
    });
    await say(`${who(d)} asked for a fix: ${title(d)} (${REASONS[d.reason].label.toLowerCase()})`);
    await mark(id, "fix");
  }
  return lines;
}

/** Passes decisions on until `signal` aborts. */
export async function runFeedback(config: Config, client: string, runs: string[], signal: AbortSignal): Promise<void> {
  const log = (line: string) => process.stdout.write(`${line}\n`);
  const s3 = new S3Client({ region: process.env.VIBE_REGION ?? "us-west-2" });
  const bucket = process.env.VIBE_BUCKET ?? "vibedirector-media";
  const store = decisionStore(s3, bucket);
  const shelf = s3Shelf(s3, bucket);
  const settings = telegramSettings(config.projectDir);
  if (!settings) log("Telegram is not set up, so decisions only go to the board");
  const tell = async (text: string) => {
    if (settings) await sendTelegram(settings, text, { signal });
  };
  log(`waiting for decisions about ${client}${runs.length ? `; showing the ideas of ${runs.join(", ")}` : ""}`);
  let last = "";
  while (!signal.aborted) {
    try {
      for (const line of await feedbackPass(config, { client, store, tell })) log(line);
      for (const run of runs) for (const line of await ideasPass(config, { client, run, store, shelf, tell })) log(line);
      last = "";
    } catch (error) {
      if (signal.aborted) return;
      const text = error instanceof Error ? error.message : String(error);
      if (text !== last) log(`problem: ${text}; trying again`);
      last = text;
    }
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, POLL_MS);
      signal.addEventListener("abort", done, { once: true });
    });
  }
}

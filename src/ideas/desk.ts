// The desk where ideas wait for the owner. It opens one review thread per idea
// and round on the board, and applies the owner's replies to the idea's file.
// No language model. Everything is read again on each pass, and a decision is
// settled on the board before the file changes, so it can stop at any point.

import { createHash } from "node:crypto";
import { BoardError, type Board, type Message } from "openboardlol";
import { connect } from "../board/connect.ts";
import { formatGateDecision, packetIndex, parseGateReply, type GateDecision } from "../board/gate.ts";
import { CONDUCTOR, FEEDBACK, gatesChannel, STUDIO } from "../channels.ts";
import { handleOf, type Config } from "../config.ts";
import { PHASES, type Idea, type IdeaDecision, type Phase } from "../schemas/idea.ts";
import { decided, loadIdeas, saveIdea, type LoadedIdea } from "./store.ts";

/** What each phase asks of an idea, for the owner. */
export const PHASE_NAMES: Record<Idea["phase"], string> = {
  pitch: "Pitch",
  story: "Why we care",
  place: "Place",
  visual: "Visual idea",
  storyboard: "Storyboard",
};

export interface IdeaGate {
  id: string;
  root: Message;
  /** The message that a decision answers, or null while it is being posted. */
  packet: Message | null;
  /** The owner's decision, and the reply that holds it. */
  decision: { value: GateDecision; message: Message } | null;
}

/** Each phase has a page of its own, so a link keeps showing the same stage when an idea moves on. */
export const STAGE_PAGES: Record<Phase, string> = {
  pitch: "pitches",
  story: "stories",
  place: "places",
  visual: "visuals",
  storyboard: "storyboards",
};

/** The page for ideas in these phases: the phase's own, or the overview when there are several. */
export function ideasPath(run: string, phases: Iterable<Phase> = []): string {
  const [only, ...others] = new Set(phases);
  return `/${only && others.length === 0 ? STAGE_PAGES[only] : "ideas"}/${encodeURIComponent(run)}`;
}
export const gateKey = (idea: string, phase: string, round: number) => `${idea} ${phase} ${round}`;

/** The review threads of a run's ideas, by idea, phase and round. Only those of `wanted` have their replies read. */
export async function ideaGates(config: Config, board: Board, run: string, wanted: Set<string>): Promise<Map<string, IdeaGate>> {
  const out = new Map<string, IdeaGate>();
  let after: string | undefined;
  try {
    do {
      const page = await board.tasks.list({ channel: gatesChannel(run), state: "all", limit: 100, after });
      for (const { root } of page.tasks) {
        const l = root.labels ?? {};
        if (l.kind !== "idea" || l.run !== run || root.deleted_at) continue;
        // Only our own conductor opens reviews.
        if (root.by.handle !== handleOf(config, CONDUCTOR)) continue;
        const key = gateKey(l.idea ?? "", l.stage ?? "", Number(l.rev));
        if (wanted.has(key)) out.set(key, await readGate(config, board, root));
      }
      after = page.next_cursor;
    } while (after);
  } catch (error) {
    if (error instanceof BoardError && error.code === "not_found") return out;
    throw error;
  }
  return out;
}

async function readGate(config: Config, board: Board, root: Message): Promise<IdeaGate> {
  const replies = (await board.thread(root.id)).replies.filter((r) => !r.deleted_at);
  const at = packetIndex(replies, handleOf(config, CONDUCTOR));
  // `feedback` brings clients' decisions about ideas. The spend gates have a list of their own, without it.
  const owners = [config.owner, handleOf(config, STUDIO), handleOf(config, FEEDBACK)];
  let decision: IdeaGate["decision"] = null;
  for (const message of at < 0 ? [] : replies.slice(at + 1)) {
    const value = owners.includes(message.by.handle) ? parseGateReply(message.text) : null;
    if (value) {
      decision = { value, message };
      break;
    }
  }
  return { id: root.id, root, packet: replies[at] ?? null, decision };
}

export const currentKey = ({ idea }: LoadedIdea) => gateKey(idea.id, idea.phase, idea.round);

/** Ideas with something for the owner to look at. */
export const reviewable = (l: LoadedIdea) => l.idea.status === "active" && l.version !== null && l.problem === null;

const KINDS = { approve: "greenlight", revise: "again", reject: "archive" } as const;

async function open(config: Config, board: Board, run: string, l: LoadedIdea, existing: IdeaGate | undefined): Promise<string> {
  const { idea } = l;
  const key = `idea-${run}-${idea.id}-${idea.phase}-r${idea.round}`;
  const id =
    existing?.id ??
    (
      await board.tasks.create(gatesChannel(run), {
        text: `Idea review: ${idea.id}, ${idea.phase}, round ${idea.round}`,
        labels: { run, kind: "idea", idea: idea.id, stage: idea.phase, rev: String(idea.round) },
        for: CONDUCTOR,
        id: key,
      })
    ).task.id;
  const text = [
    `**${idea.title}** (${PHASE_NAMES[idea.phase]}, round ${idea.round})`,
    "",
    l.version!.logline,
    "",
    `Files: \`ideas/${idea.id}/\``,
    `Decide at ${config.reviewUrl.replace(/\/+$/, "")}${ideasPath(run, [idea.phase])}, or reply here with one of:`,
    "",
    "- `approve`: on to the next phase",
    "- `revise: <note>`: another round of this phase",
    "- `reject: <reason>`: archive it",
  ].join("\n");
  await board.reply(id, { text, id: `${key}-packet` });
  return id;
}

async function settle(board: Board, gate: IdeaGate): Promise<void> {
  const text = formatGateDecision(gate.decision!.value);
  let state = gate.root.task?.state;
  if (state === "completed" || state === "canceled") return;
  if (gate.decision!.value.kind !== "approve") return void (await board.tasks.cancel(gate.id, text));
  if (state === "blocked") state = (await board.tasks.unblock(gate.id)).task?.state;
  // A claim stranded by a crash ends with its lease; the next pass tries again.
  const claim = await board.tasks.claim(gate.id, { lease: 5 });
  await claim.complete(text);
}

export interface DeskPass {
  opened: string[];
  decided: { idea: Idea; decision: IdeaDecision }[];
  problems: string[];
}

/** One pass: apply what the owner decided, then open reviews for what is ready. */
export async function ideaPass(config: Config, run: string, board: Board = connect(config, CONDUCTOR)): Promise<DeskPass> {
  const { ideas, problems } = await loadIdeas(config, run);
  const out: DeskPass = { opened: [], decided: [], problems: [...problems, ...ideas.flatMap((l) => l.problem ?? [])] };
  const ready = ideas.filter(reviewable);
  if (ready.length === 0) return out;
  const gates = await ideaGates(config, board, run, new Set(ready.map(currentKey)));
  const newGates: string[] = [];
  const phases: Phase[] = [];
  for (const l of ready) {
    const gate = gates.get(currentKey(l));
    if (gate?.decision) {
      const { value, message } = gate.decision;
      const decision: IdeaDecision = {
        phase: l.idea.phase,
        round: l.idea.round,
        kind: KINDS[value.kind],
        note: value.kind === "revise" ? value.notes : value.kind === "reject" ? value.reason : "",
        message: message.id,
        at: message.created_at,
      };
      await settle(board, gate);
      const idea = decided(l.idea, decision);
      await saveIdea(config, run, idea);
      out.decided.push({ idea, decision });
    } else if (!gate?.packet) {
      newGates.push(await open(config, board, run, l, gate));
      phases.push(l.idea.phase);
      out.opened.push(l.idea.id);
    } else if (gate.root.task?.state === "ready") {
      await block(config, board, gate.id);
    }
  }
  if (newGates.length > 0) {
    // One message that mentions the owner, however many ideas there are: it is what reaches their phone.
    const n = newGates.length;
    const key = createHash("sha256").update(newGates.join()).digest("hex").slice(0, 32);
    await board.post(gatesChannel(run), {
      text: `@${config.owner} **${n} idea${n === 1 ? "" : "s"} to review**\n\nReview page: ${config.reviewUrl.replace(/\/+$/, "")}${ideasPath(run, phases)}`,
      id: `ideas-${key}`,
    });
    for (const id of newGates) await block(config, board, id);
  }
  return out;
}

async function block(config: Config, board: Board, id: string): Promise<void> {
  await board.tasks.block(id, `Waiting for @${config.owner} to decide. Reply in this thread.`, { kind: "approval" });
}

/** A line per decision, for whoever started this: decisions do not reach an agent otherwise. */
export function decisionLine({ idea, decision }: DeskPass["decided"][number]): string {
  const then =
    idea.status === "archived"
      ? "archived"
      : idea.status === "ready"
        ? "ready for a render plan"
        : `needs ${idea.phase} round ${idea.round} (${PHASES.indexOf(idea.phase) + 1} of ${PHASES.length})`;
  return `idea ${idea.id}: ${decision.kind}${decision.note ? `: ${decision.note}` : ""}; ${then}`;
}

/** Keeps the desk until `signal` aborts. */
export async function runIdeas(config: Config, run: string, opts: { signal?: AbortSignal; log?: (line: string) => void } = {}): Promise<void> {
  const log = opts.log ?? ((line) => process.stdout.write(`${line}\n`));
  const board = connect(config, CONDUCTOR);
  const said = new Set<string>();
  while (!opts.signal?.aborted) {
    try {
      const pass = await ideaPass(config, run, board);
      for (const id of pass.opened) log(`idea ${id}: waiting for the owner`);
      for (const d of pass.decided) log(decisionLine(d));
      for (const p of pass.problems.filter((p) => !said.has(p))) {
        said.add(p);
        log(`problem: ${p}`);
      }
      // A reply wakes it at once; a new file is seen within the timeout.
      await board.wait({ channel: gatesChannel(run), types: ["message.posted"] }, { timeout: "5s", signal: opts.signal });
    } catch (error) {
      if (opts.signal?.aborted) return;
      const text = error instanceof Error ? error.message : String(error);
      if (!said.has(text)) log(`problem: ${text}; trying again`);
      said.add(text);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

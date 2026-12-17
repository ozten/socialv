// The approval page (design 6.2): one decision, shown for a person. What it
// costs, how long it takes, what goes in and what there is already, with the
// exact request one click away. Reads the board and the project folder, and
// keeps nothing: the decision is a reply in the gate's thread, as before.

import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { BoardError, type Board, type Message } from "openboardlol";
import { connect } from "../board/connect.ts";
import { packetIndex, parseGateReply, type GateDecision } from "../board/gate.ts";
import { CONDUCTOR, gatesChannel, STUDIO } from "../channels.ts";
import { handleOf, runDir, type Config } from "../config.ts";
import { envelopesPath } from "../conductor/pipelines/render.ts";
import { inputDigest } from "../gateway/action.ts";
import { packetActions } from "../gateway/approval.ts";
import { readBudget } from "../gateway/budget.ts";
import { costLogPath } from "../gateway/cost-log.ts";
import { modelName } from "../gateway/video-models.ts";
import { Envelope, Envelopes, LocalTake, Take } from "../schemas/render.ts";
import { approvalPath, encodePath, escapeHtml, fileKind, STYLE } from "./html.ts";

export type ApprovalState =
  /** Not ready to decide yet. */
  | "preparing"
  | "waiting"
  /** Decided, and the conductor has not acted on it yet. */
  | "sent"
  | "approved"
  | "rejected"
  | "reworking";

export interface Gate {
  run: string;
  id: string;
  stage: string;
  rev: number;
  state: ApprovalState;
  /** When the review was posted. */
  opened: string | null;
  /** The packet's message, which a decision is bound to. */
  packet: Message | null;
}

/** A video or image the browser can load from this server. */
interface Media {
  label: string;
  href: string;
  kind: "image" | "audio" | "video";
}

interface SpendItem {
  n: number;
  shot: string;
  label: string;
  model: string;
  estUsd: number;
  maxUsd: number;
  seconds: number | null;
  shape: string;
  settings: string;
  prompt: string;
  files: string[];
  actionId: string;
  digest: string;
  progress: "waiting" | "rendering" | "done" | "failed" | null;
  result: ExistingTake | null;
}

interface ExistingTake {
  shot: string;
  label: string;
  model: string;
  href: string;
  costUsd: number;
  mtime: number;
}

export interface Approval {
  gate: Gate;
  kind: "spend" | "takes" | "other";
  title: string;
  /** Why this cannot be approved from here, or null. */
  problem: string | null;
  items: SpendItem[];
  estUsd: number;
  maxUsd: number;
  minutes: { low: number; high: number; from: string } | null;
  expires: string | null;
  inputs: Media[];
  existing: ExistingTake[];
  /** Videos of these scenes made on this computer. Shown to compare; not part of the decision. */
  local: (LocalTake & { href: string })[];
  spent: { usd: number; limit: number } | null;
}

// ----- Gates, from the board --------------------------------------------------

async function gateRoots(board: Board, run: string): Promise<Message[]> {
  const roots: Message[] = [];
  let after: string | undefined;
  try {
    do {
      const page = await board.tasks.list({ channel: gatesChannel(run), state: "all", limit: 100, after });
      for (const { root } of page.tasks) {
        if (root.labels?.kind === "gate" && root.labels.run === run && !root.deleted_at) roots.push(root);
      }
      after = page.next_cursor;
    } while (after);
  } catch (error) {
    // Nothing has been posted for this run yet.
    if (error instanceof BoardError && error.code === "not_found") return [];
    throw error;
  }
  return roots;
}

async function readGate(config: Config, board: Board, run: string, root: Message): Promise<Gate> {
  const gate: Gate = {
    run,
    id: root.id,
    stage: root.labels?.stage ?? "",
    rev: Number(root.labels?.rev) || 1,
    state: "preparing",
    opened: null,
    packet: null,
  };
  const thread = await board.thread(root.id);
  const replies = thread.replies.filter((r) => !r.deleted_at);
  const at = packetIndex(replies, handleOf(config, CONDUCTOR));
  gate.packet = replies[at] ?? null;
  gate.opened = gate.packet?.created_at ?? null;
  const task = root.task;
  if (task?.state === "completed") gate.state = "approved";
  else if (task?.state === "canceled") gate.state = parseGateReply(task.reason ?? "")?.kind === "revise" ? "reworking" : "rejected";
  else if (gate.packet) {
    const owners = [config.owner, handleOf(config, STUDIO)];
    const decided = replies.slice(at + 1).some((r) => owners.includes(r.by.handle) && parseGateReply(r.text));
    gate.state = decided ? "sent" : "waiting";
  }
  return gate;
}

/** The gates of a run that want a decision now, oldest first. */
export async function waitingGates(config: Config, run: string): Promise<Gate[]> {
  const board = connect(config, STUDIO);
  const blocked = (await gateRoots(board, run)).filter((r) => r.task?.state === "blocked");
  const gates = await Promise.all(blocked.map((root) => readGate(config, board, run, root)));
  return gates.filter((g) => g.state === "waiting").sort((a, b) => (a.opened ?? "").localeCompare(b.opened ?? ""));
}

export async function findGate(config: Config, run: string, id: string): Promise<Gate | null> {
  const board = connect(config, STUDIO);
  const root = (await gateRoots(board, run)).find((r) => r.id === id);
  return root ? readGate(config, board, run, root) : null;
}

// ----- What the decision is about, from the project folder --------------------

async function json(file: string): Promise<unknown> {
  return JSON.parse(await readFile(file, "utf8"));
}

/** The address of a project file this server serves, or null. */
function mediaOf(file: string): Media | null {
  const kind = fileKind(file);
  if (kind !== "image" && kind !== "audio" && kind !== "video") return null;
  const top = file.split("/")[0];
  const href = top === "runs" ? `/${encodePath(file)}` : top === "assets" || top === "source" ? `/project/${encodePath(file)}` : null;
  if (!href) return null;
  const name = path.posix.basename(file, path.posix.extname(file)).replace(/[_-]+/g, " ");
  return { label: name, href, kind };
}

async function takesOf(config: Config, run: string, shot: string): Promise<ExistingTake[]> {
  const rel = path.join("renders", "takes", shot);
  const dir = path.join(runDir(config, run), rel);
  const out: ExistingTake[] = [];
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (!name.endsWith(".json")) continue;
    try {
      const take = Take.parse(await json(path.join(dir, name)));
      out.push({
        shot,
        label: take.label,
        model: modelName(take.endpoint),
        href: `/runs/${encodeURIComponent(run)}/${encodePath(take.video)}`,
        costUsd: take.cost_usd,
        mtime: (await stat(path.join(dir, name))).mtimeMs,
      });
    } catch {
      // Not a finished take.
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

async function localTakes(config: Config, run: string, shots: string[]): Promise<Approval["local"]> {
  const dir = path.join(runDir(config, run), "renders", "local");
  const out: Approval["local"] = [];
  for (const name of (await readdir(dir).catch(() => [] as string[])).sort()) {
    if (!name.endsWith(".json")) continue;
    try {
      const take = LocalTake.parse(await json(path.join(dir, name)));
      await stat(path.join(runDir(config, run), take.video));
      if (shots.includes(take.shot)) out.push({ ...take, href: `/runs/${encodeURIComponent(run)}/${encodePath(take.video)}` });
    } catch {
      // Not a finished local video.
    }
  }
  return out;
}

interface CostRow {
  at: number;
  action: string;
  operation: string;
  endpoint: string;
  event: string;
  request: string;
  actual: number;
}

/** The cost log's rows. Only the last column, the note, can hold a comma. */
async function costRows(config: Config, run: string): Promise<CostRow[]> {
  const text = await readFile(costLogPath(runDir(config, run)), "utf8").catch(() => "");
  return text
    .split("\n")
    .slice(1)
    .filter(Boolean)
    .map((line) => line.split(","))
    .map((c) => ({ at: Date.parse(c[0]!), action: c[3]!, operation: c[4]!, endpoint: c[5]!, event: c[6]!, request: c[7]!, actual: Number(c[10]) || 0 }));
}

/**
 * The middle half of past render times, in minutes. One render that waited
 * half a day for a fix should not change what we tell the owner.
 */
export function middleHalf(minutes: number[]): { low: number; high: number } | null {
  if (minutes.length === 0) return null;
  const sorted = [...minutes].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.round(q * (sorted.length - 1))]!;
  return { low: at(0.25), high: at(0.75) };
}

const ENOUGH = 3;

/** How long these renders should take, from past ones. The gateway renders one at a time, so they add up. */
function timeFor(rows: CostRow[], endpoints: string[]): Approval["minutes"] {
  const started = new Map<string, number>();
  const past: { endpoint: string; minutes: number }[] = [];
  for (const row of rows) {
    if (row.operation !== "render" || !row.request) continue;
    if (row.event === "submitted") started.set(row.request, row.at);
    else if (row.event === "succeeded" && started.has(row.request)) {
      past.push({ endpoint: row.endpoint, minutes: (row.at - started.get(row.request)!) / 60_000 });
    }
  }
  if (past.length === 0) return null;
  let low = 0;
  let high = 0;
  const unknown = new Set<string>();
  for (const endpoint of endpoints) {
    const own = past.filter((p) => p.endpoint === endpoint);
    if (own.length < ENOUGH) unknown.add(modelName(endpoint));
    const range = middleHalf((own.length >= ENOUGH ? own : past).map((p) => p.minutes))!;
    low += range.low;
    high += range.high;
  }
  const from = `${endpoints.length > 1 ? "Made one at a time. " : ""}Based on ${past.length} earlier render${past.length === 1 ? "" : "s"}${
    unknown.size ? `; little or no history yet for ${[...unknown].join(", ")}, so this is a guess` : ""
  }.`;
  return { low, high, from };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const sceneName = (shot: string) => `scene ${Number(shot.replace("shot_", "")) || shot}`;
const usd = (n: number) => `$${n.toFixed(2)}`;

export async function loadApproval(config: Config, gate: Gate): Promise<Approval> {
  const base: Approval = {
    gate,
    kind: "other",
    title: gate.stage.replace(/-/g, " "),
    problem: null,
    items: [],
    estUsd: 0,
    maxUsd: 0,
    minutes: null,
    expires: null,
    inputs: [],
    existing: [],
    local: [],
    spent: null,
  };
  const match = /^([a-z0-9][a-z0-9-]*)-(spend|review)$/.exec(gate.stage);
  if (!match) return base;
  const [, plan, what] = match as unknown as [string, string, "spend" | "review"];
  const dir = runDir(config, gate.run);
  let list: Envelopes;
  try {
    list = Envelopes.parse(await json(path.join(dir, envelopesPath(plan))));
  } catch {
    // Not a render job, or its requests are not written yet.
    return what === "spend" ? { ...base, kind: "spend", problem: "The requests are still being priced." } : base;
  }

  const rows = await costRows(config, gate.run);
  const listed = gate.packet ? packetActions(gate.packet.text) : [];
  const out: Approval = { ...base, kind: what === "spend" ? "spend" : "takes", estUsd: list.total_est_usd, maxUsd: list.total_max_usd };
  const problems = new Set<string>();
  const inputs = new Map<string, Media>();
  const takes = new Map<string, ExistingTake[]>();

  for (const e of list.envelopes) {
    let envelope: Envelope;
    try {
      envelope = Envelope.parse(await json(path.join(dir, e.path)));
    } catch {
      problems.add(`The request for item ${e.n} cannot be read.`);
      continue;
    }
    // The page shows the files; the approval covers what the packet lists. They must be the same requests.
    if (what === "spend" && gate.packet && !listed.some((a) => a.n === e.n && a.action_id === envelope.action_id && a.digest === inputDigest(envelope))) {
      problems.add("These requests changed after they were posted for approval, so they cannot be approved. They need to be priced and posted again.");
    }
    const { prompt, ...settings } = envelope.input;
    if (!takes.has(e.shot)) takes.set(e.shot, await takesOf(config, gate.run, e.shot));
    const result = takes.get(e.shot)!.find((t) => t.href.endsWith(`/${encodeURIComponent(`${plan}-${e.take}`)}.mp4`)) ?? null;
    const last = rows.filter((r) => r.action === e.action_id).at(-1)?.event;
    out.items.push({
      n: e.n,
      shot: e.shot,
      label: e.label,
      model: modelName(e.endpoint),
      estUsd: envelope.est_cost_usd,
      maxUsd: envelope.max_cost_usd,
      seconds: Number(settings.duration) || null,
      shape: [settings.aspect_ratio, settings.resolution].filter(Boolean).map((v) => String(v).toLowerCase()).join(", "),
      settings: Object.entries(settings).map(([k, v]) => `${k}=${String(v)}`).join(", "),
      prompt: String(prompt ?? ""),
      files: envelope.input_files.map((f) => f.path),
      actionId: e.action_id,
      digest: e.digest,
      progress: result ? "done" : last === "submitted" ? "rendering" : last === "failed" || last === "refused" || last === "outcome_unknown" ? "failed" : gate.state === "approved" ? "waiting" : null,
      result,
    });
    for (const file of envelope.input_files) {
      const media = mediaOf(file.path);
      if (media) inputs.set(file.path, media);
    }
    if (!out.expires || envelope.expires_at < out.expires) out.expires = envelope.expires_at;
  }

  const shots = [...new Set(out.items.map((i) => i.shot))];
  const of = shots.length === 1 ? sceneName(shots[0]!) : plural(shots.length, "scene");
  const open = ["preparing", "waiting", "sent"].includes(gate.state);
  out.title =
    what === "spend" && !open
      ? `${plural(list.envelopes.length, "video")} of ${of}`
      : what === "spend"
      ? `Make ${plural(list.envelopes.length, "video")} of ${of}?`
      : `Look at ${plural(list.envelopes.length, "new video")} of ${of}`;
  // The newest earlier take of each scene: what a new one has to beat.
  const made = new Set(out.items.map((i) => i.result?.href));
  out.existing = shots.flatMap((shot) => (takes.get(shot) ?? []).filter((t) => !made.has(t.href)).slice(0, 1));
  out.local = await localTakes(config, gate.run, shots);
  out.inputs = [...inputs.values()];
  out.minutes = timeFor(rows, list.envelopes.map((e) => e.endpoint));

  if (what === "spend") {
    if (out.expires && Date.parse(out.expires) <= Date.now()) problems.add("This approval has expired. The requests need to be priced and posted again.");
    if (gate.packet?.edited_at) problems.add("The board message for this approval was edited after it was posted, so the gateway will not accept it.");
    const spent = rows.reduce((sum, r) => sum + (r.event === "succeeded" ? r.actual : 0), 0);
    const limit = readBudget(config.projectDir).run_usd;
    out.spent = { usd: spent, limit };
    if (gate.state === "waiting" && spent + out.maxUsd > limit) {
      problems.add(`This could pass the ${usd(limit)} limit for this video: ${usd(spent)} is already spent. Raise run_usd in socialv.json first.`);
    }
  }
  out.problem = problems.size ? [...problems].join(" ") : null;
  return out;
}

/** Changes when the page would look different: a page that is open reloads on it. */
export function versionOf(a: Approval): string {
  const parts = [a.gate.state, a.gate.packet?.id, a.problem, ...a.items.map((i) => i.progress), ...a.local.map((t) => t.href)];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
}

/** Which decisions this page offers. A spend is not reworked from here: its plan is a file somebody edits. */
export function allowed(a: Approval, kind: GateDecision["kind"]): boolean {
  if (a.gate.state !== "waiting") return false;
  if (kind === "approve") return a.problem === null;
  if (kind === "revise") return a.kind === "other";
  return true;
}

// ----- The pages --------------------------------------------------------------

const APPROVAL_STYLE = `
main { max-width: 60rem; padding-bottom: 8rem; }
h1 { font-size: 1.75rem; margin: .25rem 0 1rem; }
main > h2 { margin: 2rem 0 .75rem; }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); gap: .75rem; margin: 0; }
.facts div { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: .8rem 1rem; }
.facts dt { color: var(--muted); font-size: .85rem; }
.facts dd { margin: 0; font-size: 1.5rem; font-weight: 650; line-height: 1.3; }
.facts dd + dd { font-size: .85rem; font-weight: 400; color: var(--muted); }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: .75rem; }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: .8rem 1rem; min-width: 0; }
.card h3 { margin: 0; font-size: 1.05rem; overflow-wrap: anywhere; }
.card .price { font-size: 1.3rem; font-weight: 650; }
.card p { margin: .25rem 0; }
.card video { width: 100%; max-height: 60vh; }
.thumbs { display: flex; flex-wrap: wrap; gap: .75rem; }
.thumbs figure { margin: 0; width: 9rem; }
.thumbs img { width: 9rem; height: 9rem; object-fit: cover; margin: 0; }
.thumbs figcaption { font-size: .85rem; color: var(--muted); margin-top: .25rem; overflow-wrap: anywhere; }
.thumbs .sound { width: 18rem; max-width: 100%; }
.banner { border: 1px solid var(--line); border-left: 4px solid var(--accent); background: var(--panel); border-radius: 8px; padding: .75rem 1rem; margin: 1rem 0; }
.banner.stop { border-left-color: #b3261e; }
.banner.done { border-left-color: #1e8e3e; }
details { margin: .5rem 0; }
summary { cursor: pointer; }
button { font: inherit; padding: .65rem 1.2rem; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
button.primary { background: var(--accent); border-color: var(--accent); color: var(--bg); font-weight: 600; }
textarea { font: inherit; width: 100%; min-height: 4rem; padding: .5rem; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); }
.bar { position: fixed; left: 0; right: 0; bottom: 0; background: var(--bg); border-top: 1px solid var(--line); }
.bar > div { max-width: 60rem; margin: 0 auto; padding: .75rem 1rem; display: flex; flex-wrap: wrap; gap: .75rem; align-items: center; }
.bar .why { flex: 1 1 100%; }
.bar [role=status] { flex: 1 1 12rem; font-size: .95rem; }
[hidden] { display: none !important; }
.inbox { display: grid; gap: .75rem; margin: 0 0 2rem; }
.inbox a { display: flex; gap: 1rem; align-items: center; background: var(--panel); border: 1px solid var(--line); border-radius: 10px;
  padding: .75rem; color: var(--fg); text-decoration: none; }
.inbox a:hover { border-color: var(--accent); }
.inbox img, .inbox video { width: 5rem; height: 5rem; object-fit: cover; margin: 0; flex: none; }
.inbox strong { display: block; font-size: 1.1rem; }
`;

function page(title: string, body: string, attributes = "", script = false): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)} · socialv</title>
<style>${STYLE}${APPROVAL_STYLE}</style>
</head>
<body${attributes}>
${body}
${script ? `<script src="/app/approval.js"></script>\n` : ""}</body>
</html>
`;
}

function duration(minutes: NonNullable<Approval["minutes"]>): string {
  const round = (m: number) => (m > 10 ? Math.round(m / 5) * 5 : Math.max(1, Math.round(m)));
  const [low, high] = [round(minutes.low), round(minutes.high)];
  return low === high ? `${low} min` : `${low}–${high} min`;
}

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function video(href: string, label: string): string {
  return `<video controls playsinline preload="metadata" src="${escapeHtml(href)}#t=0.5" aria-label="${escapeHtml(label)}"></video>`;
}

function mediaHtml(m: Media): string {
  const href = escapeHtml(m.href);
  const label = escapeHtml(m.label);
  if (m.kind === "audio") return `<figure class="sound"><audio controls preload="metadata" src="${href}"></audio><figcaption>${label}</figcaption></figure>`;
  if (m.kind === "video") return `<figure>${video(m.href, m.label)}<figcaption>${label}</figcaption></figure>`;
  return `<figure><a href="${href}" target="_blank" rel="noopener"><img src="${href}" alt="${label}"></a><figcaption>${label}</figcaption></figure>`;
}

const PROGRESS = { waiting: "Waiting its turn", rendering: "Rendering now", done: "Done", failed: "Did not work; see the board" };

function card(item: SpendItem, oneScene: boolean, showLabel: boolean): string {
  const scene = sceneName(item.shot).replace("s", "S");
  return `<section class="card" data-item="${item.n}">
<h3>${escapeHtml(oneScene ? item.model : scene)}</h3>
${item.result ? video(item.result.href, `${scene}, ${item.model}`) : ""}
<p class="price">${usd(item.result?.costUsd ?? item.estUsd)}</p>
${item.progress ? `<p><strong>${PROGRESS[item.progress]}</strong></p>` : ""}
<p class="muted">${escapeHtml([oneScene ? null : item.model, item.seconds ? `${item.seconds} seconds` : null, item.shape].filter(Boolean).join(" · "))}</p>
${showLabel ? `<p>${escapeHtml(item.label)}</p>` : ""}
</section>`;
}

function boardLink(config: Config, gate: Gate): string {
  const url = new URL(config.boardUrl);
  url.search = new URLSearchParams({ board: config.boardName, channel: gatesChannel(gate.run), thread: gate.id }).toString();
  return url.toString();
}

function banner(a: Approval): string {
  const say = (text: string, cls = "") => `<div class="banner ${cls}">${escapeHtml(text)}</div>`;
  switch (a.gate.state) {
    case "waiting":
      return a.problem ? say(a.problem, "stop") : "";
    case "sent":
      return say("Your decision is recorded on the board. Waiting for socialv to act on it; if this does not change in a minute, check that `socialv up` is running.");
    case "approved": {
      if (a.kind !== "spend") return say("You approved this.", "done");
      const done = a.items.filter((i) => i.progress === "done").length;
      return done === a.items.length
        ? say("All the videos are ready. Compare them below.", "done")
        : a.items.every((i) => i.progress === "done" || i.progress === "failed")
          ? say(`${done} of ${a.items.length} are ready. The rest did not work: the reason is in the thread on the board.`, "stop")
          : say(`Approved. ${done} of ${a.items.length} ready. This page updates itself.`, "done");
    }
    case "rejected":
      return say("You said no to this. Nothing will be made from it.", "stop");
    case "reworking":
      return say("Sent back for changes. The new version will appear on the home page.");
    default:
      return say("This is not ready to decide yet. This page updates itself.");
  }
}

/** One approval, for a person. Everything from a file, a model or the board is escaped. */
export function approvalHtml(config: Config, a: Approval): string {
  const { gate } = a;
  const base = `/runs/${encodeURIComponent(gate.run)}/`;
  const oneScene = new Set(a.items.map((i) => i.shot)).size === 1;

  // Cards that the model alone does not tell apart say what each one tries.
  const showLabels = !oneScene || new Set(a.items.map((i) => i.model)).size < a.items.length;

  const facts: string[] = [];
  const fact = (term: string, value: string, note = "") =>
    facts.push(`<div><dt>${escapeHtml(term)}</dt><dd>${escapeHtml(value)}</dd>${note ? `<dd>${escapeHtml(note)}</dd>` : ""}</div>`);
  if (a.kind === "spend") {
    fact("Estimated cost", usd(a.estUsd), `At most ${usd(a.maxUsd)}`);
    if (a.minutes && a.items.some((i) => i.progress !== "done")) fact("Time to make", duration(a.minutes), a.minutes.from);
    if (a.spent) fact("Spent on this video so far", usd(a.spent.usd), `Limit ${usd(a.spent.limit)}`);
    if (a.expires && gate.state === "waiting") fact("Decide by", when(a.expires), "After that it has to be priced again");
  }

  const requests = a.items
    .map(
      (i) => `<details><summary>${i.n}. ${escapeHtml(i.model)}: ${escapeHtml(i.label)}</summary>
<pre>${escapeHtml(i.prompt)}</pre>
<p class="muted">Settings: ${escapeHtml(i.settings)}</p>
<p class="muted">Files: ${escapeHtml(i.files.join(", ") || "none")}</p>
<p class="muted">Action <code>${escapeHtml(i.actionId)}</code>, digest <code>${escapeHtml(i.digest)}</code></p>
</details>`,
    )
    .join("\n");

  const record = `${base}review/${encodeURIComponent(`${gate.stage}-${gate.rev}`)}.html`;
  const approveLabel = a.kind === "spend" ? `Approve, up to ${usd(a.maxUsd)}` : a.kind === "takes" ? "Done looking" : "Approve";
  const bar =
    gate.state === "waiting"
      ? `<div class="bar"><div>
<div class="why" hidden><textarea aria-label="Why" placeholder=""></textarea></div>
<button type="button" class="primary" data-kind="approve"${allowed(a, "approve") ? "" : " disabled"}>${escapeHtml(approveLabel)}</button>
${allowed(a, "revise") ? `<button type="button" data-kind="revise" data-ask="What should change?">Ask for changes</button>` : ""}
<button type="button" data-kind="reject" data-ask="Why not? This stops this job.">${a.kind === "spend" ? "Don’t make these" : "Reject"}</button>
<button type="button" data-cancel hidden>Cancel</button>
<span role="status"></span>
</div></div>`
      : "";

  const body = `<main>
<p class="muted"><a href="/">Waiting for you</a> · <a href="${escapeHtml(base)}">${escapeHtml(gate.run)}</a></p>
<h1>${escapeHtml(a.title)}</h1>
${banner(a)}
${facts.length ? `<dl class="facts">${facts.join("\n")}</dl>` : ""}
${a.items.length ? `<h2>${a.kind === "spend" && gate.state !== "approved" ? "What you would get" : "The videos"}</h2>\n<div class="cards">${a.items.map((i) => card(i, oneScene, showLabels)).join("\n")}</div>` : ""}
${
  a.existing.length
    ? `<h2>What you have now</h2>\n<div class="cards">${a.existing
        .map(
          (t) => `<section class="card"><h3>${escapeHtml(`${sceneName(t.shot).replace("s", "S")}: ${t.model}`)}</h3>${video(t.href, t.label)}<p class="price">${usd(t.costUsd)}</p></section>`,
        )
        .join("\n")}</div>`
    : ""
}
${
  a.local.length
    ? `<h2>Made on this computer</h2>\n<p class="muted">To compare with. Your decision does not cover these.</p>\n<div class="cards">${a.local
        .map(
          (t) => `<section class="card"><h3>${escapeHtml(oneScene ? t.model : `${sceneName(t.shot).replace("s", "S")}: ${t.model}`)}</h3>${video(t.href, t.label)}<p class="price">No fees</p><p class="muted">${escapeHtml(`Took ${Math.max(1, Math.round(t.minutes))} min`)}</p><p>${escapeHtml(t.label)}</p></section>`,
        )
        .join("\n")}</div>`
    : ""
}
${a.inputs.length && a.kind === "spend" ? `<h2>Made from</h2>\n<div class="thumbs">${a.inputs.map(mediaHtml).join("\n")}</div>` : ""}
${requests ? `<h2>Exact requests</h2>\n${requests}` : `<p><a href="${escapeHtml(record)}" target="_blank" rel="noopener">See what you are deciding on</a></p>`}
<p class="muted"><a href="${escapeHtml(boardLink(config, gate))}" target="_blank" rel="noopener">The agents’ thread on the board</a></p>
</main>
${bar}`;
  const data = { run: gate.run, gate: gate.id, packet: gate.packet?.id ?? "", version: versionOf(a) };
  const attributes = Object.entries(data).map(([k, v]) => ` data-${k}="${escapeHtml(v)}"`).join("");
  return page(a.title, body, attributes, true);
}

/** The home page's list of decisions. */
export function inboxHtml(approvals: Approval[]): string {
  const tiles = approvals.map((a) => {
    const image = a.inputs.find((m) => m.kind === "image");
    const take = a.existing[0] ?? a.items.find((i) => i.result)?.result;
    const picture = take
      ? `<video preload="metadata" muted playsinline src="${escapeHtml(take.href)}#t=0.5"></video>`
      : image
        ? `<img src="${escapeHtml(image.href)}" alt="">`
        : "";
    const facts = [
      a.kind === "spend" ? `About ${usd(a.estUsd)}` : null,
      a.kind === "spend" && a.minutes ? duration(a.minutes) : null,
      a.gate.opened ? `waiting since ${when(a.gate.opened)}` : null,
    ].filter(Boolean);
    return `<a href="${escapeHtml(approvalPath(a.gate.run, a.gate.id))}">${picture}<span><strong>${escapeHtml(a.title)}</strong><span class="muted">${escapeHtml(facts.join(" · "))}<br>${escapeHtml(a.gate.run)}</span></span></a>`;
  });
  return tiles.length ? `<div class="inbox">${tiles.join("\n")}</div>` : `<p class="muted">Nothing is waiting for you.</p>`;
}

export function homeHtml(inbox: string, runs: string): string {
  return page("Waiting for you", `<main>\n<h1>Waiting for you</h1>\n${inbox}\n<h2>Videos</h2>\n${runs}\n</main>`);
}

/** The page's script. Plain JavaScript, served as a file so the policy needs no inline scripts. */
export const APPROVAL_JS = String.raw`"use strict";
(() => {
  const { run, gate, packet, version } = document.body.dataset;
  const api = "/api/approvals/" + encodeURIComponent(run) + "/" + encodeURIComponent(gate);
  const bar = document.querySelector(".bar");
  let busy = false;

  if (bar) {
    const why = bar.querySelector(".why"), text = why.querySelector("textarea"), status = bar.querySelector("[role=status]");
    const cancel = bar.querySelector("[data-cancel]");
    const buttons = [...bar.querySelectorAll("button[data-kind]")];
    const locked = new Set(buttons.filter((b) => b.disabled));
    let asking = null;
    const ask = (button) => {
      asking = button;
      why.hidden = cancel.hidden = !button;
      for (const b of buttons) b.hidden = Boolean(button) && b !== button;
      if (button) { text.placeholder = button.dataset.ask; text.setAttribute("aria-label", button.dataset.ask); text.focus(); }
      status.textContent = "";
    };
    cancel.addEventListener("click", () => ask(null));
    for (const button of buttons) button.addEventListener("click", async () => {
      if (button.dataset.ask && asking !== button) return ask(button);
      const note = text.value.trim();
      if (button.dataset.ask && !note) { status.textContent = "Write a few words first."; return; }
      busy = true;
      for (const b of buttons) b.disabled = true;
      status.textContent = "Sending…";
      try {
        const res = await fetch(api + "/decision", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ packet, kind: button.dataset.kind, note }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || "the server answered " + res.status);
        location.reload();
      } catch (error) {
        busy = false;
        for (const b of buttons) b.disabled = locked.has(b);
        status.textContent = "Not sent: " + error.message;
      }
    });
  }

  // Reload when something changed, but not under somebody who is writing or watching.
  async function poll() {
    try {
      const now = await (await fetch(api)).json();
      const playing = [...document.querySelectorAll("video, audio")].some((m) => !m.paused);
      const writing = bar && !bar.querySelector(".why").hidden;
      if (now.version && now.version !== version && !busy && !playing && !writing) return location.reload();
    } catch {}
    setTimeout(poll, 5000);
  }
  setTimeout(poll, 2000);
})();
`;

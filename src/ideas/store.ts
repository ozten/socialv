// Ideas on disk: `runs/<run>/ideas/<id>/`. See src/schemas/idea.ts.

import { readdir } from "node:fs/promises";
import path from "node:path";
import { runDir, type Config } from "../config.ts";
import { Idea, IDEA_ID, IdeaVersion, Panel, PHASES, type IdeaDecision, type Phase } from "../schemas/idea.ts";
import { readIfExists, sha256, writeAtomic } from "../step/files.ts";

export const ideasDir = (config: Config, run: string) => path.join(runDir(config, run), "ideas");
export const ideaDir = (config: Config, run: string, id: string) => path.join(ideasDir(config, run), id);
export const versionName = (at: { phase: string; round: number }) => `${at.phase}-r${at.round}`;

export interface LoadedIdea {
  idea: Idea;
  /** The version of the current phase and round, or null while agents work on it. */
  version: IdeaVersion | null;
  panel: Panel | null;
  /** The panel judged another text than the one shown. */
  panelStale: boolean;
  /** Set when a file cannot be used. The idea is then shown, and cannot be decided. */
  problem: string | null;
}

function parse<T>(schema: { parse(value: unknown): T }, name: string, text: string): T {
  try {
    return schema.parse(JSON.parse(text));
  } catch (error) {
    throw new Error(`${name} cannot be used: ${(error as Error).message}`);
  }
}

export async function loadIdea(config: Config, run: string, id: string): Promise<LoadedIdea> {
  const dir = ideaDir(config, run, id);
  const text = await readIfExists(path.join(dir, "idea.json"));
  if (text === null) throw new Error(`there is no idea ${id} in run ${run}`);
  const idea = parse(Idea, `${id}/idea.json`, text);
  if (idea.id !== id) throw new Error(`${id}/idea.json names itself ${idea.id}`);
  return loadVersion(config, run, idea, idea);
}

/** An idea with the version of one phase and round. */
async function loadVersion(config: Config, run: string, idea: Idea, at: { phase: string; round: number }): Promise<LoadedIdea> {
  const { id } = idea;
  const dir = ideaDir(config, run, id);
  const out: LoadedIdea = { idea, version: null, panel: null, panelStale: false, problem: null };
  const name = versionName(at);
  try {
    const raw = await readIfExists(path.join(dir, `${name}.json`));
    if (raw === null) return out;
    out.version = parse(IdeaVersion, `${id}/${name}.json`, raw);
    const panel = await readIfExists(path.join(dir, `${name}.panel.json`));
    if (panel !== null) {
      out.panel = parse(Panel, `${id}/${name}.panel.json`, panel);
      out.panelStale = out.panel.version_sha256 !== sha256(raw);
    }
  } catch (error) {
    out.problem = (error as Error).message;
  }
  return out;
}

/** The version the owner greenlit in a phase, or null when the idea has not passed it. */
export async function loadGreenlit(config: Config, run: string, idea: Idea, phase: Phase): Promise<LoadedIdea | null> {
  const decision = idea.decisions.findLast((d) => d.phase === phase && d.kind === "greenlight");
  return decision ? loadVersion(config, run, idea, decision) : null;
}

/** Every idea of a run, by id, and the folders that do not hold a usable one. */
export async function loadIdeas(config: Config, run: string): Promise<{ ideas: LoadedIdea[]; problems: string[] }> {
  const entries = await readdir(ideasDir(config, run), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const ideas: LoadedIdea[] = [];
  const problems: string[] = [];
  for (const entry of entries.filter((e) => e.isDirectory() && IDEA_ID.test(e.name)).sort((a, b) => a.name.localeCompare(b.name))) {
    try {
      ideas.push(await loadIdea(config, run, entry.name));
    } catch (error) {
      problems.push((error as Error).message);
    }
  }
  return { ideas, problems };
}

export async function saveIdea(config: Config, run: string, idea: Idea): Promise<void> {
  await writeAtomic(path.join(ideaDir(config, run, idea.id), "idea.json"), `${JSON.stringify(Idea.parse(idea), null, 2)}\n`);
}

/** The idea after a decision about its current phase and round. */
export function decided(idea: Idea, decision: IdeaDecision): Idea {
  const next: Idea = { ...idea, decisions: [...idea.decisions, decision] };
  if (decision.kind === "archive") return { ...next, status: "archived" };
  if (decision.kind === "again") return { ...next, round: idea.round + 1 };
  const phase = PHASES[PHASES.indexOf(idea.phase) + 1];
  return phase ? { ...next, phase, round: 1 } : { ...next, status: "ready" };
}

/** The version the owner saw before the current one, or null. */
export async function lastSeen(config: Config, run: string, idea: Idea): Promise<{ name: string; version: IdeaVersion } | null> {
  const before = idea.decisions.at(-1);
  if (!before) return null;
  const name = versionName(before);
  const raw = await readIfExists(path.join(ideaDir(config, run, idea.id), `${name}.json`));
  return raw === null ? null : { name, version: parse(IdeaVersion, `${idea.id}/${name}.json`, raw) };
}

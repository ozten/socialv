// Writes the next version of an idea once a decision asks for it: two drafts compete, then two
// rewrites must beat the winner before the panel of critics. It ends at a finished draft,
// `drafts-<phase>-r<round>/best.json`, which the client does not see: somebody makes the
// pictures and writes `<phase>-r<round>.json` from it, which is what reaches them.
//
// Each step is kept in a file, so one that was stopped or ran out of money goes on from there.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { runDir, type Config } from "../config.ts";
import { Panel, type Idea, type IdeaVersion, type PanelResult, type Phase, type Seat } from "../schemas/idea.ts";
import { readIfExists, writeAtomic } from "../step/files.ts";
import { SpendLimitError } from "./gemini.ts";
import { callers, runPanel, SEATS, type Caller } from "./panel.ts";
import { ideaDir, lastSeen, loadIdeas, versionName } from "./store.ts";

const Draft = z.object({
  logline: z.string().min(1).max(300),
  changed: z.string().max(400),
  text: z.string().min(1),
  beats: z.array(z.object({ name: z.string().min(1), see: z.string().min(1), hear: z.string().default("") })).min(4).max(12),
  one_image: z.string(),
});
export type Draft = z.infer<typeof Draft>;

const CLAUDE: Seat = { id: "writer", provider: "claude", model: "opus", temperature: null, lens: "writer" };
const GEMINI: Seat = { id: "writer", provider: "gemini", model: "gemini-4-neon", temperature: 1.2, lens: "writer" };

/** What each phase must find. A file `direction-<phase>.txt` in the idea's folder replaces it. */
const JOBS: Record<Phase, string> = {
  pitch:
    "This phase is the PITCH: the idea itself, in a form that makes someone want to see it. It needs one person, one want, one surprise, and an opening second that stops a thumb with the sound off. Do not work on scenery or camera yet.",
  story:
    "This phase is WHY WE CARE. Find the person inside the idea: what she wants today, what she is avoiding or does not admit, what it costs her, and the moment she changes. It must be shown by what she does with objects, never stated as a feeling, and a stranger must get it with the sound low. The opening seconds must already hold the want. Cleaning with the product must be what causes the turn, not a pause in the story. No dead relatives, no borrowed grief, no speech about memories. One line of dialogue that could be repeated to a friend is worth more than five. Do not work on landscape or camera tricks yet.",
  place:
    "This phase is PLACE. The story is approved: do not change who she is, what she wants, the order of events or the last line. Work out what only this place offers, as the brief describes it. Ask what would be lost if this were shot in a suburban back yard, and make that the answer. Let the place do work in the story: show, without words, why today is the day. Give each beat a time of day that runs forward and can be believed, and say where the people and the main objects are, so the clips will match. Choose two or three details of the place and use them well; leave the rest out. No storms or rain effects, no wildlife gags, no drone tour of scenery. Do not design camera tricks yet.",
  visual:
    "This phase is VISUAL. The story and the place are approved: do not change them. Find the ONE visual idea that carries the whole video, so that someone could describe it to a friend in a sentence, and let every shot serve it. It may be a way of framing, a rule about where the camera is allowed to be, a repeated picture that changes, or a use of light. State it plainly in the text as a rule, then give every beat its shot by that rule: how far away, from where, what is in front and behind, what the light does. Used before, so find something different: the camera stands where a buyer would and never moves; the camera is set at seated eye height and never tilts up; the camera always faces the same building with one object locked in the centre. The first frame must be funny or strange enough to stop a thumb in one second with the sound off. Avoid pictures seen a thousand times: drone rises, slow-motion spray, sun flares, spinning around her, a split before-and-after. Prefer two or three kinds of shot used again and again to a new one for every beat.",
  storyboard:
    "This phase is the STORYBOARD. The story, the place and the visual idea are approved: do not change them. Turn them into the exact shots, in order, each with its length in seconds. Every beat is one clip that grows from one still picture and lasts 1 to 8 seconds, with a camera that holds still or makes one slow simple move, few moving objects and little fine hand work. Say what the first picture of each clip shows, what moves, and the exact spoken words and captions. The product must be used as its label directs. Remove shots before adding any.",
};

const JSON_SHAPE =
  '{"logline":"under 280 characters","changed":"what is different since they last saw it, for the client, under 380 characters, plain words","text":"the whole idea, 130 to 200 words","beats":[{"name":"short name, seconds","see":"what we see, concrete","hear":"sounds and exact spoken words"}],"one_image":"the one picture that carries this phase\'s work, for a photographer, 40 to 80 words"}';

const show = (v: Pick<IdeaVersion, "logline" | "text" | "beats">) =>
  [v.logline, "", v.text, ...v.beats.map((b, i) => `${i + 1}. ${b.name}. See: ${b.see}${b.hear ? ` Hear: ${b.hear}` : ""}`)].join("\n");

const remarks = (results: PanelResult[]) =>
  results.flatMap(({ seat, critique: c }) => (c ? [`- ${seat.id}: protect: ${c.best} Doubt: ${c.doubt} Try: ${c.change}`] : [])).join("\n") || "None.";

export function writingPrompt(o: { idea: Idea; brief: string; job: string; current: Pick<IdeaVersion, "logline" | "text" | "beats">; said: PanelResult[] }): string {
  const { idea } = o;
  const again = idea.round > 1;
  const notes = idea.decisions.filter((d) => d.note).map((d) => `- About the ${d.phase}, round ${d.round}: ${d.note}`);
  return `You develop ideas for short vertical videos. ${
    again ? "The client saw this phase of the idea below and asked for another round" : "The client approved the idea below"
  }: keep what makes it itself. ${o.job}

${
  notes.length
    ? `The client's own notes outrank everyone else's.${again ? " This round exists to answer the last of them." : ""}
<client>
${notes.join("\n")}
</client>

`
    : ""
}The critics' notes are advice from people who disagree. Take what makes the idea deeper, ignore what makes it safer or busier. Prefer removing to adding. The whole video must play in 35 seconds or less, end card included. Never show or claim anything about the product that the brief does not allow.

<brief>
${o.brief}
</brief>

<idea>
${show(o.current)}
</idea>

<critics>
${remarks(o.said)}
</critics>

Answer with only JSON:
${JSON_SHAPE}
Use 5 to 8 beats.`;
}

export const draftsDir = (config: Config, run: string, idea: Idea) => path.join(ideaDir(config, run, idea.id), `drafts-${versionName(idea)}`);

const asVersion = ({ logline, text, beats }: Draft): IdeaVersion => ({ v: 1, logline, text, beats, dropped: [] });

/** A draft wins only when more than half of those who compared preferred it. */
const wins = (panel: PanelResult[]) => {
  const compared = panel.filter((r) => r.prefers_new !== null);
  return compared.filter((r) => r.prefers_new).length * 2 > compared.length;
};

/** Runs the loop for an idea's current phase and round, and returns the winner. */
export async function develop(
  config: Config,
  run: string,
  idea: Idea,
  call: Caller = callers(config, `${run}/${idea.id} ${versionName(idea)} writing`),
): Promise<Draft> {
  const folder = ideaDir(config, run, idea.id);
  const dir = draftsDir(config, run, idea);
  const brief = await readFile(path.join(runDir(config, run), "brief.md"), "utf8");
  const seen = await lastSeen(config, run, idea);
  if (!seen) throw new Error(`idea ${idea.id} has no earlier version to write from`);
  const job = (await readIfExists(path.join(folder, `direction-${idea.phase}.txt`))) ?? JOBS[idea.phase];
  const oldPanel = await readIfExists(path.join(folder, `${seen.name}.panel.json`));
  const first = oldPanel === null ? [] : Panel.parse(JSON.parse(oldPanel)).results;

  const kept = async <T>(name: string, make: () => Promise<T>): Promise<T> => {
    const there = await readIfExists(path.join(dir, name));
    if (there !== null) return JSON.parse(there) as T;
    const value = await make();
    await writeAtomic(path.join(dir, name), `${JSON.stringify(value, null, 1)}\n`);
    return value;
  };
  const write = async (seat: Seat, current: Pick<IdeaVersion, "logline" | "text" | "beats">, said: PanelResult[]): Promise<Draft> => {
    const prompt = writingPrompt({ idea, brief, job, current, said });
    for (let attempt = 1; ; attempt++) {
      try {
        const { text } = await call(seat, { prompt, images: [] });
        return Draft.parse(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
      } catch (error) {
        if (error instanceof SpendLimitError || attempt === 2) throw error;
      }
    }
  };
  const judge = async (now: Draft, before: Draft): Promise<PanelResult[]> => {
    // The panel turns a critic's failure into an empty seat. Having no money must stop the loop instead.
    const refused: SpendLimitError[] = [];
    const watched: Caller = async (seat, asked) => {
      try {
        return await call(seat, asked);
      } catch (error) {
        if (error instanceof SpendLimitError) refused.push(error);
        throw error;
      }
    };
    const results = await runPanel({ seats: SEATS, brief, phase: idea.phase, now: asVersion(now), before: asVersion(before), images: [], call: watched });
    if (refused[0]) throw refused[0];
    const compared = results.filter((r) => r.prefers_new !== null).length;
    if (compared < 3) throw new Error(`only ${compared} of ${results.length} critics compared the drafts: ${results.find((r) => r.error)?.error ?? "no reason given"}`);
    return results;
  };

  // Both are waited for, so what one of them paid for is kept when the other fails.
  const [claude, gemini] = await Promise.allSettled([
    kept("d1-claude.json", () => write(CLAUDE, seen.version, first)),
    kept("d1-gemini.json", () => write(GEMINI, seen.version, first)),
  ]);
  if (claude.status === "rejected") throw claude.reason;
  if (gemini.status === "rejected") throw gemini.reason;
  const ofGemini = await kept("d1-gemini.panel.json", () => judge(gemini.value, claude.value));
  let best = claude.value;
  let from = CLAUDE;
  let said: PanelResult[];
  if (wins(ofGemini)) {
    [best, from, said] = [gemini.value, GEMINI, ofGemini];
  } else {
    // The remarks must be about the winner.
    said = await kept("d1-claude.panel.json", () => judge(claude.value, gemini.value));
  }
  // The other model rewrites first, then the winner's own.
  const other = from === CLAUDE ? GEMINI : CLAUDE;
  for (const [n, seat] of [[2, other], [3, from]] as const) {
    const next = await kept(`d${n}.json`, () => write(seat, best, said));
    const panel = await kept(`d${n}.panel.json`, () => judge(next, best));
    if (wins(panel)) [best, said] = [next, panel];
  }
  return kept("best.json", async () => best);
}

/** Whether the writing for the current phase and round is finished. */
export const drafted = async (config: Config, run: string, idea: Idea) =>
  (await readIfExists(path.join(draftsDir(config, run, idea), "best.json"))) !== null;

/** Active ideas that a decision has sent on, with neither a version nor a finished draft yet. */
export async function toWrite(config: Config, run: string): Promise<Idea[]> {
  const out: Idea[] = [];
  for (const { idea, version, problem } of (await loadIdeas(config, run)).ideas) {
    if (idea.status !== "active" || version || problem || idea.decisions.length === 0) continue;
    if (!(await drafted(config, run, idea))) out.push(idea);
  }
  return out;
}

export interface WriterOptions {
  signal: AbortSignal;
  log(line: string): void;
  /** Sends one short line to the owner's phone. */
  tell(text: string): Promise<void>;
  call?: Caller;
  pollMs?: number;
}

const ATTEMPTS = 3;

/** Writes whatever decisions ask for, one idea at a time, until `signal` aborts. */
export async function runWriter(config: Config, run: string, { signal, log, tell, call, pollMs = 15_000 }: WriterOptions): Promise<void> {
  const failures = new Map<string, number>();
  let waiting = "";
  log(`writing for ${run} when a decision asks for it`);
  while (!signal.aborted) {
    try {
      for (const idea of await toWrite(config, run)) {
        if (signal.aborted) return;
        const key = `${idea.id} ${versionName(idea)}`;
        const failed = failures.get(key) ?? 0;
        if (failed >= ATTEMPTS) continue;
        if (!waiting) log(`writing ${key}`);
        try {
          await develop(config, run, idea, call);
          waiting = "";
          log(`draft ready: ${key}; it needs pictures, and a look before the client sees it`);
          await tell(`Draft ready: ${idea.title} (${idea.phase})`).catch((error: Error) => log(`problem: Telegram: ${error.message}`));
        } catch (error) {
          if (error instanceof SpendLimitError) {
            if (!waiting) log(`waiting: ${error.message}`);
            waiting = error.message;
            break;
          }
          failures.set(key, failed + 1);
          log(`problem: ${key}, attempt ${failed + 1} of ${ATTEMPTS}: ${(error as Error).message}${failed + 1 === ATTEMPTS ? "; given up until this is restarted" : ""}`);
        }
      }
    } catch (error) {
      log(`problem: ${(error as Error).message}; trying again`);
    }
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, pollMs);
      signal.addEventListener("abort", done, { once: true });
      if (signal.aborted) done();
    });
  }
}

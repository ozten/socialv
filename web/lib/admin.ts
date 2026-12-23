// What the owner sees on /admin: what was greenlit or approved, by whom, and what comes next.
// Nothing here touches the network.

import { REASONS, standing, type Decision, type Settled } from "./decisions.ts";
import { ideaStanding, PHASE_NAMES, type IdeaCard, type IdeaDecisionFile, type IdeaIndex, type Phase } from "./ideas.ts";

/** Every decision made on the site, with what became of it. */
export interface Everything {
  ideas: { decision: IdeaDecisionFile; settled: Settled | null }[];
  videos: { decision: Decision; settled: Settled | null }[];
}

export interface GreenlitIdea {
  client: string;
  href: string;
  title: string;
  group: "make" | "moving" | "made";
  next: string;
  /** The owner has to do something before it goes on. */
  yours: boolean;
  /** First phase first. No time or name when it is not known. */
  steps: { phase: Phase; at?: string; by?: string }[];
  picture?: string;
}

export interface Answer {
  client: string;
  title: string;
  href: string;
  at: string;
  by: string;
  what: string;
  note: string;
}

const who = (d: { role: "client" | "owner"; name?: string }) => (d.role === "owner" ? "You" : (d.name ?? "Client"));
const videoTitle = (key: string) => key.split("/").at(-1)!.replace(/\.[^.]+$/, "");
const ideaHref = (i: { client: string; run: string }, id: string) => `/ideas/${i.client}/${i.run}/${id}`;

function nextFor(card: IdeaCard, justGreenlit: boolean): Pick<GreenlitIdea, "group" | "next" | "yours"> {
  const phase = PHASE_NAMES[card.phase].toLowerCase();
  if (card.state === "making") return { group: "make", next: "Storyboard greenlit. The video can be made.", yours: true };
  if (card.state === "made") return { group: "made", next: "The video is finished.", yours: false };
  if (justGreenlit) return { group: "moving", next: "Just greenlit. Your Mac picks it up within a few minutes, if it is on.", yours: false };
  if (card.state === "waiting") return { group: "moving", next: `The client is deciding: ${phase}`, yours: false };
  if (card.draft) return { group: "moving", next: `A draft is written: ${phase}. It needs pictures and your look.`, yours: true };
  return { group: "moving", next: `To be written: ${phase}`, yours: false };
}

/** Ideas with at least one greenlight that are not archived, the latest greenlight first. */
export function greenlitIdeas(runs: IdeaIndex[], all: Everything["ideas"]): GreenlitIdea[] {
  const out: (GreenlitIdea & { latest: string })[] = [];
  for (const { client, run, ideas } of runs) {
    for (const card of ideas) {
      if (card.state === "archived") continue;
      const made = all.filter(({ decision: d }) => d.client === client && d.run === run && d.idea === card.id);
      const by = (phase: Phase, round: number) =>
        made.findLast(({ decision: d, settled }) => d.kind === "greenlight" && d.phase === phase && d.round === round && settled?.state !== "undone")?.decision;
      const steps: GreenlitIdea["steps"] = (card.greenlit ?? card.past).map((g) => {
        const d = by(g.phase, g.round);
        return { phase: g.phase, ...("at" in g ? { at: g.at } : {}), ...(d ? { at: d.at, by: who(d) } : {}) };
      });
      const v = card.state === "waiting" ? card.version : null;
      const now = v && ideaStanding(made.filter(({ decision: d }) => d.phase === v.phase && d.round === v.round).map((m) => ({ decision: m.decision, state: m.settled?.state ?? null })), v.sha);
      const fresh = now?.decision.kind === "greenlight" ? now.decision : null;
      if (fresh) steps.push({ phase: fresh.phase, at: fresh.at, by: who(fresh) });
      if (steps.length === 0) continue;
      const shown = card.version ?? card.past.at(-1);
      out.push({
        client,
        href: ideaHref({ client, run }, card.id),
        title: card.title,
        ...nextFor(card, fresh !== null),
        steps,
        picture: shown?.picture ?? shown?.beats.find((b) => b.picture)?.picture,
        latest: steps.map((s) => s.at ?? "").sort().at(-1)!,
      });
    }
  }
  return out.sort((a, b) => b.latest.localeCompare(a.latest)).map(({ latest: _, ...idea }) => idea);
}

/** Where each video cut stands: the ones approved, and the ones to fix. */
function videoAnswers(all: Everything["videos"]): Decision[] {
  const cuts = new Map<string, Everything["videos"]>();
  for (const v of all) {
    const cut = `${v.decision.video} ${v.decision.etag}`;
    cuts.set(cut, [...(cuts.get(cut) ?? []), v]);
  }
  return [...cuts.values()].flatMap((c) => standing(c)?.decision ?? []);
}

const newest = (a: Answer, b: Answer) => b.at.localeCompare(a.at);
const clientOf = (video: string) => video.split("/")[0]!;

export function approvedVideos(all: Everything["videos"]): Answer[] {
  return videoAnswers(all)
    .filter((d) => d.kind === "approve")
    .map((d) => ({ client: clientOf(d.video), title: videoTitle(d.video), href: "/videos", at: d.at, by: who(d), what: "Approved", note: "" }))
    .sort(newest);
}

/** Everything that was not a yes: another round, archived, or a fix. */
export function changesAsked(runs: IdeaIndex[], { ideas, videos }: Everything): Answer[] {
  const titleOf = (d: IdeaDecisionFile) => runs.find((r) => r.client === d.client && r.run === d.run)?.ideas.find((i) => i.id === d.idea)?.title ?? d.idea;
  return [
    ...ideas
      .filter(({ decision: d, settled }) => d.kind !== "greenlight" && settled?.state !== "undone")
      .map(({ decision: d }) => ({
        client: d.client,
        title: titleOf(d),
        href: ideaHref(d, d.idea),
        at: d.at,
        by: who(d),
        what: `${d.kind === "again" ? "Another round" : "Archived"}: ${PHASE_NAMES[d.phase].toLowerCase()}`,
        note: d.note,
      })),
    ...videoAnswers(videos).flatMap((d) =>
      d.kind === "fix" ? [{ client: clientOf(d.video), title: videoTitle(d.video), href: "/videos", at: d.at, by: who(d), what: `Fix the video: ${REASONS[d.reason].label.toLowerCase()}`, note: d.note }] : [],
    ),
  ].sort(newest);
}

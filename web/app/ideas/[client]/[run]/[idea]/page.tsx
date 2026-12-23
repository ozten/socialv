import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isClient } from "../../../../../lib/access.ts";
import { canSeeClient, PHASE_NAMES, PHASES, type State, type Version } from "../../../../../lib/ideas.ts";
import { decisions } from "../../../../../lib/media.ts";
import { currentAccess } from "../../../../../lib/session.ts";
import { SiteHeader } from "../../../../header.tsx";
import { Decide } from "../../../decide.tsx";
import { asset, subjectOf } from "../../../shared.ts";

export const metadata: Metadata = { title: "Idea · VibeDirector" };
export const dynamic = "force-dynamic";

const STATUS: Record<Exclude<State, "waiting">, string> = {
  working: "We’re working on the next version.",
  making: "The storyboard is greenlit, and the video is being made.",
  made: "The video is finished. You will find it under Videos or Archive.",
  archived: "This idea is archived.",
};

export default async function Idea({ params }: { params: Promise<{ client: string; run: string; idea: string }> }) {
  const access = await currentAccess();
  if (access === null) redirect("/sign-in");
  const { client, run, idea: id } = await params;
  if (!canSeeClient(access, client) || !isClient(run)) notFound();
  const store = decisions();
  const idea = (await store.ideaRun(client, run))?.ideas.find((i) => i.id === id);
  if (!idea) notFound();
  const subject = idea.state === "waiting" && idea.version ? subjectOf(client, run, id, idea.version) : null;
  const main = idea.version ?? idea.past.at(-1);
  const earlier = idea.past.filter((v) => v !== main).reverse();
  return (
    <main className="page idea">
      <SiteHeader at="/ideas" />
      <p>
        <Link href="/ideas">All ideas</Link>
      </p>
      <h1>{idea.title}</h1>
      <ol className="steps" aria-label="Steps to a video">
        {PHASES.map((p) => (
          <li key={p} aria-current={p === idea.phase ? "step" : undefined} className={idea.past.some((v) => v.phase === p) ? "done" : undefined}>
            {PHASE_NAMES[p]}
          </li>
        ))}
      </ol>
      {idea.state !== "waiting" && <p className="status">{STATUS[idea.state]}</p>}
      {main && <Shown v={main} title={idea.title} />}
      {subject && <Decide key={subject.sha} subject={subject} standing={await store.ideaStanding(subject)} />}
      {earlier.length > 0 && (
        <section>
          <h2>How it got here</h2>
          {earlier.map((v) => (
            <details key={v.phase}>
              <summary>{PHASE_NAMES[v.phase]}</summary>
              <Shown v={v} title={`${idea.title}, ${PHASE_NAMES[v.phase].toLowerCase()}`} />
            </details>
          ))}
        </section>
      )}
    </main>
  );
}

function Shown({ v, title }: { v: Version; title: string }) {
  return (
    <article>
      {v.video ? (
        <video src={asset(v.video)} poster={v.picture && asset(v.picture)} controls playsInline preload="metadata" aria-label={`${title}, rough cut`} />
      ) : (
        v.picture && <img src={asset(v.picture)} alt={title} />
      )}
      <p className="logline">{v.logline}</p>
      {v.changed && (
        <p>
          <strong>What’s new:</strong> {v.changed}
        </p>
      )}
      <details>
        <summary>Read the whole idea</summary>
        {v.text.split(/\n{2,}/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        {v.beats.length > 0 && (
          <ol className="beats">
            {v.beats.map((b, i) => (
              <li key={i}>
                {b.picture && <img src={asset(b.picture)} alt="" loading="lazy" />}
                <div>
                  <strong>{b.name.replace(/^\d+\.\s*/, "")}</strong>
                  <p>{b.see}</p>
                  {b.hear && <p className="quiet">{b.hear}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </details>
    </article>
  );
}

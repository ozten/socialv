import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PHASE_NAMES, PHASES, type IdeaCard, type IdeaIndex, type State } from "../../lib/ideas.ts";
import { decisions } from "../../lib/media.ts";
import { currentAccess } from "../../lib/session.ts";
import { SiteHeader } from "../header.tsx";
import { asset, subjectOf } from "./shared.ts";

export const metadata: Metadata = { title: "Ideas · VibeDirector" };
export const dynamic = "force-dynamic";

type Shown = IdeaCard & Pick<IdeaIndex, "client" | "run"> & { answered: boolean };

const SECTIONS: { title: string; about: string; has: (i: Shown) => boolean }[] = [
  { title: "Waiting for you", about: "Greenlight as many as you like.", has: (i) => i.state === "waiting" && !i.answered },
  { title: "We’re working on it", about: "The next version comes back here for you.", has: (i) => i.state === "working" || (i.state === "waiting" && i.answered) },
  { title: "Being made", about: "The storyboard is greenlit. The video will be under Videos.", has: (i) => i.state === "making" },
  { title: "Made", about: "", has: (i) => i.state === "made" },
  { title: "Archived", about: "", has: (i) => i.state === "archived" },
];

const STATUS: Record<State, (i: Shown) => string> = {
  waiting: (i) => PHASE_NAMES[i.phase],
  working: (i) => `Next: ${PHASE_NAMES[i.phase].toLowerCase()}`,
  making: () => "Storyboard greenlit",
  made: () => "Video finished",
  archived: (i) => `Stopped at: ${PHASE_NAMES[i.phase].toLowerCase()}`,
};

export default async function Ideas() {
  const access = await currentAccess();
  if (access === null) redirect("/sign-in");
  const store = decisions();
  const runs = access === "*" ? await store.ideas(null) : (await Promise.all(access.map((client) => store.ideas(client)))).flat();
  const ideas: Shown[] = await Promise.all(
    runs.flatMap(({ client, run, ideas }) =>
      ideas.map(async (i) => ({
        ...i,
        client,
        run,
        answered: i.state === "waiting" && (await store.ideaStanding(subjectOf(client, run, i.id, i.version!))) !== null,
      })),
    ),
  );
  // Those furthest along come first.
  ideas.sort((a, b) => PHASES.indexOf(b.phase) - PHASES.indexOf(a.phase) || a.title.localeCompare(b.title));
  return (
    <main className="page">
      <SiteHeader at="/ideas" />
      <h1>Ideas</h1>
      {ideas.length === 0 && <p>No ideas here yet.</p>}
      {ideas.length > 0 && !ideas.some(SECTIONS[0]!.has) && <p>Nothing is waiting for you right now.</p>}
      {SECTIONS.map(({ title, about, has }) => {
        const here = ideas.filter(has);
        return (
          here.length > 0 && (
            <section key={title}>
              <h2>{title}</h2>
              {about && <p className="quiet">{about}</p>}
              <ul className="cards">
                {here.map((i) => {
                  const v = i.version ?? i.past.at(-1);
                  const picture = v?.picture ?? v?.beats.find((b) => b.picture)?.picture;
                  return (
                    <li key={`${i.client} ${i.run} ${i.id}`}>
                      <Link href={`/ideas/${i.client}/${i.run}/${i.id}`} prefetch={false}>
                        {picture && <img src={asset(picture)} alt="" loading="lazy" />}
                        <div>
                          <h3>{i.title}</h3>
                          <p className="quiet">
                            {access === "*" && `${i.client} · `}
                            {STATUS[i.state](i)}
                          </p>
                          <p>{v?.logline}</p>
                          {i.state === "waiting" && !i.answered && <span className="button">Please review</span>}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )
        );
      })}
    </main>
  );
}

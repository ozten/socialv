import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { approvedVideos, changesAsked, greenlitIdeas, type Answer, type GreenlitIdea } from "../../lib/admin.ts";
import { PHASE_NAMES } from "../../lib/ideas.ts";
import { decisions } from "../../lib/media.ts";
import { currentAccess } from "../../lib/session.ts";
import { SiteHeader } from "../header.tsx";
import { asset } from "../ideas/shared.ts";

export const metadata: Metadata = { title: "Admin · VibeDirector" };
export const dynamic = "force-dynamic";

const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Los_Angeles" });

const GROUPS: { group: GreenlitIdea["group"]; title: string }[] = [
  { group: "make", title: "Ready to make" },
  { group: "moving", title: "Greenlit and moving on" },
  { group: "made", title: "Made" },
];

/** For people who see every client. To anyone else it does not exist. */
export default async function Admin() {
  const access = await currentAccess();
  if (access === null) redirect("/sign-in");
  if (access !== "*") notFound();
  const store = decisions();
  const [runs, all] = await Promise.all([store.ideas(null), store.everything()]);
  const ideas = greenlitIdeas(runs, all.ideas);
  const videos = approvedVideos(all.videos);
  const changes = changesAsked(runs, all);
  return (
    <main className="page">
      <SiteHeader at="/admin" />
      <h1>Greenlit</h1>
      {ideas.length === 0 && <p>Nothing is greenlit yet.</p>}
      {GROUPS.map(({ group, title }) => {
        const here = ideas.filter((i) => i.group === group);
        return (
          here.length > 0 && (
            <section key={group}>
              <h2>{title}</h2>
              <ul className="log">
                {here.map((i) => (
                  <li key={i.href}>
                    {i.picture && <img src={asset(i.picture)} alt="" loading="lazy" />}
                    <div>
                      <h3>
                        <Link href={i.href} prefetch={false}>
                          {i.title}
                        </Link>
                      </h3>
                      <p className="quiet">{i.client}</p>
                      <p>
                        {i.yours && <strong>For you: </strong>}
                        {i.next}
                      </p>
                      <ul className="quiet">
                        {i.steps.map((s) => (
                          <li key={s.phase}>
                            ✓ {PHASE_NAMES[s.phase]}
                            {s.at && `, ${when.format(new Date(s.at))}`}
                            {s.by && `, ${s.by}`}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
      <Answers title="Approved videos" none="No video is approved yet." list={videos} />
      <Answers title="Changes asked for" none="Nobody has asked for a change on the site yet." list={changes} />
    </main>
  );
}

function Answers({ title, none, list }: { title: string; none: string; list: Answer[] }) {
  return (
    <section>
      <h2>{title}</h2>
      {list.length === 0 && <p className="quiet">{none}</p>}
      <ul className="log">
        {list.map((a) => (
          <li key={`${a.at} ${a.href} ${a.title}`}>
            <div>
              <h3>
                <Link href={a.href} prefetch={false}>
                  {a.title}
                </Link>
              </h3>
              <p>{a.what}</p>
              {a.note && <p>“{a.note}”</p>}
              <p className="quiet">
                {a.by} · {a.client} · {when.format(new Date(a.at))}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

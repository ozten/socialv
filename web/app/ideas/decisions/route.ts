import { newId } from "../../../lib/decisions.ts";
import { canSeeClient, ideaDecisionPrefix, parseIdeaRequest, type IdeaDecisionFile, type IdeaStanding } from "../../../lib/ideas.ts";
import { decisions } from "../../../lib/media.ts";
import { currentPerson } from "../../../lib/session.ts";

interface Answer {
  standing?: IdeaStanding | null;
  problem?: "moved-on" | "started" | "decided";
}
const answer = (body: Answer, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Records or undoes a decision about an idea the signed-in person may see. */
export async function POST(request: Request): Promise<Response> {
  // Another site's page cannot send this type without asking first, and we never allow it.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response("Send JSON", { status: 415 });
  const person = await currentPerson();
  if (person === null) return new Response("Sign in first", { status: 401 });
  const asked = parseIdeaRequest(await request.json().catch(() => null));
  if (!asked) return new Response("Bad request", { status: 400 });
  const { subject } = asked;
  if (!canSeeClient(person.access, subject.client)) return new Response("Not found", { status: 404 });
  const store = decisions();
  const now = await store.ideaStanding(subject);

  if (asked.action === "undo") {
    // Already undone, perhaps in another tab.
    if (now?.decision.id !== asked.id) return answer({ standing: now });
    const settled = await store.settle(`${ideaDecisionPrefix(subject)}${asked.id}.json`, "undone");
    if (settled.state === "started") return answer({ standing: { ...now, started: true }, problem: "started" }, 409);
    return answer({ standing: await store.ideaStanding(subject) });
  }

  if (now) return answer({ standing: now, problem: "decided" }, 409);
  const idea = (await store.ideaRun(subject.client, subject.run))?.ideas.find((i) => i.id === subject.idea);
  if (!idea) return new Response("Not found", { status: 404 });
  const v = idea.version;
  if (idea.state !== "waiting" || v?.phase !== subject.phase || v.round !== subject.round || v.sha !== subject.sha) {
    return answer({ problem: "moved-on" }, 409);
  }
  const at = new Date();
  const decision: IdeaDecisionFile = {
    ...subject,
    id: newId(at),
    kind: asked.kind,
    note: asked.note,
    at: at.toISOString(),
    by: person.id,
    ...(person.name ? { name: person.name } : {}),
    role: person.access === "*" ? "owner" : "client",
  };
  await store.recordIdea(decision);
  return answer({ standing: { decision, started: false } });
}

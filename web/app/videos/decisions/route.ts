import { canSee, parseKey } from "../../../lib/access.ts";
import { decisionKey, newId, parseRequest, type Decision, type Standing } from "../../../lib/decisions.ts";
import { decisions } from "../../../lib/media.ts";
import { currentPerson } from "../../../lib/session.ts";

/** What the page gets back: how the cut stands now, and why when it is not what they asked for. */
interface Answer {
  standing?: Standing | null;
  problem?: "new-cut" | "started" | "decided";
}
const answer = (body: Answer, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Records or undoes a decision about a video the signed-in person may see. */
export async function POST(request: Request): Promise<Response> {
  // Another site's page cannot send this type without asking first, and we never allow it.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response("Send JSON", { status: 415 });
  const person = await currentPerson();
  if (person === null) return new Response("Sign in first", { status: 401 });
  const asked = parseRequest(await request.json().catch(() => null));
  if (!asked) return new Response("Bad request", { status: 400 });
  const { key: video, etag } = asked;
  if (!canSee(person.access, video)) return new Response("Not found", { status: 404 });
  const { client } = parseKey(video)!;
  const store = decisions();

  if (asked.action === "undo") {
    const now = await store.standing(video, client, etag);
    // Already undone, perhaps in another tab.
    if (now?.decision.id !== asked.id) return answer({ standing: now });
    const settled = await store.settle(decisionKey({ video, etag, id: asked.id }), "undone");
    if (settled.state === "started") return answer({ standing: { ...now, started: true }, problem: "started" }, 409);
    return answer({ standing: await store.standing(video, client, etag) });
  }

  const head = await store.head(video);
  if (!head) return new Response("Not found", { status: 404 });
  if (head.etag !== etag) return answer({ problem: "new-cut" }, 409);
  const now = await store.standing(video, client, etag);
  if (now) return answer({ standing: now, problem: "decided" }, 409);
  const at = new Date();
  const decision: Decision = {
    ...asked.verdict,
    id: newId(at),
    video,
    etag,
    at: at.toISOString(),
    by: person.id,
    role: person.access === "*" ? "owner" : "client",
  };
  await store.record(decision);
  return answer({ standing: { decision, started: false } });
}

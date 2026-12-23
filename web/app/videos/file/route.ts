import { canSee, parseKey } from "../../../lib/access.ts";
import { decisions, signedLink } from "../../../lib/media.ts";
import { currentAccess } from "../../../lib/session.ts";

/** Sends the browser to the file in S3, if the signed-in person may see it. */
export async function GET(request: Request): Promise<Response> {
  const access = await currentAccess();
  if (access === null) return new Response("Sign in first", { status: 401 });
  const params = new URL(request.url).searchParams;
  const key = params.get("key") ?? "";
  if (!canSee(access, key)) return new Response("Not found", { status: 404 });
  const how = params.get("how") === "watch" ? "watch" : "download";
  // A client's download moves the cut to the archive; one by someone who sees every client does not.
  // Trouble with that must not stop the download.
  if (how === "download" && access !== "*") {
    try {
      const head = await decisions().head(key);
      if (head) await decisions().archive(parseKey(key)!.client, head.etag);
    } catch (error) {
      console.error("not archived", error);
    }
  }
  return new Response(null, {
    status: 302,
    headers: { Location: await signedLink(key, how), "Cache-Control": "private, no-store" },
  });
}

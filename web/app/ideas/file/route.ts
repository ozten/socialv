import { canSeeAsset } from "../../../lib/ideas.ts";
import { assetLink } from "../../../lib/media.ts";
import { currentAccess } from "../../../lib/session.ts";

/** Sends the browser to an idea's picture or rough cut in S3, if the signed-in person may see it. */
export async function GET(request: Request): Promise<Response> {
  const access = await currentAccess();
  if (access === null) return new Response("Sign in first", { status: 401 });
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!canSeeAsset(access, key)) return new Response("Not found", { status: 404 });
  // A minute less than half the link's life, so that a kept redirect always works.
  return new Response(null, { status: 302, headers: { Location: await assetLink(key), "Cache-Control": "private, max-age=360" } });
}

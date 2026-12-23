import { describe, expect, it } from "vitest";
import { parseKey } from "../../web/lib/access.ts";
import { newId, parseDecisionKey } from "../../web/lib/decisions.ts";
import { canSeeAsset, ideaDecisionPrefix, ideaStanding, indexKey, isIndexKey, parseIdeaRequest, type IdeaDecisionFile } from "../../web/lib/ideas.ts";

const sha = "a".repeat(64);
const subject = { client: "saturday-wash", run: "patio-01", idea: "the-long-carry", phase: "visual" as const, round: 1, sha };
const asset = "_ideas/saturday-wash/patio-01/the-long-carry/0123456789abcdef.jpg";

describe("ideas on the site", () => {
  it("shows a client only their own pictures, and only pictures", () => {
    expect(canSeeAsset(["saturday-wash"], asset)).toBe(true);
    expect(canSeeAsset("*", asset)).toBe(true);
    for (const key of [indexKey("saturday-wash", "patio-01"), asset.replace("saturday-wash", "other"), asset.replace("patio-01", ".."), "saturday-wash/a.mp4", ""]) {
      expect(canSeeAsset(["saturday-wash"], key), key).toBe(false);
    }
  });

  it("keeps ideas and their decisions apart from videos", () => {
    const decision = `${ideaDecisionPrefix(subject)}${newId()}.json`;
    expect(parseDecisionKey(decision)).toBeNull();
    for (const key of [decision, asset, indexKey("saturday-wash", "patio-01")]) expect(parseKey(key), key).toBeNull();
    expect(isIndexKey(indexKey("saturday-wash", "patio-01"))).toBe(true);
    expect(isIndexKey(asset)).toBe(false);
  });

  it("reads a request only when every part is right", () => {
    const ok = { action: "decide", ...subject, kind: "again", note: " more coffee " };
    expect(parseIdeaRequest(ok)).toEqual({ action: "decide", subject, kind: "again", note: "more coffee" });
    expect(parseIdeaRequest({ ...ok, kind: "archive", note: undefined })).toMatchObject({ kind: "archive", note: "" });
    for (const bad of [null, { ...ok, note: " " }, { ...ok, run: "../x" }, { ...ok, client: "_ideas" }, { ...ok, phase: "render" }, { ...ok, round: 0 }, { ...ok, sha: "x" }, { ...ok, kind: "approve" }, { ...ok, action: "undo", id: "../x" }]) {
      expect(parseIdeaRequest(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("counts the latest decision on this exact version", () => {
    const d = (id: string, over: object = {}) => ({ ...subject, id, kind: "greenlight", note: "", at: "", by: "u", role: "client", ...over }) as IdeaDecisionFile;
    expect(ideaStanding([{ decision: d("1"), state: null }, { decision: d("2"), state: "undone" }], sha)?.decision.id).toBe("1");
    expect(ideaStanding([{ decision: d("1", { sha: "b".repeat(64) }), state: null }], sha)).toBeNull();
  });
});

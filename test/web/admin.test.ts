import { describe, expect, it } from "vitest";
import { approvedVideos, changesAsked, greenlitIdeas, type Everything } from "../../web/lib/admin.ts";
import type { Decision } from "../../web/lib/decisions.ts";
import type { IdeaCard, IdeaDecisionFile, IdeaIndex, Version } from "../../web/lib/ideas.ts";

const sha = "a".repeat(64);
const version = (phase: Version["phase"], round = 1): Version => ({ phase, round, sha, logline: "", text: "", beats: [] });
const card = (id: string, over: Partial<IdeaCard>): IdeaCard => ({ id, title: id.toUpperCase(), state: "working", phase: "story", round: 1, version: null, past: [], ...over });
const runs = (...ideas: IdeaCard[]): IdeaIndex[] => [{ v: 1, client: "shop", run: "patio", ideas }];
const said = (idea: string, over: Partial<IdeaDecisionFile> = {}, state?: "undone" | "started"): Everything["ideas"][number] => ({
  decision: { client: "shop", run: "patio", idea, phase: "pitch", round: 1, sha, id: "1", kind: "greenlight", note: "", at: "2026-12-23T10:00:00Z", by: "u", name: "Tim", role: "client", ...over },
  settled: state ? { state, at: "" } : null,
});
const pitch = { greenlit: [{ phase: "pitch" as const, round: 1, at: "2026-12-20T10:00:00Z" }], past: [version("pitch")] };

describe("the owner's list of what is greenlit", () => {
  it("says who greenlit what, and what comes next", () => {
    const all = greenlitIdeas(
      runs(
        card("early", pitch),
        card("drafted", { ...pitch, draft: true }),
        card("ready", { ...pitch, state: "making", phase: "storyboard" }),
        card("never", { state: "waiting", phase: "pitch", version: version("pitch") }),
        card("gone", { ...pitch, state: "archived" }),
      ),
      [said("drafted", {}, "started")],
    );
    expect(all.map((i) => [i.title, i.group, i.yours])).toEqual([["DRAFTED", "moving", true], ["EARLY", "moving", false], ["READY", "make", true]]);
    expect(all[0]!.steps).toEqual([{ phase: "pitch", at: "2026-12-23T10:00:00Z", by: "Tim" }]);
    expect(all[1]!.steps).toEqual([{ phase: "pitch", at: "2026-12-20T10:00:00Z" }]);
  });

  it("shows a greenlight before the Mac has seen it, unless it was undone or was for another text", () => {
    const waiting = runs(card("fog", { state: "waiting", phase: "pitch", version: version("pitch") }));
    expect(greenlitIdeas(waiting, [said("fog")])).toMatchObject([{ next: expect.stringContaining("Just greenlit"), steps: [{ by: "Tim" }] }]);
    expect(greenlitIdeas(waiting, [said("fog", {}, "undone")])).toEqual([]);
    expect(greenlitIdeas(waiting, [said("fog", { sha: "b".repeat(64) })])).toEqual([]);
    expect(greenlitIdeas(waiting, [said("fog"), said("fog", { id: "2", kind: "again", note: "more" })])).toEqual([]);
  });

  it("keeps approved videos apart from changes asked for", () => {
    const video = (name: string, over: object, state?: "undone") => ({
      decision: { id: "1", video: `shop/${name}.mp4`, etag: "e", at: "2026-12-23T09:00:00Z", by: "u", role: "client", kind: "approve", ...over } as Decision,
      settled: state ? { state, at: "" } : null,
    });
    const videos = [video("Good", {}), video("Undone", {}, "undone"), video("Bad", { kind: "fix", reason: "wrong-info", note: "It is $5" }), video("Changed", {}), video("Changed", { id: "2", kind: "fix", reason: "too-salesy", note: "" })];
    expect(approvedVideos(videos).map((v) => v.title)).toEqual(["Good"]);
    const changes = changesAsked(runs(card("fog", {})), { ideas: [said("fog", { kind: "again", note: "more coffee" }), said("fog")], videos });
    expect(changes.map((c) => [c.title, c.what, c.note])).toEqual([
      ["FOG", "Another round: pitch", "more coffee"],
      ["Bad", "Fix the video: wrong info", "It is $5"],
      ["Changed", "Fix the video: too salesy", ""],
    ]);
  });
});

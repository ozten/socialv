import { describe, expect, it } from "vitest";
import { canSee, parseKey } from "../../web/lib/access.ts";
import { archivedKey, decisionKey, newId, parseDecisionKey, parseRequest, settledKey, standing, type Decision } from "../../web/lib/decisions.ts";

const etag = "c65af817c5bdcee877b6a855adcf20da-4";
const video = "saturday-wash/Tire Ad.mp4";
const make = (second: number): Decision => {
  const at = new Date(Date.UTC(2026, 11, 23, 0, 0, second));
  return { id: newId(at), video, etag, at: at.toISOString(), by: "user_1", role: "client", kind: "approve" };
};

describe("decisions", () => {
  it("are kept where nothing takes them for a video", () => {
    const key = decisionKey(make(1));
    expect(parseDecisionKey(key)).toMatchObject({ client: "saturday-wash", etag });
    expect(parseDecisionKey(settledKey(key))).toBeNull();
    expect(parseDecisionKey(archivedKey("saturday-wash", etag))).toBeNull();
    for (const k of [key, settledKey(key), archivedKey("saturday-wash", etag)]) {
      expect(parseKey(k)).toBeNull();
      expect(canSee("*", k)).toBe(false);
    }
  });

  it("count from the latest that was not undone", () => {
    const [a, b] = [make(1), make(2)];
    const at = "2026-12-23T01:00:00Z";
    expect(standing([])).toBeNull();
    expect(standing([{ decision: b, settled: null }, { decision: a, settled: null }])?.decision).toBe(b);
    expect(standing([{ decision: a, settled: { state: "started", at } }, { decision: b, settled: { state: "undone", at } }])).toEqual({ decision: a, started: true });
    expect(standing([{ decision: a, settled: { state: "undone", at } }])).toBeNull();
  });

  it("are read from a request only when every part is right", () => {
    const ok = { action: "decide", key: video, etag, kind: "fix", reason: "wrong-info", note: "  We close at 5 " };
    expect(parseRequest(ok)).toEqual({ action: "decide", key: video, etag, verdict: { kind: "fix", reason: "wrong-info", note: "We close at 5" } });
    const undo = { action: "undo", key: video, etag, id: make(1).id };
    expect(parseRequest(undo)).toEqual(undo);
    for (const bad of [
      null,
      "x",
      { ...ok, key: "_decisions/x.json" },
      { ...ok, etag: "../../x" },
      { ...ok, reason: "toString" },
      { ...ok, note: "x".repeat(501) },
      { ...ok, note: 5 },
      { ...ok, kind: "reject" },
      { ...undo, id: "../../other/x" },
      { ...undo, action: "started" },
    ]) {
      expect(parseRequest(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

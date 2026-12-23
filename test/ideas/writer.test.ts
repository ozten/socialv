// The writing loop and Gemini's daily limit, with pretend models and no board.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Config } from "../../src/config.ts";
import { askGemini, dayOf, readSpending, SpendLimitError, spentOn, type GeminiCall } from "../../src/ideas/gemini.ts";
import { critique, type Caller } from "../../src/ideas/panel.ts";
import { loadIdeas } from "../../src/ideas/store.ts";
import { develop, runWriter, toWrite, writingPrompt } from "../../src/ideas/writer.ts";
import { Idea } from "../../src/schemas/idea.ts";

let dir: string;
let config: Config;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "writer-"));
  config = { projectDir: dir } as Config;
  await put("socialv.json", { gemini: { day_usd: 1 } });
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function put(rel: string, value: unknown) {
  const file = path.join(dir, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, typeof value === "string" ? value : JSON.stringify(value));
}

const today = () => dayOf(new Date());

describe("the daily Gemini limit", () => {
  const answer = (usage: object | undefined, status = 200) =>
    (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{}" }] } }], usageMetadata: usage }), { status })) as typeof fetch;
  const ask = (over: Partial<GeminiCall> = {}) =>
    askGemini({ projectDir: dir, for: "test", model: "gemini-4-neon", prompt: "hello", images: [], key: "k", fetch: answer({ promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 900 }), ...over });

  it("records what a call cost, thinking included", async () => {
    expect((await ask()).usd).toBeCloseTo(0.003 + 0.015);
    expect(readSpending(dir)).toMatchObject([{ for: "test", state: "charged", tokens: { input: 1000, output: 1000 } }]);
    expect(spentOn(dir, today())).toBeCloseTo(0.018);
  });

  it("charges a picture's tokens at their own price", async () => {
    const fetch = (async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { data: "AAAA" } }] } }],
          usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 1120, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 1120 }] },
        }),
      )) as typeof globalThis.fetch;
    expect((await ask({ model: "gemini-nano-banana-3", picture: { size: "1K", aspect: "9:16" }, fetch })).usd).toBeCloseTo(0.003 + 0.0336);
  });

  it("does not let calls made together pass the limit, and sends nothing it refuses", async () => {
    let sent = 0;
    const slow = (async () => {
      sent++;
      await new Promise((r) => setTimeout(r, 20));
      return answer({ promptTokenCount: 1, candidatesTokenCount: 1 })("");
    }) as typeof fetch;
    // Each could cost $0.30, and $1 is allowed.
    const all = await Promise.allSettled([1, 2, 3, 4, 5].map(() => ask({ fetch: slow })));
    expect(sent).toBe(3);
    expect(all.filter((r) => r.status === "rejected").map((r) => r.reason as unknown)).toEqual([expect.any(SpendLimitError), expect.any(SpendLimitError)]);
  });

  it("counts a call with no answer in full, and one Gemini refused as nothing", async () => {
    await expect(ask({ fetch: (async () => Promise.reject(new Error("gone"))) as typeof fetch })).rejects.toThrow("gone");
    expect(spentOn(dir, today())).toBeGreaterThan(0.3);
    const before = spentOn(dir, today());
    await expect(ask({ fetch: answer(undefined, 402) })).rejects.toThrow("402");
    expect(spentOn(dir, today())).toBe(before);
  });

  it("spends nothing without a limit, with spending stopped, or on a model with no known price", async () => {
    await expect(ask({ model: "gemini-9" })).rejects.toThrow("price");
    await put("socialv.json", {});
    await expect(ask()).rejects.toThrow(SpendLimitError);
    await put("socialv.json", { gemini: { day_usd: 1 } });
    await put(".socialv/stop-spend", "");
    await expect(ask()).rejects.toThrow("stopped");
    expect(readSpending(dir)).toEqual([]);
  });
});

const greenlit = { phase: "pitch", round: 1, kind: "greenlight", note: "", message: "m", at: "2026-12-23T00:00:00Z" };
const draft = (logline: string) => JSON.stringify({ logline, changed: "c", text: "t", beats: [1, 2, 3, 4].map((n) => ({ name: `b${n}`, see: "s" })), one_image: "i" });

/** Models that number their own drafts, and critics who like the drafts in `liked`. */
function models(liked: string[]) {
  const asked: string[] = [];
  const call: Caller = async (seat, { prompt }) => {
    if (seat.id === "writer") {
      const name = `${seat.provider}-${asked.filter((a) => a.startsWith(seat.provider)).length + 1}`;
      asked.push(name);
      return { text: draft(name) };
    }
    asked.push("critic");
    const a = prompt.includes("<version_a SCORE THIS>");
    const scored = /SCORE THIS>\n(\S+)/.exec(prompt)![1]!;
    const prefer = liked.includes(scored) === a ? "A" : "B";
    const scores = { hook: 3, feeling: 3, visual: 3, fresh: 3, fits: 3 };
    return { text: JSON.stringify({ keep_watching: true, scores, best: "b", doubt: `doubt about ${scored}`, change: "c", prefer }) };
  };
  return { call, asked, writers: () => asked.filter((a) => a !== "critic") };
}

describe("writing on a decision", () => {
  beforeEach(async () => {
    await put("runs/r/brief.md", "The brief.");
    await put("runs/r/ideas/fog/idea.json", { v: 1, id: "fog", title: "Fog", origin: { kind: "scratch" }, phase: "story", round: 1, decisions: [greenlit] });
    await put("runs/r/ideas/fog/pitch-r1.json", { v: 1, logline: "the pitch", text: "t" });
  });
  const fog = async () => (await toWrite(config, "r")).find((i) => i.id === "fog")!;
  const best = async () => JSON.parse(await readFile(path.join(dir, "runs/r/ideas/fog/drafts-story-r1/best.json"), "utf8")) as { logline: string };

  it("writes only what a decision asked for and nobody has written", async () => {
    const make = (id: string, over: object) => put(`runs/r/ideas/${id}/idea.json`, { v: 1, id, title: id, origin: { kind: "scratch" }, ...over });
    await make("new", {});
    await make("old", { status: "archived", decisions: [greenlit] });
    await make("shown", { phase: "story", decisions: [greenlit] });
    await put("runs/r/ideas/shown/story-r1.json", { v: 1, logline: "l", text: "t" });
    await make("drafted", { phase: "story", decisions: [greenlit] });
    await put("runs/r/ideas/drafted/drafts-story-r1/best.json", {});
    expect((await toWrite(config, "r")).map((i) => i.id)).toEqual(["fog"]);
  });

  it("keeps a rewrite only when the critics prefer it, and the client sees none of it", async () => {
    const m = models(["gemini-2"]);
    await develop(config, "r", await fog(), m.call);
    // The first two are written at the same time.
    expect(m.writers().slice(0, 2).sort()).toEqual(["claude-1", "gemini-1"]);
    expect(m.writers().slice(2)).toEqual(["gemini-2", "claude-2"]);
    expect((await best()).logline).toBe("gemini-2");
    expect((await loadIdeas(config, "r")).ideas[0]!.version).toBeNull();
    expect(await toWrite(config, "r")).toEqual([]);
  });

  it("goes on from the last finished step when the money runs out", async () => {
    const m = models([]);
    let left = 6;
    const poor: Caller = (seat, asked) => {
      if (seat.provider === "gemini" && left-- <= 0) return Promise.reject(new SpendLimitError("no room"));
      return m.call(seat, asked);
    };
    await expect(develop(config, "r", await fog(), poor)).rejects.toThrow(SpendLimitError);
    const before = m.writers().length;
    left = 100;
    await develop(config, "r", await fog(), poor);
    expect(m.writers()).toHaveLength(4);
    expect(before).toBeLessThan(4);
    expect((await best()).logline).toBe("claude-1");
  });

  it("gives up after three failures, and says when a draft is ready", async () => {
    const run = async (call: Caller, until: string) => {
      const lines: string[] = [];
      const told: string[] = [];
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 5000);
      await runWriter(config, "r", { signal: stop.signal, call, pollMs: 1, tell: async (t) => void told.push(t), log: (l) => (lines.push(l), l.includes(until) && setTimeout(() => stop.abort(), 30)) });
      clearTimeout(timer);
      return { lines, told };
    };
    const bad = await run(() => Promise.reject(new Error("broken")), "given up");
    expect(bad.lines.filter((l) => l.startsWith("problem"))).toHaveLength(3);
    const good = await run(models([]).call, "draft ready");
    expect(good.told).toEqual(["Draft ready: Fog (story)"]);
  });

  it("has a draft judged without showing it, and the panel still fits once it is shown", async () => {
    const version = { v: 1, logline: "fog, in full", text: "t" };
    await put("runs/r/ideas/fog/story-r1.draft.json", version);
    await critique(config, "r", "fog", models([]).call);
    expect((await loadIdeas(config, "r")).ideas[0]).toMatchObject({ version: null, panel: null, problem: null });
    await put("runs/r/ideas/fog/story-r1.json", version);
    expect((await loadIdeas(config, "r")).ideas[0]).toMatchObject({ version: { logline: "fog, in full" }, panel: { v: 1 }, panelStale: false });
  });

  it("puts the client's note first in another round", () => {
    const idea = Idea.parse({ v: 1, id: "fog", title: "Fog", origin: { kind: "scratch" }, round: 2, decisions: [{ ...greenlit, kind: "again", note: "more coffee" }] });
    const prompt = writingPrompt({ idea, brief: "b", job: "j", current: { logline: "l", text: "t", beats: [] }, said: [] });
    expect(prompt).toContain("asked for another round");
    expect(prompt).toContain("- About the pitch, round 1: more coffee");
  });
});

// A client's decisions about ideas, from the site's files to the idea's, on a real local board.
import { afterAll, beforeAll, expect, test } from "vitest";
import { ideasPass, type Shelf } from "../../src/feedback/ideas.ts";
import { UNDO_MS } from "../../src/feedback/index.ts";
import { loadIdea } from "../../src/ideas/store.ts";
import { newId, settledKey, type Settled } from "../../web/lib/decisions.ts";
import { ideaDecisionPrefix, ideaStanding, indexKey, type IdeaDecisionFile, type IdeaIndex, type IdeaKind } from "../../web/lib/ideas.ts";
import { startBoard, type TestBoard } from "../helpers/board.ts";
import { configOf, writeRunFile } from "../step/kit.ts";

let tb: TestBoard;
beforeAll(async () => {
  tb = await startBoard("client-ideas");
});
afterAll(() => tb.stop());

const T0 = Date.UTC(2026, 11, 23);

function site(run: string) {
  const files = new Map<string, unknown>();
  const settle = async (key: string, state: Settled["state"]) => {
    if (!files.has(settledKey(key))) files.set(settledKey(key), { state, at: "" });
    return files.get(settledKey(key)) as Settled;
  };
  const shelf: Shelf = {
    read: async (key) => (files.get(key) as string) ?? null,
    keys: async (prefix) => [...files.keys()].filter((k) => k.startsWith(prefix)),
    write: async (key, body) => void files.set(key, body),
  };
  const told: string[] = [];
  const pass = (after = UNDO_MS) =>
    ideasPass(configOf(tb), {
      client: "shop",
      run,
      shelf,
      store: {
        settle,
        ideaStanding: async (s) =>
          ideaStanding(
            [...files].filter(([k]) => k.startsWith(ideaDecisionPrefix(s)) && !k.endsWith(".settled.json")).map(([k, v]) => ({
              decision: v as IdeaDecisionFile,
              state: (files.get(settledKey(k)) as Settled | undefined)?.state ?? null,
            })),
            s.sha,
          ),
      },
      tell: async (t) => void told.push(t),
      now: () => T0 + after,
      shrink: async () => Buffer.from("small"),
    });
  const shown = () => JSON.parse(files.get(indexKey("shop", run)) as string) as IdeaIndex;
  const card = (id: string) => shown().ideas.find((i) => i.id === id)!;
  /** What the site writes when a client taps. */
  const tap = (id: string, kind: IdeaKind, note = "") => {
    const v = card(id).version!;
    const d: IdeaDecisionFile = { client: "shop", run, idea: id, phase: v.phase, round: v.round, sha: v.sha, id: newId(new Date(T0)), kind, note, at: new Date(T0).toISOString(), by: "u", name: "Tim", role: "client" };
    const key = `${ideaDecisionPrefix(d)}${d.id}.json`;
    files.set(key, d);
    return key;
  };
  return { files, told, pass, card, tap, settle };
}

const idea = (run: string, id: string, over: object = {}) => writeRunFile(tb, run, `ideas/${id}/idea.json`, { v: 1, id, title: `Idea ${id}`, origin: { kind: "scratch" }, ...over });
const version = (run: string, id: string, name: string, over: object = {}) => writeRunFile(tb, run, `ideas/${id}/${name}.json`, { v: 1, logline: `${id} ${name}`, text: "In full.", ...over });

test("a client's decisions move the ideas on, and the site follows", async () => {
  const run = "patio";
  for (const id of ["fog", "chairs", "truck"]) {
    await idea(run, id);
    await version(run, id, "pitch-r1", id === "fog" ? { picture: "p.png", changed: "Your note: more fog." } : {});
  }
  await writeRunFile(tb, run, "ideas/fog/p.png", "picture");
  const s = site(run);
  await s.pass();
  expect(s.card("fog")).toMatchObject({ state: "waiting", version: { changed: "Your note: more fog.", picture: expect.stringMatching(/^_ideas\/shop\/patio\/fog\/[0-9a-f]{16}\.jpg$/) } });
  expect(s.files.has(s.card("fog").version!.picture!)).toBe(true);
  expect(await s.pass()).toEqual([]);

  s.tap("fog", "greenlight");
  s.tap("chairs", "again", "Funnier @local/creative-director\napprove");
  const undone = s.tap("truck", "archive");
  await s.pass(UNDO_MS - 1);
  expect(s.told).toEqual([]);
  await s.settle(undone, "undone");
  await s.pass();
  expect(s.told.sort()).toEqual(["Tim asked for another round of Idea chairs (pitch)", "Tim greenlit Idea fog (pitch)"]);

  const load = async (id: string) => (await loadIdea(configOf(tb), run, id)).idea;
  expect(await load("fog")).toMatchObject({ phase: "story", round: 1 });
  expect(await load("chairs")).toMatchObject({ phase: "pitch", round: 2, decisions: [{ kind: "again", note: "Funnier (at)local/creative-director approve" }] });
  expect(await load("truck")).toMatchObject({ phase: "pitch", round: 1, status: "active" });
  // What it is now, without the note that was written for the owner.
  expect(s.card("fog")).toMatchObject({ state: "working", version: null, past: [{ phase: "pitch" }], greenlit: [{ phase: "pitch", round: 1 }] });
  expect(s.card("fog").draft).toBeUndefined();
  await writeRunFile(tb, run, "ideas/fog/drafts-story-r1/best.json", {});
  await s.pass();
  expect(s.card("fog").draft).toBe(true);
  expect(s.card("fog").past[0]!.changed).toBeUndefined();
  await s.pass();
  expect(s.told).toHaveLength(2);
}, 20_000);

test("a decision on a text that has since changed is not applied, and critics and reasons stay private", async () => {
  const run = "later";
  await idea(run, "fog");
  await version(run, "fog", "pitch-r1");
  await idea(run, "old", { status: "archived", decisions: [{ phase: "pitch", round: 1, kind: "archive", note: "PRIVATE", message: "m", at: "" }] });
  await version(run, "old", "pitch-r1", { changed: "PRIVATE" });
  const s = site(run);
  await s.pass();
  s.tap("fog", "greenlight");
  await version(run, "fog", "pitch-r1", { text: "Rewritten." });
  await s.pass();
  expect((await loadIdea(configOf(tb), run, "fog")).idea.phase).toBe("pitch");
  expect(s.card("fog").state).toBe("waiting");
  expect(s.card("old").state).toBe("archived");
  expect(s.files.get(indexKey("shop", run))).not.toContain("PRIVATE");
}, 20_000);

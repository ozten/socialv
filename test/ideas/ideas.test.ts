// Ideas from the review desk to the page and back, against a real local board.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gatesChannel } from "../../src/channels.ts";
import { runDir } from "../../src/config.ts";
import { decisionLine, ideaPass } from "../../src/ideas/desk.ts";
import { geminiKey } from "../../src/ideas/gemini.ts";
import { critique, question, readCritique, SEATS, verdict, type Caller } from "../../src/ideas/panel.ts";
import { loadIdea } from "../../src/ideas/store.ts";
import { notificationFor } from "../../src/notify/telegram.ts";
import { runReview } from "../../src/review/index.ts";
import { waitingGates } from "../../src/review/approvals.ts";
import { startBoard, type TestBoard } from "../helpers/board.ts";
import { configOf, taskOf, writeRunFile } from "../step/kit.ts";

const HOSTILE = `<script>alert("x")</script>`;
const run = "patio";
let tb: TestBoard;
let server: { url: string; close(): Promise<void> };

const version = (logline: string, over: object = {}) => ({ v: 1, logline, text: `${logline} In full.`, ...over });
const idea = (id: string, over: object = {}) => writeRunFile(tb, run, `ideas/${id}/idea.json`, { v: 1, id, title: `Idea ${id}`, origin: { kind: "scratch" }, ...over });
const write = (id: string, name: string, value: unknown) => writeRunFile(tb, run, `ideas/${id}/${name}.json`, value);
const load = (id: string) => loadIdea(configOf(tb), run, id);
const pass = () => ideaPass(configOf(tb), run);
const pageOf = async (page = "ideas") => (await fetch(`${server.url}/${page}/${run}`)).text();

/** The gate and packet on an idea's card. */
async function card(id: string) {
  const html = await pageOf();
  const part = html.split("<article").find((a) => a.includes(`aria-labelledby="idea-${id}"`))!;
  const match = /data-gate="([^"]+)" data-packet="([^"]+)"/.exec(part);
  return { html: part, gate: match?.[1], packet: match?.[2] };
}

function decide(gate: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${server.url}/api/ideas/${run}/${gate}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: server.url, ...headers },
    body: JSON.stringify(body),
  });
}

const answer = (over: object = {}) => ({
  keep_watching: true, scores: { hook: 4, feeling: 3, visual: 4, fresh: 3, fits: 4 }, best: "the fog", doubt: "no stakes", change: "start later", ...over,
});

beforeAll(async () => {
  tb = await startBoard("ideas-test");
  await mkdir(runDir(configOf(tb), run), { recursive: true });
  await writeFile(path.join(runDir(configOf(tb), run), "brief.md"), "Patio furniture before winter.");
  server = await runReview(configOf(tb), { port: 0 });
});
afterAll(async () => {
  await server?.close();
  await tb.stop();
});

describe("ideas", () => {
  it("are reviewed together and decided one by one", async () => {
    await idea("chairs", { origin: { kind: "yours", words: "chairs vanish" } });
    await idea("fog");
    await idea("table");
    await idea("late");
    for (const id of ["chairs", "fog", "table"]) await write(id, "pitch-r1", version(`${id} ${HOSTILE}`, id === "chairs" ? { dropped: ["the dog"], picture: "a.png" } : {}));

    // Before the desk has opened the reviews, nothing can be decided.
    expect((await card("fog")).gate).toBeUndefined();
    expect((await pass()).opened).toEqual(["chairs", "fog", "table"]);
    expect(await pass()).toEqual({ opened: [], decided: [], problems: [] });

    // One phone message for the batch, and the other approval pages leave ideas alone.
    const config = configOf(tb);
    const { threads } = await tb.as(null).threads({ channel: gatesChannel(run) });
    const told = threads.map((t) => notificationFor(config, gatesChannel(run), t.root)).filter(Boolean);
    expect(told).toEqual(["Ready: 3 ideas to review"]);
    expect(await waitingGates(config, run)).toEqual([]);

    const home = await (await fetch(`${server.url}/`)).text();
    expect(home).toContain("Review 3 ideas");
    expect(home).toContain(`href="/pitches/${run}"`);
    expect(threads.some((t) => t.root.text.includes(`/pitches/${run}`))).toBe(true);
    expect(home).not.toContain("Nothing is waiting");
    const html = await pageOf();
    expect(html).not.toContain(HOSTILE);
    expect(html).toContain("Left out of your idea</strong>the dog");
    expect(html).toContain(`src="/runs/${run}/ideas/chairs/a.png"`);
    expect(html).toContain("Being worked on");

    const [chairs, fog, table] = await Promise.all(["chairs", "fog", "table"].map(card));
    expect((await decide(chairs!.gate!, { packet: chairs!.packet, kind: "greenlight" }, { Origin: "http://evil.example" })).status).toBe(403);
    expect((await decide(chairs!.gate!, { packet: fog!.packet, kind: "greenlight" })).status).toBe(409);
    expect((await decide(fog!.gate!, { packet: fog!.packet, kind: "again", note: " " })).status).toBe(400);

    // Two go on, one is archived; nothing waits for the fourth.
    expect((await decide(chairs!.gate!, { packet: chairs!.packet, kind: "greenlight" })).status).toBe(200);
    expect((await decide(chairs!.gate!, { packet: chairs!.packet, kind: "archive" })).status).toBe(409);
    expect((await decide(fog!.gate!, { packet: fog!.packet, kind: "greenlight" })).status).toBe(200);
    expect((await decide(table!.gate!, { packet: table!.packet, kind: "archive", note: "seen it" })).status).toBe(200);
    expect((await pass()).decided.map(decisionLine)).toEqual([
      "idea chairs: greenlight; needs story round 1 (2 of 5)",
      "idea fog: greenlight; needs story round 1 (2 of 5)",
      "idea table: archive: seen it; archived",
    ]);
    expect((await pass()).decided).toEqual([]);
    expect((await load("table")).idea.status).toBe("archived");
    expect(await pageOf()).toContain("Archive (1)");
    expect((await taskOf(tb, fog!.gate!)).task?.state).toBe("completed");
    expect((await taskOf(tb, table!.gate!)).task?.state).toBe("canceled");
  });

  it("go another round with the owner's note, and are ready after the last phase", async () => {
    await idea("round", { phase: "storyboard" });
    await write("round", "storyboard-r1", version("first"));
    await pass();
    const first = await card("round");
    await decide(first.gate!, { packet: first.packet, kind: "again", note: "closer\nand slower" });
    await pass();
    expect((await load("round")).idea).toMatchObject({ phase: "storyboard", round: 2, status: "active" });
    expect(await pageOf()).toContain("Your note: closer\nand slower");

    await write("round", "storyboard-r2", version("second", { changed: "closer" }));
    await pass();
    const second = await card("round");
    expect(second.gate).not.toBe(first.gate);
    expect((await decide(first.gate!, { packet: first.packet, kind: "greenlight" })).status).toBe(409);
    await decide(second.gate!, { packet: second.packet, kind: "greenlight" });
    await pass();
    expect((await load("round")).idea.status).toBe("ready");
  });

  it("have a page for each phase, which keeps what was greenlit there", async () => {
    await idea("stay", { phase: "place" });
    await write("stay", "place-r1", version("by the oak"));
    await pass();
    const before = await pageOf("places");
    expect(before).toContain("by the oak");
    expect(before).toContain("data-gate=");
    expect(before).toContain('aria-current="page">Places (1 waiting)');
    expect(await pageOf("visuals")).not.toContain("by the oak");

    const at = await card("stay");
    await decide(at.gate!, { packet: at.packet, kind: "greenlight" });
    await pass();
    const after = await pageOf("places");
    expect(after).toContain("by the oak");
    expect(after).toContain("You greenlit this. The idea is now at: visual idea.");
    expect(after).not.toContain("data-gate=");
    expect(await pageOf("visuals")).toContain("Being worked on");
    // The last phase keeps an idea that is ready for video; its second round was the one greenlit.
    const boards = await pageOf("storyboards");
    expect(boards).toContain("second");
    expect(boards).toContain("It is ready for video");
    expect((await fetch(`${server.url}/nonsense/${run}`)).status).toBe(404);
  });

  it("take a decision only from the owner", async () => {
    await idea("forged");
    await write("forged", "pitch-r1", version("x"));
    await pass();
    const { gate } = await card("forged");
    await tb.as("script-writer").reply(gate!, "approve");
    expect((await pass()).decided).toEqual([]);
    await tb.as(null).reply(gate!, "reject: no");
    expect((await pass()).decided.map(decisionLine)).toEqual(["idea forged: archive: no; archived"]);
  });

  it("settle on the board and on disk after a stop between the two", async () => {
    await idea("crash");
    await write("crash", "pitch-r1", version("x"));
    await pass();
    const { gate } = await card("crash");
    await tb.as(null).reply(gate!, "revise: again");
    await tb.as("conductor").tasks.cancel(gate!, "revise: again");
    await pass();
    expect((await load("crash")).idea.round).toBe(2);
  });

  it("show a file that cannot be used, and do not open a review for it", async () => {
    await idea("broken");
    await write("broken", "pitch-r1", { v: 1, logline: "" });
    const result = await pass();
    expect(result.opened).toEqual([]);
    expect(result.problems.join()).toContain("broken/pitch-r1.json cannot be used");
    expect(await pageOf()).toContain("broken/pitch-r1.json cannot be used");
  });
});

describe("the panel", () => {
  const seats = SEATS.slice(0, 3);

  it("covers several providers and temperatures", () => {
    expect(new Set(SEATS.map((s) => s.provider)).size).toBeGreaterThan(1);
    expect(new Set(SEATS.map((s) => s.temperature)).size).toBeGreaterThan(2);
    expect(new Set(SEATS.map((s) => s.id)).size).toBe(SEATS.length);
  });

  it("keeps a failed critic apart from the votes and shows the harshest doubt", async () => {
    await idea("judged");
    await write("judged", "pitch-r1", version("new idea", { picture: "p.png", beats: [{ name: "One", see: "fog", picture: "q.png" }] }));
    const images: string[][] = [];
    const call: Caller = async (seat, asked) => {
      images.push(asked.images.map((i) => path.basename(i)));
      if (seat.id === "camera") throw new Error("no quota");
      const harsh = seat.id === "story";
      return { text: `\`\`\`json\n${JSON.stringify(answer(harsh ? { keep_watching: false, doubt: `dull ${HOSTILE}`, scores: { hook: 1, feeling: 1, visual: 1, fresh: 1, fits: 1 } } : {}))}\n\`\`\`` };
    };
    const panel = await critique(configOf(tb), run, "judged", call, seats);
    expect(images[0]).toEqual(["p.png", "q.png"]);
    expect(verdict(panel)).toMatchObject({ answered: 2, seats: 3, keepWatching: 1, better: null });
    const { html } = await card("judged");
    expect(html).toContain("1 of 2 critics would keep watching");
    expect(html).toContain("1 did not answer");
    expect(html).toContain("Biggest doubt (story)</strong>dull &lt;script&gt;");
    expect(html).toContain("No answer: no quota");

    await write("judged", "pitch-r1", version("edited"));
    expect((await card("judged")).html).toContain("The text changed after they read it");
  });

  it("compares with the version the owner saw last, without saying which is newer", async () => {
    await idea("pair", { round: 2, decisions: [{ phase: "pitch", round: 1, kind: "again", note: "more", message: "msg_1", at: "2026-12-17T00:00:00Z" }] });
    await write("pair", "pitch-r1", version("OLD"));
    await write("pair", "pitch-r2", version("NEW"));
    // Every critic prefers the one marked to score, whichever letter it has.
    const call: Caller = async (_seat, { prompt }) => ({ text: JSON.stringify(answer({ prefer: /<version_a SCORE THIS>/.test(prompt) ? "A" : "B" })) });
    expect(verdict(await critique(configOf(tb), run, "pair", call, seats)).better).toEqual({ yes: 3, of: 3 });
    const { version: now } = await load("pair");
    const asA = question(seats[0]!, "b", "pitch", now!, { ...now!, logline: "OLD" }, true);
    const asB = question(seats[0]!, "b", "pitch", now!, { ...now!, logline: "OLD" }, false);
    expect(asA.indexOf("NEW")).toBeLessThan(asA.indexOf("OLD"));
    expect(asB.indexOf("OLD")).toBeLessThan(asB.indexOf("NEW"));
  });

  it("uses the project's Gemini key before the shell's", async () => {
    const file = path.join(configOf(tb).projectDir, "secrets.env");
    await writeFile(file, "GEMINI_API_KEY=project\n");
    const env = { GEMINI_API_KEY: "shell" };
    expect(geminiKey(configOf(tb).projectDir, env, [file])).toBe("project");
    expect(geminiKey(configOf(tb).projectDir, env, [])).toBe("shell");
  });

  it("refuses an answer that is not a full critique", () => {
    expect(() => readCritique("I liked it")).toThrow("no JSON");
    expect(() => readCritique(JSON.stringify(answer({ scores: { hook: 9 } })))).toThrow();
  });
});

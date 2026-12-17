// The approval page and its decision endpoint, against a real local board.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gatesChannel } from "../../src/channels.ts";
import { runDir } from "../../src/config.ts";
import { inputDigest } from "../../src/gateway/action.ts";
import { bindingLine } from "../../src/gateway/approval.ts";
import { middleHalf } from "../../src/review/approvals.ts";
import { gateState, runReview } from "../../src/review/index.ts";
import type { Envelope } from "../../src/schemas/render.ts";
import { startBoard, type TestBoard } from "../helpers/board.ts";
import { configOf, writeRunFile } from "../step/kit.ts";

const HOSTILE = `<script>alert("x")</script>`;
const run = "v1";
const FLASH = "bytedance/seedance-2.5/flash/reference-to-video";
let tb: TestBoard;
let server: { url: string; close(): Promise<void> };

function envelope(take: string, over: Partial<Envelope> = {}): Envelope {
  return {
    v: 1, action_id: `t1-${take}-0123456789`, run, plan: "t1", take, shot: "shot_06", label: `try ${take} ${HOSTILE}`, endpoint: FLASH,
    input: { prompt: `hold the bottle ${HOSTILE}`, duration: "7", resolution: "720p", aspect_ratio: "9:16" },
    input_files: [
      { field: "image_urls", path: "assets/actor/presenter_sheet.png", sha256: "a".repeat(64), bytes: 3 },
      { field: "audio_urls", path: `runs/${run}/audio/line.mp3`, sha256: "b".repeat(64), bytes: 3 },
    ],
    est_cost_usd: 2.1, max_cost_usd: 2.3, expires_at: new Date(Date.now() + 3600_000).toISOString(),
    ...over,
  };
}

const fileOf = (e: Envelope) => `manifests/envelopes/${e.action_id}.json`;

async function writePlan(list: Envelope[]) {
  for (const e of list) await writeRunFile(tb, run, fileOf(e), e);
  await writeRunFile(tb, run, "renders/t1/envelopes.json", {
    plan: "t1", total_est_usd: 4.2, total_max_usd: 4.6,
    envelopes: list.map((e, i) => ({
      n: i + 1, action_id: e.action_id, digest: inputDigest(e), path: fileOf(e), take: e.take, shot: e.shot, label: e.label,
      endpoint: e.endpoint, est_cost_usd: e.est_cost_usd, max_cost_usd: e.max_cost_usd,
    })),
  });
}

/** A gate with its packet posted, blocked on the owner as the conductor leaves it. */
async function openGate(stage: string, rev: number, lines: string[]) {
  const conductor = tb.as("conductor");
  const { task } = await conductor.tasks.create(gatesChannel(run), {
    text: `Gate ${stage}`, labels: { run, stage, rev: String(rev), kind: "gate" }, for: "conductor",
  });
  const packet = await conductor.reply(task.id, ["@local **Review**", "", ...lines].join("\n"));
  await conductor.tasks.block(task.id, "Waiting for the owner.", { kind: "approval" });
  return { gate: task.id, packet: packet.id };
}

const lines = (list: Envelope[]) => list.map((e, i) => `${i + 1}. **x**: ${bindingLine(e.action_id, inputDigest(e))}`);
const pageOf = async (gate: string) => (await fetch(`${server.url}/approve/${run}/${gate}`)).text();
const replies = async (gate: string) => (await tb.as(null).thread(gate)).replies.slice(1);

function decide(gate: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${server.url}/api/approvals/${run}/${gate}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: server.url, ...headers },
    body: JSON.stringify(body),
  });
}

beforeAll(async () => {
  tb = await startBoard("approvals-test");
  const config = configOf(tb);
  await mkdir(path.join(config.projectDir, "assets", "actor"), { recursive: true });
  await writeFile(path.join(config.projectDir, "assets", "actor", "presenter_sheet.png"), "PNG");
  await writeFile(path.join(config.projectDir, "assets", "notes.txt"), "private");
  await writeFile(path.join(config.projectDir, "socialv.json"), JSON.stringify({ budget: { run_usd: 45 } }));
  await mkdir(path.join(runDir(config, run), "manifests"), { recursive: true });
  const rows = [4, 6, 8, 900].flatMap((min, i) => [
    `2026-11-22T00:00:00.000Z,${run},m,a${i},render,${FLASH},submitted,r${i},1,1,,`,
    `${new Date(Date.parse("2026-11-22T00:00:00.000Z") + min * 60_000).toISOString()},${run},m,a${i},render,${FLASH},succeeded,r${i},1,1,1.5,"ok, done"`,
  ]);
  await writeFile(path.join(runDir(config, run), "manifests", "cost_log.csv"), `header\n${rows.join("\n")}\n`);
  await writeRunFile(tb, run, "renders/takes/shot_06/old-a.json", {
    action_id: "old", plan: "old", take: "a", shot: "shot_06", label: "old", endpoint: FLASH, video: "renders/takes/shot_06/old-a.mp4",
    sha256: "x", bytes: 1, seed: null, request_id: null, cost_usd: 3.31,
  });
  server = await runReview(config, { port: 0 });
});
afterAll(async () => {
  await server?.close();
  await tb.stop();
});

describe("middleHalf", () => {
  it("ignores a render that was stuck", () => {
    expect(middleHalf([])).toBeNull();
    expect(middleHalf([4, 5, 6, 7, 1000])).toEqual({ low: 5, high: 7 });
  });
});

describe("a spend approval", () => {
  it("shows cost, time, pictures and the current take, and keeps the exact requests folded away", async () => {
    const list = [envelope("a"), envelope("b")];
    await writePlan(list);
    const { gate, packet } = await openGate("t1-spend", 1, lines(list));

    const home = await (await fetch(`${server.url}/`)).text();
    expect(home).toContain(`href="/approve/${run}/${gate}"`);
    expect(home).toContain("Make 2 videos of scene 6?");

    const html = await pageOf(gate);
    expect(html).toContain("Make 2 videos of scene 6?");
    expect(html).toContain("$4.20");
    expect(html).toContain("Approve, up to $4.60");
    expect(html).toContain("10–15 min");
    expect(html).toContain("Limit $45.00");
    expect(html).toContain('<img src="/project/assets/actor/presenter_sheet.png"');
    expect(html).toContain(`<audio controls preload="metadata" src="/runs/${run}/audio/line.mp3"`);
    expect(html).toContain(`/runs/${run}/renders/takes/shot_06/old-a.mp4`);
    expect(html).toContain("Seedance 2.5 Flash");
    expect(html).not.toContain(HOSTILE);
    expect(html.indexOf("<details>")).toBeLessThan(html.indexOf("0123456789"));
    expect((await fetch(`${server.url}/project/assets/actor/presenter_sheet.png`)).status).toBe(200);
    expect((await fetch(`${server.url}/project/assets/notes.txt`)).status).toBe(404);

    expect((await decide(gate, { packet, kind: "approve" }, { Origin: "http://evil.example" })).status).toBe(403);
    expect((await decide(gate, { packet: "msg_other", kind: "approve" })).status).toBe(409);
    expect((await decide(gate, { packet, kind: "reject", note: " " })).status).toBe(400);
    expect((await decide(gate, { packet, kind: "revise", note: "x" })).status).toBe(409);
    expect(await replies(gate)).toHaveLength(0);

    expect((await decide(gate, { packet, kind: "approve" })).status).toBe(200);
    expect((await replies(gate)).map((r) => [r.by.handle, r.text])).toEqual([["local/studio", "approve"]]);
    // Decided: a second click does nothing, and the page says it is recorded.
    expect((await decide(gate, { packet, kind: "approve" })).status).toBe(409);
    expect(await pageOf(gate)).toContain("recorded on the board");
  });

  it("cannot be approved when a request changed after it was posted, expired, or would pass the limit", async () => {
    const good = envelope("c");
    const refused = async (posted: Envelope, onDisk: Envelope, rev: number, why: string) => {
      await writePlan([onDisk]);
      const { gate, packet } = await openGate("t1-spend", rev, lines([posted]));
      expect(await pageOf(gate)).toContain(why);
      const res = await decide(gate, { packet, kind: "approve" });
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: string }).error).toContain(why);
      expect(await replies(gate)).toHaveLength(0);
    };
    await refused(good, { ...good, input: { ...good.input, prompt: "something else" } }, 2, "changed after they were posted");
    const old = envelope("d", { expires_at: "2026-01-01T00:00:00.000Z" });
    await refused(old, old, 3, "has expired");
    await writeFile(path.join(configOf(tb).projectDir, "socialv.json"), JSON.stringify({ budget: { run_usd: 8 } }));
    await refused(good, good, 4, "could pass the $8.00 limit");
  });
});

describe("videos made on this computer", () => {
  it("are shown for their own scene, and are not part of the decision", async () => {
    const dir = path.join(runDir(configOf(tb), run), "renders", "local");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "six.mp4"), "MP4");
    const local = { v: 1, shot: "shot_06", model: "LTX-2.5", label: `from a photo ${HOSTILE}`, video: "renders/local/six.mp4", minutes: 12.8 };
    await writeRunFile(tb, run, "renders/local/six.json", local);
    await writeRunFile(tb, run, "renders/local/other.json", { ...local, shot: "shot_07", model: "Other scene" });
    await writeRunFile(tb, run, "renders/local/missing.json", { ...local, model: "No file", video: "renders/local/none.mp4" });
    await writeRunFile(tb, run, "renders/local/outside.json", { ...local, model: "Outside", video: "renders/local/../../x.mp4" });
    await writePlan([envelope("l")]);
    const { gate } = await openGate("t1-review", 1, ["1. the take"]);
    const html = await pageOf(gate);
    expect(html).toContain("Look at 1 new video of scene 6");
    expect(html).toContain("Made on this computer");
    expect(html).toContain("LTX-2.5");
    expect(html).toContain("Took 13 min");
    expect(html).toContain(`/runs/${run}/renders/local/six.mp4`);
    for (const absent of ["Other scene", "No file", "Outside", HOSTILE]) expect(html).not.toContain(absent);
  });
});

describe("other gates", () => {
  it("can be sent back with notes, and the analysis page never acts on them", async () => {
    const { gate, packet } = await openGate("final-cut", 9, ["1. the cut"]);
    expect((await gateState(configOf(tb), run)).state).toBe("running");
    expect(await pageOf(gate)).toContain(`/runs/${run}/review/final-cut-9.html`);
    expect((await decide(gate, { packet, kind: "revise", note: "shorter\nplease" })).status).toBe(200);
    expect((await replies(gate))[0]!.text).toBe("revise: shorter\nplease");
  });

  it("sends the analysis to its own page, and knows no other gate", async () => {
    const { gate, packet } = await openGate("blueprint-review", 1, ["1. x"]);
    const res = await fetch(`${server.url}/approve/${run}/${gate}`, { redirect: "manual" });
    expect([res.status, res.headers.get("location")]).toEqual([302, `/runs/${run}/`]);
    expect((await decide(gate, { packet, kind: "approve" })).status).toBe(404);
    expect((await fetch(`${server.url}/approve/${run}/msg_none`)).status).toBe(404);
  });
});

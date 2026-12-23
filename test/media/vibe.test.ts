import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { main, type Aws } from "../../src/media/vibe.ts";

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "vibe-"));
  file = path.join(dir, "cut.mp4");
  await writeFile(file, "video");
});
afterEach(() => rm(dir, { recursive: true }));

/** Runs vibe against a bucket that holds `keys`, and records the changes it asks for. */
async function vibe(argv: string[], keys: string[] = [], headError = "An error occurred (404) when calling HeadObject") {
  const changes: string[][] = [];
  let output = "";
  const aws: Aws = async (args) => {
    if (args[1] === "head-object") {
      const found = keys.includes(args[args.indexOf("--key") + 1]!);
      return { code: found ? 0 : 254, stdout: found ? `"${"a".repeat(32)}"\n` : "", stderr: found ? "" : headError };
    }
    changes.push(args);
    return { code: 0, stdout: "", stderr: "" };
  };
  const add = (s: string) => void (output += s);
  const code = await main(argv, { aws, env: {}, out: add, err: add });
  return { code, changes, output };
}

it("uploads under the client's folder, by the name given", async () => {
  const r = await vibe(["push", "saturday-wash", file, "--name", "One Dollar.mp4"]);
  expect(r.code).toBe(0);
  expect(r.changes).toHaveLength(1);
  expect(r.changes[0]!.slice(0, 6)).toEqual(["s3", "cp", file, "s3://vibedirector-media/saturday-wash/One Dollar.mp4", "--content-type", "video/mp4"]);
  expect(r.output).toContain("https://vibedirector.app/videos");
});

it("adds the file's extension to a name that has none", async () => {
  const r = await vibe(["push", "saturday-wash", file, "--name", "Vulture Timer"]);
  expect(r.changes[0]![3]).toBe("s3://vibedirector-media/saturday-wash/Vulture Timer.mp4");
  expect(await vibe(["push", "saturday-wash", file, "--name", "Vulture Timer"], ["saturday-wash/Vulture Timer.mp4"])).toMatchObject({ code: 2, changes: [] });
});

it("does not overwrite a video unless told to", async () => {
  const keys = ["saturday-wash/cut.mp4"];
  expect(await vibe(["push", "saturday-wash", file], keys)).toMatchObject({ code: 2, changes: [] });
  expect((await vibe(["push", "saturday-wash", file, "--replace"], keys)).changes).toHaveLength(1);
});

it("uploads nothing when any file is wrong or the check itself fails", async () => {
  expect(await vibe(["push", "saturday-wash", file, path.join(dir, "missing.mp4")])).toMatchObject({ code: 2, changes: [] });
  expect(await vibe(["push", "Saturday Wash", file])).toMatchObject({ code: 2, changes: [] });
  expect(await vibe(["push", "saturday-wash", file, "--name", "notes.txt"])).toMatchObject({ code: 2, changes: [] });
  expect(await vibe(["push", "saturday-wash", file], [], "An error occurred (403)")).toMatchObject({ code: 1, changes: [] });
});

it("removes only a video that is there", async () => {
  expect(await vibe(["rm", "saturday-wash", "cut.mp4"])).toMatchObject({ code: 2, changes: [] });
  expect((await vibe(["rm", "saturday-wash", "cut.mp4"], ["saturday-wash/cut.mp4"])).changes).toHaveLength(1);
});

it("records the run a cut came from", async () => {
  const cuts = path.join(dir, "runs", "tire-ad-01", "renders", "cuts");
  await mkdir(cuts, { recursive: true });
  await writeFile(path.join(cuts, "é 1.mp4"), "video");
  const { changes } = await vibe(["push", "saturday-wash", path.join(cuts, "é 1.mp4"), "--name", "Tire Ad"]);
  const args = changes[0]!;
  expect(JSON.parse(args[args.indexOf("--metadata") + 1]!)).toEqual({ run: "tire-ad-01", cut: "renders%2Fcuts%2F%C3%A9%201.mp4" });
  expect((await vibe(["push", "saturday-wash", file])).changes[0]).not.toContain("--metadata");
});

it("archives the cut that is there now, and nothing when a name is wrong", async () => {
  const keys = ["saturday-wash/Tire Ad.mp4"];
  const r = await vibe(["archive", "saturday-wash", "Tire Ad.mp4"], keys);
  expect(r.code).toBe(0);
  expect(r.changes).toHaveLength(1);
  expect(r.changes[0]).toContain(`_decisions/saturday-wash/${"a".repeat(32)}/archived.json`);
  expect(await vibe(["archive", "saturday-wash", "Tire Ad.mp4", "Other.mp4"], keys)).toMatchObject({ code: 2, changes: [] });
});

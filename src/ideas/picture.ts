// One picture from a prompt and earlier pictures, for an idea's versions.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import type { Config } from "../config.ts";
import { askGemini } from "./gemini.ts";
import { smallJpeg } from "./panel.ts";

const MODEL = "gemini-nano-banana-3";

/** Writes the picture and its prompt, and returns what it cost. */
export async function makePicture(
  config: Config,
  o: { out: string; promptFile: string; pictures: string[]; size: "1K" | "2K"; purpose: string },
): Promise<number> {
  if (!o.out.endsWith(".png")) throw new Error("--out must end in .png");
  if (existsSync(o.out)) throw new Error(`${o.out} exists`);
  const prompt = await readFile(o.promptFile, "utf8");
  const images = await Promise.all(o.pictures.map((p) => smallJpeg(p, 2048)));
  const { picture, usd } = await askGemini({
    projectDir: config.projectDir,
    for: o.purpose,
    model: MODEL,
    prompt,
    images,
    numbered: true,
    picture: { size: o.size, aspect: "9:16" },
  });
  const raw = `${o.out}.src`;
  await writeFile(raw, picture!);
  const made = spawnSync("ffmpeg", ["-v", "error", "-n", "-i", raw, o.out], { encoding: "utf8" });
  if (made.status !== 0) throw new Error(`the picture is in ${raw}; ffmpeg could not convert it: ${made.stderr}`);
  await rm(raw);
  await writeFile(o.out.replace(/\.png$/, ".prompt.txt"), `model: ${MODEL} ${o.size} 9:16\nreferences: ${o.pictures.join(", ")}\n\n${prompt}`);
  return usd;
}

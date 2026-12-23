// Every Gemini call goes through here, so that each is paid for within the day's limit and
// recorded in `<projectDir>/.socialv/gemini.jsonl`. A call first reserves the most it could
// cost and records the real cost when the answer arrives. One that dies in between, or whose
// answer never comes, keeps counting in full, because Google may have charged for it.

import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { spendingStopped } from "../gateway/budget.ts";
import { MissingKeyError, providerKey } from "../gateway/keys.ts";

/** Dollars per million tokens, from https://ai.google.dev/gemini-api/docs/pricing on 2026-12-23. */
const PRICES: Record<string, { input: number; output: number; image?: number }> = {
  "gemini-4-neon": { input: 3, output: 15 },
  "gemini-3.1-pro-preview": { input: 2, output: 12 },
  "gemini-nano-banana-3": { input: 1.5, output: 7.5, image: 30 },
};
/** The longest answer in 59 panels was 12,574 tokens, thinking included. */
const MAX_OUTPUT_TOKENS = 20_000;
/** The most a picture is taken to cost: a 2K one is $0.05, and the model may think first. */
const PICTURE_USD = 0.15;
const TOKENS_PER_IMAGE = 2_500;
const TIMEOUT_MS = 5 * 60_000;

/** The day's limit is reached, or spending is stopped. Trying again at once does not help. */
export class SpendLimitError extends Error {}

export interface Spending {
  id: string;
  at: string;
  /** What it was for, such as `patio-01/the-long-carry visual-r1 critics`. */
  for: string;
  model: string;
  /** The most it can cost while the answer is awaited; then what it cost. */
  usd: number;
  state: "reserved" | "charged" | "refused";
  tokens?: { input: number; output: number; image: number };
}

const logFile = (projectDir: string) => path.join(projectDir, ".socialv", "gemini.jsonl");

/** Every call, with its last known cost, oldest first. */
export function readSpending(projectDir: string): Spending[] {
  let text: string;
  try {
    text = readFileSync(logFile(projectDir), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const calls = new Map<string, Spending>();
  for (const line of text.split("\n").filter(Boolean)) {
    const l = JSON.parse(line) as Spending;
    calls.set(l.id, l);
  }
  return [...calls.values()];
}

/** The day on this Mac's clock, as 2026-12-23. */
export const dayOf = (at: Date) =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

export const spentOn = (projectDir: string, day: string) =>
  readSpending(projectDir)
    .filter((l) => dayOf(new Date(l.at)) === day)
    .reduce((sum, l) => sum + l.usd, 0);

/** `gemini.day_usd` in the project's socialv.json. Without it nothing may be spent. */
export function dayLimit(projectDir: string): number {
  let text: string;
  try {
    text = readFileSync(path.join(projectDir, "socialv.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw error;
  }
  const file = z.object({ gemini: z.object({ day_usd: z.number().nonnegative() }).strict().optional() });
  return file.parse(JSON.parse(text)).gemini?.day_usd ?? 0;
}

function append(projectDir: string, line: Spending): void {
  mkdirSync(path.dirname(logFile(projectDir)), { recursive: true });
  appendFileSync(logFile(projectDir), `${JSON.stringify(line)}\n`);
}

/** Sets money aside, or throws. Nothing in it waits, so calls made together in one process cannot pass the limit. */
function reserve(projectDir: string, purpose: string, model: string, usd: number): Spending {
  if (spendingStopped(projectDir)) throw new SpendLimitError("spending is stopped by .socialv/stop-spend");
  const now = new Date();
  const limit = dayLimit(projectDir);
  const spent = spentOn(projectDir, dayOf(now));
  if (spent + usd > limit) {
    throw new SpendLimitError(
      `today's Gemini limit of $${limit.toFixed(2)} has no room: $${spent.toFixed(2)} is used, and this call could cost $${usd.toFixed(2)}`,
    );
  }
  const line: Spending = { id: randomBytes(8).toString("hex"), at: now.toISOString(), for: purpose, model, usd, state: "reserved" };
  append(projectDir, line);
  return line;
}

/** The project's own key first: a shell often carries a Gemini key that belongs to something else. */
export function geminiKey(projectDir: string, env: NodeJS.ProcessEnv = process.env, files?: string[]): string {
  try {
    return providerKey("GEMINI_API_KEY", projectDir, {}, files);
  } catch (error) {
    if (error instanceof MissingKeyError) return providerKey("GEMINI_API_KEY", projectDir, env, files);
    throw error;
  }
}

interface GeminiResponse {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean; inlineData?: { data: string } }[] } }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    candidatesTokensDetails?: { modality?: string; tokenCount?: number }[];
  };
}

export interface GeminiCall {
  projectDir: string;
  /** What the money is recorded under. */
  for: string;
  model: string;
  prompt: string;
  /** JPEGs, shown before the prompt. With `numbered`, each is introduced as "Image 1:" and so on. */
  images: Buffer[];
  numbered?: boolean;
  temperature?: number | null;
  /** Ask for a picture instead of JSON. */
  picture?: { size: "1K" | "2K"; aspect: string };
  /** For tests. */
  fetch?: typeof fetch;
  key?: string;
}

export interface GeminiAnswer {
  text: string;
  picture: Buffer | null;
  usd: number;
  tokens: { input: number; output: number };
}

export async function askGemini(o: GeminiCall): Promise<GeminiAnswer> {
  const price = PRICES[o.model];
  if (!price) throw new Error(`the price of ${o.model} is not known: add it to src/ideas/gemini.ts`);
  const key = o.key ?? geminiKey(o.projectDir);
  // Three characters a token overstates English.
  const input = o.prompt.length / 3 + o.images.length * TOKENS_PER_IMAGE;
  const most = (input * price.input) / 1e6 + (o.picture ? PICTURE_USD : (MAX_OUTPUT_TOKENS * price.output) / 1e6);
  const line = reserve(o.projectDir, o.for, o.model, most);
  const parts: unknown[] = o.images.flatMap((image, i) => [
    ...(o.numbered ? [{ text: `Image ${i + 1}:` }] : []),
    { inlineData: { mimeType: "image/jpeg", data: image.toString("base64") } },
  ]);
  parts.push({ text: o.prompt });
  const response = await (o.fetch ?? fetch)(`https://generativelanguage.googleapis.com/v1beta/models/${o.model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: o.picture
        ? { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: o.picture.aspect, imageSize: o.picture.size } }
        : { responseMimeType: "application/json", maxOutputTokens: MAX_OUTPUT_TOKENS, ...(o.temperature == null ? {} : { temperature: o.temperature }) },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    append(o.projectDir, { ...line, usd: 0, state: "refused" });
    throw new Error(`Gemini answered ${response.status}: ${(await response.text()).slice(0, 300).replaceAll(key, "***")}`);
  }
  const body = (await response.json()) as GeminiResponse;
  const u = body.usageMetadata;
  let usd = line.usd;
  const tokens = { input: 0, output: 0 };
  if (u) {
    const image = (u.candidatesTokensDetails ?? []).filter((d) => d.modality === "IMAGE").reduce((n, d) => n + (d.tokenCount ?? 0), 0);
    tokens.input = u.promptTokenCount ?? 0;
    tokens.output = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
    usd = (tokens.input * price.input + (tokens.output - image) * price.output + image * (price.image ?? price.output)) / 1e6;
    append(o.projectDir, { ...line, usd, state: "charged", tokens: { ...tokens, image } });
  }
  const candidate = body.candidates?.[0];
  const said = (candidate?.content?.parts ?? []).filter((p) => !p.thought);
  const text = said.map((p) => p.text ?? "").join("");
  const data = said.findLast((p) => p.inlineData)?.inlineData?.data;
  if (o.picture ? !data : !text) {
    throw new Error(`Gemini gave no ${o.picture ? "picture" : "answer"} (${candidate?.finishReason ?? "no candidate"}) ${text.slice(0, 200)}`.trim());
  }
  return { text, picture: data ? Buffer.from(data, "base64") : null, usd, tokens };
}

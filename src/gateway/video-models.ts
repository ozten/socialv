// What each video endpoint accepts, so that a plan with a wrong field fails
// before anyone is asked to pay for it. From each endpoint's page,
// https://fal.ai/models/<endpoint>/llms.txt: the Seedance pages read
// 2026-11-21, the others and Flash 2026-12-16. Prices are in prices.ts.

import { LIST_FIELDS, type FileField } from "../schemas/render.ts";
import {
  H3_MAX_IMAGE,
  H3_MAX_REFERENCE,
  H3_REFERENCE,
  SEEDANCE_FLASH_REFERENCE,
  SEEDANCE_IMAGE,
  SEEDANCE_REFERENCE,
  UnpricedError,
  WAN_REFERENCE,
} from "./prices.ts";

interface VideoModel {
  /** What people call it. */
  name: string;
  /** The one resolution we generate at: 720p, or the nearest the model has. */
  resolution: string;
  /** Seedance takes the duration as a string, the others as a number. */
  durationAs: "string" | "number";
  seconds: [min: number, max: number];
  /** The fields that may be set besides the prompt, duration, resolution, aspect ratio and seed. */
  options: string[];
  files: FileField[];
  maxImages: number;
  /** Width over height an image must be within. Set only where the endpoint has refused one. */
  imageShape?: [min: number, max: number];
}

const SEEDANCE_OPTIONS = ["task", "generate_audio", "bitrate_mode", "codec", "output_format"];
const REFERENCES: FileField[] = ["reference_image_urls", "reference_audio_urls"];
const H3: VideoModel = {
  name: "MiniMax H3",
  resolution: "768P",
  durationAs: "number",
  seconds: [5, 15],
  options: ["prompt_expansion_mode"],
  files: REFERENCES,
  maxImages: 9,
  // Not on the model page: both models answered HTTP 422 with these limits, 2026-12-16.
  imageShape: [0.4, 2.5],
};

const MODELS: Record<string, VideoModel> = {
  [SEEDANCE_REFERENCE]: {
    name: "Seedance 2.5",
    resolution: "720p",
    durationAs: "string",
    seconds: [4, 30],
    options: SEEDANCE_OPTIONS,
    files: ["image_urls", "audio_urls"],
    maxImages: 50,
  },
  [SEEDANCE_IMAGE]: {
    name: "Seedance 2.5 (from a first frame)",
    resolution: "720p",
    durationAs: "string",
    seconds: [4, 30],
    options: SEEDANCE_OPTIONS,
    files: ["image_url", "end_image_url"],
    maxImages: 0,
  },
  [SEEDANCE_FLASH_REFERENCE]: {
    name: "Seedance 2.5 Flash",
    resolution: "720p",
    durationAs: "string",
    seconds: [4, 30],
    options: SEEDANCE_OPTIONS,
    files: ["image_urls", "audio_urls"],
    maxImages: 10,
  },
  [WAN_REFERENCE]: {
    name: "Wan 3.0",
    resolution: "720p",
    durationAs: "number",
    seconds: [2, 30],
    options: ["audio", "enable_prompt_expansion", "enable_thinking"],
    files: REFERENCES,
    maxImages: 10,
  },
  [H3_REFERENCE]: H3,
  // The page gives 0.92 to 15 seconds, and says the result can run 0.7 s over.
  [H3_MAX_REFERENCE]: { ...H3, name: "MiniMax H3 Max", seconds: [1, 15], files: [...REFERENCES, "image_url", "end_image_url"] },
  [H3_MAX_IMAGE]: { ...H3, name: "MiniMax H3 Max (from a first frame)", seconds: [1, 15], files: ["image_url", "end_image_url"], maxImages: 0 },
};

/** The model's name for people, or the endpoint when we do not know it. */
export function modelName(endpoint: string): string {
  return Object.hasOwn(MODELS, endpoint) ? MODELS[endpoint]!.name : endpoint;
}

/** True when the endpoint is known to refuse images of some shapes. */
export function hasImageShape(endpoint: string): boolean {
  return Object.hasOwn(MODELS, endpoint) && MODELS[endpoint]!.imageShape !== undefined;
}

/** Throws when the endpoint is known to refuse an image of this shape. */
export function checkImageShape(endpoint: string, width: number, height: number, where: string): void {
  const shape = Object.hasOwn(MODELS, endpoint) ? MODELS[endpoint]!.imageShape : undefined;
  if (!shape) return;
  const ratio = width / height;
  if (ratio < shape[0] || ratio > shape[1]) {
    throw new Error(`${where} is ${width}x${height}: ${modelName(endpoint)} takes images with a width of ${shape[0]} to ${shape[1]} times the height. Crop or pad it`);
  }
}

const COMMON = ["prompt", "duration", "resolution", "aspect_ratio", "seed"];

/** The request's input, checked and with the resolution and duration as the endpoint wants them. */
export function checkedInput(
  endpoint: string,
  input: Record<string, unknown>,
  files: { field: FileField }[],
  where: string,
): Record<string, unknown> {
  const model = Object.hasOwn(MODELS, endpoint) ? MODELS[endpoint] : undefined;
  if (!model) throw new UnpricedError(`${where}: the gateway has no price for endpoint ${endpoint}, so it will not call it`);

  for (const field of Object.keys(input)) {
    if (!COMMON.includes(field) && !model.options.includes(field)) throw new Error(`${where}: ${endpoint} has no field ${field} that we use`);
  }
  for (const { field } of files) {
    if (!model.files.includes(field)) throw new Error(`${where}: ${endpoint} takes files in ${model.files.join(", ")}, not ${field}`);
  }
  const images = files.filter((f) => LIST_FIELDS[f.field] === "Image").length;
  if (images > model.maxImages) throw new Error(`${where}: ${endpoint} takes at most ${model.maxImages} reference images`);

  const resolution = input.resolution ?? model.resolution;
  if (resolution !== model.resolution) throw new Error(`${where}: resolution must be ${model.resolution}`);
  if (!/^\d+$/.test(String(input.duration ?? ""))) throw new Error(`${where}: duration must be a whole number of seconds`);
  const seconds = Number(input.duration);
  const [min, max] = model.seconds;
  if (seconds < min || seconds > max) throw new Error(`${where}: ${endpoint} makes ${min} to ${max} seconds, not ${seconds}`);
  return { ...input, resolution, duration: model.durationAs === "string" ? String(seconds) : seconds };
}

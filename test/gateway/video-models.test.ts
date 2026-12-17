import { expect, test } from "vitest";
import { estimate, H3_MAX_IMAGE, H3_MAX_REFERENCE, H3_REFERENCE, SEEDANCE_FLASH_REFERENCE, WAN_REFERENCE } from "../../src/gateway/prices.ts";
import { basisOf } from "../../src/gateway/render.ts";
import { reasonOf, requestFor } from "../../src/gateway/renderers.ts";
import { checkedInput, checkImageShape } from "../../src/gateway/video-models.ts";
import type { Envelope, FileField } from "../../src/schemas/render.ts";

const refs = (images: number, prefix = "reference_"): { field: FileField }[] => [
  ...Array.from({ length: images }, () => ({ field: `${prefix}image_urls` as FileField })),
  { field: `${prefix}audio_urls` as FileField },
];
const priced = (endpoint: string, files: { field: FileField }[]) =>
  estimate(endpoint, basisOf(checkedInput(endpoint, { prompt: "p", duration: 7 }, files, "take a"), files));

test("seven seconds with four images and a voice, on each model", () => {
  expect(priced(SEEDANCE_FLASH_REFERENCE, refs(4, "")).estimated_usd).toBeCloseTo(2.1168);
  expect(priced(WAN_REFERENCE, refs(4)).estimated_usd).toBeCloseTo(0.7);
  expect(priced(H3_REFERENCE, refs(4)).estimated_usd).toBeCloseTo(0.42);
  // 5 files of 1,024 tokens: one more than is included
  expect(priced(H3_MAX_REFERENCE, refs(4)).estimated_usd).toBeCloseTo(0.56 + 0.02048);
  expect(priced(H3_MAX_REFERENCE, refs(4)).max_cost_usd).toBeCloseTo(0.616 + 0.12288);
  // H3 charges for the sixth image
  expect(priced(H3_REFERENCE, refs(6)).estimated_usd).toBeCloseTo(0.5);
});

test("H3 Max starts and ends on given pictures", () => {
  const ends: { field: FileField }[] = [{ field: "image_url" }, { field: "end_image_url" }];
  expect(checkedInput(H3_MAX_IMAGE, { duration: 4 }, ends, "t")).toMatchObject({ duration: 4, resolution: "768P" });
  expect(priced(H3_MAX_IMAGE, ends).estimated_usd).toBeCloseTo(0.56);
  expect(() => checkedInput(H3_MAX_IMAGE, { duration: 4 }, refs(1), "t")).toThrow(/not reference_image_urls/);
  // with references, the two frames count toward the included tokens: 6 files
  expect(priced(H3_MAX_REFERENCE, [...ends, ...refs(3)]).estimated_usd).toBeCloseTo(0.56 + 0.04096);
  expect(() => checkedInput(H3_REFERENCE, { duration: 7 }, ends, "t")).toThrow(/not image_url/);
});

test("resolution and duration take the form each endpoint wants", () => {
  expect(checkedInput(SEEDANCE_FLASH_REFERENCE, { duration: 7 }, [], "t")).toMatchObject({ duration: "7", resolution: "720p" });
  expect(checkedInput(WAN_REFERENCE, { duration: "7" }, [], "t")).toMatchObject({ duration: 7, resolution: "720p" });
  expect(checkedInput(H3_REFERENCE, { duration: 7 }, [], "t")).toMatchObject({ duration: 7, resolution: "768P" });
});

test("a request the endpoint would refuse, or misread, is refused before pricing", () => {
  const check = (endpoint: string, input: Record<string, unknown>, files: { field: FileField }[] = []) => () =>
    checkedInput(endpoint, { duration: 7, ...input }, files, "take a");
  expect(check(H3_REFERENCE, { resolution: "2K" })).toThrow(/resolution must be 768P/);
  expect(check(H3_REFERENCE, { duration: 4 })).toThrow(/5 to 15 seconds/);
  expect(check(WAN_REFERENCE, { generate_audio: true })).toThrow(/no field generate_audio/);
  expect(check(WAN_REFERENCE, {}, refs(1, ""))).toThrow(/not image_urls/);
  expect(check(SEEDANCE_FLASH_REFERENCE, {}, refs(11, ""))).toThrow(/at most 10/);
  expect(check("some/other-model", {})).toThrow(/no price/);
});

test("reference files become lists, in order", () => {
  const envelope = { input: { prompt: "p" }, input_files: [...refs(2)] } as unknown as Envelope;
  expect(requestFor(envelope, ["u1", "u2", "u3"])).toEqual({ prompt: "p", reference_image_urls: ["u1", "u2"], reference_audio_urls: ["u3"] });
});

test("an image the MiniMax models refuse is caught before anyone is asked to pay", () => {
  expect(() => checkImageShape(H3_REFERENCE, 600, 1536, "take a: hands.png")).toThrow(/hands.png is 600x1536: MiniMax H3 takes images/);
  expect(() => checkImageShape(H3_MAX_REFERENCE, 600, 1300, "t")).not.toThrow();
  expect(() => checkImageShape(WAN_REFERENCE, 600, 1536, "t")).not.toThrow();
});

test("a refusal keeps fal's reason, and not the input it echoes", () => {
  const body = { detail: [{ loc: ["body", "reference_image_urls", 1], msg: "The aspect ratio is wrong.", input: "https://private" }] };
  expect(reasonOf({ message: "Unprocessable Entity", body })).toBe("Unprocessable Entity: reference_image_urls.1: The aspect ratio is wrong.");
  expect(reasonOf({ message: "Bad Gateway" })).toBe("Bad Gateway");
});

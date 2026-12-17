// Ideas on their way to a video (docs/plans/2026-12-17-ideation-pipeline-design.md):
// the idea itself, what the owner reviews in each round, and what the panel of
// critics said about it.

import { z } from "zod";

/** In order. After the last one an idea is ready for a render plan. */
export const PHASES = ["pitch", "story", "place", "visual", "storyboard"] as const;
export const Phase = z.enum(PHASES);
export type Phase = z.infer<typeof Phase>;

export const IDEA_ID = /^[a-z0-9][a-z0-9-]{0,30}$/;

/** A file of the idea, relative to its own folder. */
const IdeaFile = z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/);

export const IdeaDecision = z
  .object({
    phase: Phase,
    round: z.number().int().positive(),
    kind: z.enum(["greenlight", "again", "archive"]),
    note: z.string(),
    /** The board message that says so. */
    message: z.string(),
    at: z.string(),
  })
  .strict();
export type IdeaDecision = z.infer<typeof IdeaDecision>;

/** `ideas/<id>/idea.json` */
export const Idea = z
  .object({
    v: z.literal(1),
    id: z.string().regex(IDEA_ID),
    title: z.string().min(1).max(80),
    origin: z
      .object({
        /** `yours`: the owner's idea as they said it. `push`: a version of it taken further. */
        kind: z.enum(["scratch", "yours", "push", "clone"]),
        /** The owner's own words, or the reference, when there are any. */
        words: z.string().optional(),
      })
      .strict(),
    phase: Phase.default("pitch"),
    round: z.number().int().positive().default(1),
    status: z.enum(["active", "archived", "ready"]).default("active"),
    decisions: z.array(IdeaDecision).default([]),
  })
  .strict();
export type Idea = z.infer<typeof Idea>;

/** `ideas/<id>/<phase>-r<round>.json`: one version of an idea, as the owner reviews it. */
export const IdeaVersion = z
  .object({
    v: z.literal(1),
    /** The idea in one or two sentences. */
    logline: z.string().min(1).max(300),
    /** What is different since the owner last saw it. */
    changed: z.string().max(400).optional(),
    /** Parts of the owner's own idea that this version leaves out. */
    dropped: z.array(z.string().min(1)).default([]),
    picture: IdeaFile.optional(),
    /** The idea in full. */
    text: z.string().min(1),
    beats: z
      .array(z.object({ name: z.string().min(1), see: z.string().min(1), hear: z.string().default(""), picture: IdeaFile.optional() }).strict())
      .default([]),
    /** A rough cut with timing and voice, once there is a storyboard. */
    video: IdeaFile.optional(),
  })
  .strict();
export type IdeaVersion = z.infer<typeof IdeaVersion>;

const score = z.number().int().min(1).max(5);

/** What a critic is asked to answer. */
export const Critique = z.object({
  keep_watching: z.boolean(),
  scores: z.object({ hook: score, feeling: score, visual: score, fresh: score, fits: score }),
  best: z.string().min(1),
  doubt: z.string().min(1),
  change: z.string().min(1),
  prefer: z.enum(["A", "B"]).nullish(),
});
export type Critique = z.infer<typeof Critique>;

export const Seat = z
  .object({
    id: z.string().min(1),
    provider: z.enum(["gemini", "claude"]),
    model: z.string().min(1),
    /** Null when the provider has no such setting. */
    temperature: z.number().nullable(),
    lens: z.string().min(1),
  })
  .strict();
export type Seat = z.infer<typeof Seat>;

export const PanelResult = z
  .object({
    seat: Seat,
    critique: Critique.omit({ prefer: true }).strict().nullable(),
    /** Whether the critic preferred this version to the last one. Null: nothing to compare, or no answer. */
    prefers_new: z.boolean().nullable(),
    /** Why there is no critique. */
    error: z.string().optional(),
    tokens: z.object({ input: z.number(), output: z.number() }).strict().optional(),
  })
  .strict();
export type PanelResult = z.infer<typeof PanelResult>;

/** `ideas/<id>/<phase>-r<round>.panel.json` */
export const Panel = z
  .object({
    v: z.literal(1),
    /** SHA-256 of the version file they judged: a later edit makes the panel out of date. */
    version_sha256: z.string(),
    at: z.string(),
    results: z.array(PanelResult).min(1),
  })
  .strict();
export type Panel = z.infer<typeof Panel>;

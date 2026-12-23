// Reads and writes decisions in S3. The site and the Mac each give their own client.

import { GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import type { Everything } from "./admin.ts";
import {
  archivedKey,
  bareEtag,
  DECISIONS,
  decisionKey,
  decisionPrefix,
  parseDecisionKey,
  settledKey,
  standing,
  type Decision,
  type Settled,
  type Standing,
} from "./decisions.ts";
import {
  IDEAS,
  ideaDecisionPrefix,
  ideaStanding,
  indexKey,
  isIdeaDecisionKey,
  isIndexKey,
  type IdeaDecisionFile,
  type IdeaIndex,
  type IdeaStanding,
  type Subject,
} from "./ideas.ts";

export interface Head {
  etag: string;
  /** What `vibe push` recorded: the run and the cut the video came from. */
  metadata: Record<string, string>;
}

export interface DecisionStore {
  /** The video as it is now, or null when it is gone. */
  head(video: string): Promise<Head | null>;
  record(decision: Decision): Promise<void>;
  /** Settles a decision, unless it already is. Returns how it stands settled. */
  settle(key: string, state: Settled["state"]): Promise<Settled>;
  /** Every key under a client's decisions. */
  keys(client: string): Promise<string[]>;
  read(key: string): Promise<Decision>;
  standing(video: string, client: string, etag: string): Promise<Standing | null>;
  /** The same, and whether the cut is in the archive. */
  review(video: string, client: string, etag: string): Promise<{ standing: Standing | null; archived: boolean }>;
  archive(client: string, etag: string): Promise<void>;
  /** Every published run of a client, or of all of them. */
  ideas(client: string | null): Promise<IdeaIndex[]>;
  ideaRun(client: string, run: string): Promise<IdeaIndex | null>;
  ideaStanding(subject: Subject): Promise<IdeaStanding | null>;
  recordIdea(decision: IdeaDecisionFile): Promise<void>;
  /** Every decision about every client's ideas and videos. */
  everything(): Promise<Everything>;
}

const status = (error: unknown) => (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;

export function decisionStore(s3: S3Client, bucket: string): DecisionStore {
  const list = async (Prefix: string) => {
    const keys: string[] = [];
    let token: string | undefined;
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix, ContinuationToken: token }));
      for (const o of page.Contents ?? []) if (o.Key) keys.push(o.Key);
      token = page.NextContinuationToken;
    } while (token);
    return keys;
  };
  const json = async <T>(Key: string) => {
    const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key }));
    return JSON.parse(await object.Body!.transformToString()) as T;
  };
  /** False when the file is already there. */
  const create = async (Key: string, value: unknown): Promise<boolean> => {
    for (let left = 3; ; left--) {
      try {
        await s3.send(
          new PutObjectCommand({ Bucket: bucket, Key, Body: JSON.stringify(value), ContentType: "application/json", IfNoneMatch: "*" }),
        );
        return true;
      } catch (error) {
        if (status(error) === 412) return false;
        // Two writers at the same moment: S3 asks one to try again.
        if (status(error) !== 409 || left === 0) throw error;
      }
    }
  };

  const store: DecisionStore = {
    async head(video) {
      try {
        const h = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: video }));
        return { etag: bareEtag(h.ETag), metadata: h.Metadata ?? {} };
      } catch (error) {
        if (status(error) === 404) return null;
        throw error;
      }
    },
    async record(decision) {
      if (!(await create(decisionKey(decision), decision))) throw new Error(`decision ${decision.id} already exists`);
    },
    async settle(key, state) {
      const settled: Settled = { state, at: new Date().toISOString() };
      return (await create(settledKey(key), settled)) ? settled : json<Settled>(settledKey(key));
    },
    keys: (client) => list(`${DECISIONS}${client}/`),
    read: (key) => json<Decision>(key),
    standing: async (video, client, etag) => (await store.review(video, client, etag)).standing,
    async archive(client, etag) {
      await create(archivedKey(client, etag), { at: new Date().toISOString() });
    },
    async ideas(client) {
      const keys = (await list(client === null ? IDEAS : `${IDEAS}${client}/`)).filter(isIndexKey);
      return Promise.all(keys.map((key) => json<IdeaIndex>(key)));
    },
    async ideaRun(client, run) {
      try {
        return await json<IdeaIndex>(indexKey(client, run));
      } catch (error) {
        if (status(error) === 404) return null;
        throw error;
      }
    },
    async ideaStanding(subject) {
      const keys = await list(ideaDecisionPrefix(subject));
      const there = new Set(keys);
      const all = keys
        .filter((key) => !key.endsWith(".settled.json"))
        .map(async (key) => ({
          decision: await json<IdeaDecisionFile>(key),
          state: there.has(settledKey(key)) ? (await json<Settled>(settledKey(key))).state : null,
        }));
      return ideaStanding(await Promise.all(all), subject.sha);
    },
    async recordIdea(decision) {
      if (!(await create(`${ideaDecisionPrefix(decision)}${decision.id}.json`, decision))) throw new Error(`decision ${decision.id} already exists`);
    },
    async everything() {
      const keys = await list(DECISIONS);
      const there = new Set(keys);
      const all = <T>(wanted: string[]) =>
        Promise.all(
          wanted.map(async (key) => ({
            decision: await json<T>(key),
            settled: there.has(settledKey(key)) ? await json<Settled>(settledKey(key)) : null,
          })),
        );
      const [ideas, videos] = await Promise.all([
        all<IdeaDecisionFile>(keys.filter(isIdeaDecisionKey)),
        all<Decision>(keys.filter((key) => parseDecisionKey(key))),
      ]);
      return { ideas, videos };
    },
    async review(video, client, etag) {
      const keys = await list(decisionPrefix(client, etag));
      const there = new Set(keys);
      const all = await Promise.all(
        keys
          .filter((key) => parseDecisionKey(key))
          .map(async (key) => ({
            decision: await json<Decision>(key),
            settled: there.has(settledKey(key)) ? await json<Settled>(settledKey(key)) : null,
          })),
      );
      // The same file can be there under two names.
      return { standing: standing(all.filter((d) => d.decision.video === video)), archived: there.has(archivedKey(client, etag)) };
    },
  };
  return store;
}

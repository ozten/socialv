import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { awsCredentialsProvider } from "@vercel/oidc-aws-credentials-provider";
import { attachment, parseKey, type Access } from "./access.ts";

export interface Video {
  key: string;
  client: string;
  name: string;
  bytes: number;
  uploaded: Date;
}

const LINK_SECONDS = 15 * 60;

const roleArn = process.env.VIBE_ROLE_ARN;
const s3 = new S3Client({
  region: process.env.VIBE_REGION ?? "us-west-2",
  ...(roleArn ? { credentials: awsCredentialsProvider({ roleArn }) } : {}),
});

function bucket(): string {
  const name = process.env.VIBE_BUCKET;
  if (!name) throw new Error("VIBE_BUCKET is not set");
  return name;
}

/** The videos someone may see, newest first. */
export async function listVideos(access: Access): Promise<Video[]> {
  const prefixes = access === "*" ? [""] : access.map((client) => `${client}/`);
  const lists = await Promise.all(prefixes.map(listPrefix));
  return lists.flat().sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime());
}

async function listPrefix(prefix: string): Promise<Video[]> {
  const videos: Video[] = [];
  let token: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket(), Prefix: prefix, ContinuationToken: token }));
    for (const o of page.Contents ?? []) {
      const parsed = o.Key ? parseKey(o.Key) : null;
      if (parsed) videos.push({ key: o.Key!, ...parsed, bytes: o.Size ?? 0, uploaded: o.LastModified ?? new Date(0) });
    }
    token = page.NextContinuationToken;
  } while (token);
  return videos;
}

/** A link straight to the file in S3 that works for a few minutes. */
export function signedLink(key: string, how: "download" | "watch"): Promise<string> {
  const { name } = parseKey(key)!;
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      ...(how === "download" ? { ResponseContentDisposition: attachment(name) } : {}),
    }),
    { expiresIn: LINK_SECONDS },
  );
}

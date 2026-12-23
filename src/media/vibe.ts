// The vibe command: puts finished videos where a client can download them, on
// vibedirector.app. It runs the `aws` program, which handles large uploads and
// the credentials.

import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { archivedKey, bareEtag } from "../../web/lib/decisions.ts";

const USAGE = `vibe: puts videos on vibedirector.app for a client to download

Usage:
  vibe push <client> <file>... [--name <name>] [--replace]
  vibe ls [client]
  vibe rm <client> <name>
  vibe archive <client> <name>...   move videos to the client's archive on the site

  <client>          the client's folder, such as saturday-wash
  --name <name>     the name the client sees; one file only. The extension can be left out
  --replace         overwrite a video that has the same name

Settings: VIBE_BUCKET (vibedirector-media), VIBE_REGION (us-west-2) and
VIBE_SITE (https://vibedirector.app). AWS_PROFILE picks the AWS account.
`;

const TYPES: Record<string, string> = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".m4v": "video/x-m4v" };

export interface AwsResult {
  code: number;
  stdout: string;
  stderr: string;
}
/** Runs the aws program. With `show`, its output goes to the terminal instead. */
export type Aws = (args: string[], show?: boolean) => Promise<AwsResult>;

const runAws: Aws = (args, show = false) =>
  new Promise((resolve, reject) => {
    const child = spawn("aws", args, { stdio: ["ignore", show ? "inherit" : "pipe", show ? "inherit" : "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => (stdout += d));
    child.stderr?.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });

class UsageError extends Error {}

function client(name: string | undefined): string {
  if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    throw new UsageError(`"${name ?? ""}" is not a client: use lower-case letters, digits and hyphens`);
  }
  return name;
}

function videoName(name: string): string {
  if (name.includes("/") || !TYPES[path.extname(name).toLowerCase()]) {
    throw new UsageError(`"${name}" is not a video name: it must end in ${Object.keys(TYPES).join(", ")} and have no slash`);
  }
  return name;
}

/**
 * The run and the cut a file in a run folder is, for the video's metadata, so
 * that a fix knows what to work on. Encoded, as S3 metadata holds only ASCII.
 */
function source(file: string): { run: string; cut: string } | null {
  const [, run, cut] = /\/runs\/([^/]+)\/(.+)$/.exec(path.resolve(file)) ?? [];
  return run && cut ? { run: encodeURIComponent(run), cut: encodeURIComponent(cut) } : null;
}

/** The name the client sees. One given without an extension takes the file's. */
function shownName(given: string | undefined, file: string): string {
  if (given === undefined) return path.basename(file);
  return path.extname(given) === "" ? given + path.extname(file) : given;
}

export async function main(
  argv: string[],
  { aws = runAws, env = process.env, out = (s: string) => void process.stdout.write(s), err = (s: string) => void process.stderr.write(s) } = {},
): Promise<number> {
  const bucket = env.VIBE_BUCKET ?? "vibedirector-media";
  const region = ["--region", env.VIBE_REGION ?? "us-west-2"];
  const site = env.VIBE_SITE ?? "https://vibedirector.app";

  /** The object's ETag, or null when it is not there. */
  const etag = async (key: string): Promise<string | null> => {
    const r = await aws(["s3api", "head-object", "--bucket", bucket, "--key", key, "--query", "ETag", "--output", "text", ...region]);
    if (r.code === 0) return bareEtag(r.stdout.trim());
    if (/\b404\b/.test(r.stderr)) return null;
    throw new Error(r.stderr.trim() || "aws failed");
  };
  const exists = async (key: string) => (await etag(key)) !== null;

  try {
    const { values, positionals } = parse(argv);
    const [command, ...rest] = positionals;
    if (values.help || command === undefined) {
      (values.help ? out : err)(USAGE);
      return values.help ? 0 : 2;
    }
    if (command === "push") {
      const who = client(rest[0]);
      const files = rest.slice(1);
      if (files.length === 0) throw new UsageError("name at least one file");
      if (values.name !== undefined && files.length > 1) throw new UsageError("--name works with one file");
      const items = files.map((file) => ({ file, name: videoName(shownName(values.name, file)) }));
      if (new Set(items.map((i) => i.name)).size < items.length) throw new UsageError("two of the files have the same name");
      // Check everything before the first upload, so a mistake uploads nothing.
      for (const { file, name } of items) {
        if (!(await stat(file).catch(() => null))?.isFile()) throw new UsageError(`${file}: no such file`);
        if (!values.replace && (await exists(`${who}/${name}`))) {
          throw new UsageError(`${who} already has "${name}": add --replace, or give another --name`);
        }
      }
      for (const { file, name } of items) {
        const type = TYPES[path.extname(name).toLowerCase()]!;
        const from = source(file);
        // An absolute path, so a file name that starts with a hyphen is not read as an option.
        const r = await aws(["s3", "cp", path.resolve(file), `s3://${bucket}/${who}/${name}`, "--content-type", type, ...(from ? ["--metadata", JSON.stringify(from)] : []), ...region], true);
        if (r.code !== 0) throw new Error(`${file} was not uploaded`);
        out(`${who}: ${name}\n`);
        if (!from) out("  not from a run folder, so a fix will not know what it was made from\n");
      }
      out(`${site}/videos\n`);
      return 0;
    }
    if (command === "ls") {
      if (rest.length > 1) throw new UsageError(`unexpected argument: ${rest[1]}`);
      const prefix = rest.length ? `${client(rest[0])}/` : "";
      const r = await aws(["s3api", "list-objects-v2", "--bucket", bucket, "--prefix", prefix, "--output", "json", ...region]);
      if (r.code !== 0) throw new Error(r.stderr.trim());
      const found = (r.stdout.trim() ? JSON.parse(r.stdout) : {}) as { Contents?: { Key: string; Size: number; LastModified: string }[] };
      // The site keeps clients' decisions in the same bucket.
      const videos = (found.Contents ?? []).filter((o) => !o.Key.startsWith("_"));
      for (const o of videos) out(`${o.LastModified.slice(0, 10)}  ${(o.Size / 1e6).toFixed(1).padStart(7)} MB  ${o.Key}\n`);
      if (!videos.length) out("no videos\n");
      return 0;
    }
    if (command === "rm") {
      if (rest.length !== 2) throw new UsageError("rm takes a client and a name");
      const key = `${client(rest[0])}/${videoName(rest[1]!)}`;
      if (!(await exists(key))) throw new UsageError(`no such video: ${key}`);
      const r = await aws(["s3api", "delete-object", "--bucket", bucket, "--key", key, ...region]);
      if (r.code !== 0) throw new Error(r.stderr.trim());
      out(`removed ${key}\n`);
      return 0;
    }
    if (command === "archive") {
      const who = client(rest[0]);
      const names = rest.slice(1).map(videoName);
      if (names.length === 0) throw new UsageError("name at least one video");
      const cuts = await Promise.all(names.map(async (name) => ({ name, tag: await etag(`${who}/${name}`) })));
      const missing = cuts.find((c) => c.tag === null);
      if (missing) throw new UsageError(`no such video: ${who}/${missing.name}`);
      for (const { name, tag } of cuts) {
        // An empty file is enough: the site only looks for its name.
        const r = await aws(["s3api", "put-object", "--bucket", bucket, "--key", archivedKey(who, tag!), ...region]);
        if (r.code !== 0) throw new Error(r.stderr.trim());
        out(`archived ${who}/${name}\n`);
      }
      return 0;
    }
    throw new UsageError(`unknown command "${command}"`);
  } catch (error) {
    err(`vibe: ${(error as Error).message}\n`);
    return error instanceof UsageError ? 2 : 1;
  }
}

function parse(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: { help: { type: "boolean", short: "h" }, name: { type: "string" }, replace: { type: "boolean" } },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}
